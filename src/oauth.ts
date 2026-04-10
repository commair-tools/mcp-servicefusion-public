/**
 * Minimal OAuth 2.1 provider for MCP authentication.
 *
 * Single-tenant: designed for one user (the server operator) to approve
 * connections from Claude.ai or other MCP clients. The "authorization"
 * step is a simple PIN entry page — no user database needed.
 *
 * Implements:
 *  - RFC 9728  Protected Resource Metadata
 *  - RFC 8414  Authorization Server Metadata
 *  - RFC 7636  PKCE (S256)
 *  - RFC 8707  Resource Indicators
 *  - OAuth 2.1 authorization_code grant + refresh_token grant
 */

import crypto from "crypto";
import type { Express, Request, Response } from "express";

// ─── Configuration ───────────────────────────────────────────────────────────

const TOKEN_TTL_SECONDS = 3600; // 1 hour
const REFRESH_TTL_SECONDS = 30 * 24 * 3600; // 30 days
const AUTH_CODE_TTL_MS = 5 * 60 * 1000; // 5 minutes

// ─── In-memory stores (sufficient for single-instance deployment) ────────────

interface AuthCode {
  code: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  scope: string;
  resource?: string;
  createdAt: number;
}

interface TokenRecord {
  accessToken: string;
  refreshToken: string;
  clientId: string;
  scope: string;
  expiresAt: number;
  refreshExpiresAt: number;
}

const authCodes = new Map<string, AuthCode>();
const tokens = new Map<string, TokenRecord>();
const refreshIndex = new Map<string, string>(); // refreshToken → accessToken

// Cleanup expired entries periodically
setInterval(() => {
  const now = Date.now();
  for (const [code, entry] of authCodes) {
    if (now - entry.createdAt > AUTH_CODE_TTL_MS) authCodes.delete(code);
  }
  for (const [at, record] of tokens) {
    if (now > record.refreshExpiresAt) {
      refreshIndex.delete(record.refreshToken);
      tokens.delete(at);
    }
  }
}, 60_000);

// ─── Helpers ─────────────────────────────────────────────────────────────────

function randomToken(): string {
  return crypto.randomBytes(32).toString("base64url");
}

function sha256Base64url(input: string): string {
  return crypto.createHash("sha256").update(input).digest("base64url");
}

// ─── Public: validate a Bearer token from an MCP request ─────────────────────

export function validateBearerToken(authHeader: string | undefined): boolean {
  if (!authHeader || !authHeader.startsWith("Bearer ")) return false;
  const token = authHeader.slice(7);

  // Check static token first (for CLI / non-OAuth clients)
  const staticToken = process.env.MCP_AUTH_TOKEN;
  if (staticToken && token === staticToken) return true;

  // Check OAuth-issued tokens
  const record = tokens.get(token);
  if (record && Date.now() < record.expiresAt) return true;

  return false;
}

// ─── Public: register OAuth routes on the Express app ────────────────────────

export function registerOAuthRoutes(app: Express, baseUrl: string): void {
  const pin = process.env.MCP_OAUTH_PIN;
  if (!pin) {
    console.warn(
      "WARNING: MCP_OAUTH_PIN not set — OAuth authorization will be disabled.",
    );
  }

  // ── Discovery: Protected Resource Metadata (RFC 9728) ──────────────────

  app.get("/.well-known/oauth-protected-resource", (_req, res) => {
    res.json({
      resource: baseUrl,
      authorization_servers: [baseUrl],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp"],
    });
  });

  // ── Discovery: Authorization Server Metadata (RFC 8414) ────────────────

  app.get("/.well-known/oauth-authorization-server", (_req, res) => {
    res.json({
      issuer: baseUrl,
      authorization_endpoint: `${baseUrl}/oauth/authorize`,
      token_endpoint: `${baseUrl}/oauth/token`,
      registration_endpoint: `${baseUrl}/oauth/register`,
      token_endpoint_auth_methods_supported: ["none"],
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      scopes_supported: ["mcp"],
    });
  });

  // ── Dynamic Client Registration (RFC 7591) ────────────────────────────

  const registeredClients = new Map<string, Record<string, unknown>>();

  app.post("/oauth/register", (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;

    // Accept whatever client metadata Claude sends, assign an ID
    const clientId =
      (body.client_id as string) || `client_${crypto.randomBytes(16).toString("hex")}`;

    const registration = {
      client_id: clientId,
      client_name: body.client_name || "MCP Client",
      redirect_uris: body.redirect_uris || [],
      grant_types: body.grant_types || ["authorization_code", "refresh_token"],
      response_types: body.response_types || ["code"],
      token_endpoint_auth_method: "none",
    };

    registeredClients.set(clientId, registration);
    console.log(`OAuth: registered client ${clientId}`);

    res.status(201).json(registration);
  });

  // ── Authorization endpoint ─────────────────────────────────────────────

  app.get("/oauth/authorize", (req: Request, res: Response) => {
    const {
      client_id,
      redirect_uri,
      scope,
      response_type,
      code_challenge,
      code_challenge_method,
      state,
      resource,
    } = req.query as Record<string, string>;

    if (response_type !== "code") {
      res.status(400).send("Unsupported response_type");
      return;
    }
    if (code_challenge_method && code_challenge_method !== "S256") {
      res.status(400).send("Unsupported code_challenge_method");
      return;
    }

    if (!pin) {
      res.status(503).send("OAuth not configured (MCP_OAUTH_PIN not set)");
      return;
    }

    // Render a simple approval page
    const html = `<!DOCTYPE html>
<html>
<head>
  <title>Authorize MCP Connection</title>
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <style>
    body { font-family: system-ui; max-width: 400px; margin: 60px auto; padding: 0 20px; }
    h2 { color: #333; }
    input { display: block; width: 100%; padding: 10px; margin: 10px 0; font-size: 16px; box-sizing: border-box; }
    button { padding: 12px 24px; font-size: 16px; background: #2563eb; color: white; border: none; border-radius: 6px; cursor: pointer; }
    button:hover { background: #1d4ed8; }
    .info { color: #666; font-size: 14px; }
  </style>
</head>
<body>
  <h2>Authorize MCP Connection</h2>
  <p class="info">Client: <code>${client_id || "unknown"}</code></p>
  <p class="info">Scope: <code>${scope || "mcp"}</code></p>
  <form method="POST" action="/oauth/authorize">
    <input type="hidden" name="client_id" value="${client_id || ""}">
    <input type="hidden" name="redirect_uri" value="${redirect_uri || ""}">
    <input type="hidden" name="scope" value="${scope || "mcp"}">
    <input type="hidden" name="code_challenge" value="${code_challenge || ""}">
    <input type="hidden" name="state" value="${state || ""}">
    <input type="hidden" name="resource" value="${resource || ""}">
    <input type="password" name="pin" placeholder="Enter PIN" required autofocus>
    <button type="submit">Approve</button>
  </form>
</body>
</html>`;
    res.type("html").send(html);
  });

  app.post("/oauth/authorize", (req: Request, res: Response) => {
    const { client_id, redirect_uri, scope, code_challenge, state, resource } =
      req.body as Record<string, string>;
    const enteredPin = req.body.pin as string;

    if (!pin || enteredPin !== pin) {
      res.status(403).type("html").send(`
        <html><body style="font-family:system-ui;max-width:400px;margin:60px auto;padding:0 20px">
          <h2>Denied</h2><p>Incorrect PIN.</p>
          <a href="javascript:history.back()">Try again</a>
        </body></html>`);
      return;
    }

    // Generate auth code
    const code = randomToken();
    authCodes.set(code, {
      code,
      clientId: client_id,
      redirectUri: redirect_uri,
      codeChallenge: code_challenge,
      scope: scope || "mcp",
      resource,
      createdAt: Date.now(),
    });

    // Redirect back to client with code
    const url = new URL(redirect_uri);
    url.searchParams.set("code", code);
    if (state) url.searchParams.set("state", state);
    res.redirect(url.toString());
  });

  // ── Token endpoint ─────────────────────────────────────────────────────

  app.post("/oauth/token", (req: Request, res: Response) => {
    const grantType = req.body.grant_type;

    if (grantType === "authorization_code") {
      handleAuthCodeGrant(req, res);
    } else if (grantType === "refresh_token") {
      handleRefreshGrant(req, res);
    } else {
      res.status(400).json({ error: "unsupported_grant_type" });
    }
  });

  function handleAuthCodeGrant(req: Request, res: Response): void {
    const { code, redirect_uri, client_id, code_verifier } =
      req.body as Record<string, string>;

    const entry = authCodes.get(code);
    if (!entry) {
      res.status(400).json({ error: "invalid_grant", error_description: "Invalid or expired code" });
      return;
    }

    // Verify code hasn't expired
    if (Date.now() - entry.createdAt > AUTH_CODE_TTL_MS) {
      authCodes.delete(code);
      res.status(400).json({ error: "invalid_grant", error_description: "Code expired" });
      return;
    }

    // Verify redirect_uri matches
    if (redirect_uri !== entry.redirectUri) {
      res.status(400).json({ error: "invalid_grant", error_description: "redirect_uri mismatch" });
      return;
    }

    // Verify PKCE
    if (entry.codeChallenge && code_verifier) {
      const computed = sha256Base64url(code_verifier);
      if (computed !== entry.codeChallenge) {
        res.status(400).json({ error: "invalid_grant", error_description: "PKCE verification failed" });
        return;
      }
    }

    // Auth code is single-use
    authCodes.delete(code);

    // Issue tokens
    const accessToken = randomToken();
    const refreshToken = randomToken();
    const now = Date.now();

    const record: TokenRecord = {
      accessToken,
      refreshToken,
      clientId: client_id,
      scope: entry.scope,
      expiresAt: now + TOKEN_TTL_SECONDS * 1000,
      refreshExpiresAt: now + REFRESH_TTL_SECONDS * 1000,
    };

    tokens.set(accessToken, record);
    refreshIndex.set(refreshToken, accessToken);

    res.json({
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: TOKEN_TTL_SECONDS,
      refresh_token: refreshToken,
      scope: entry.scope,
    });
  }

  function handleRefreshGrant(req: Request, res: Response): void {
    const { refresh_token } = req.body as Record<string, string>;

    const oldAccessToken = refreshIndex.get(refresh_token);
    if (!oldAccessToken) {
      res.status(400).json({ error: "invalid_grant", error_description: "Invalid refresh token" });
      return;
    }

    const oldRecord = tokens.get(oldAccessToken);
    if (!oldRecord || Date.now() > oldRecord.refreshExpiresAt) {
      refreshIndex.delete(refresh_token);
      if (oldRecord) tokens.delete(oldAccessToken);
      res.status(400).json({ error: "invalid_grant", error_description: "Refresh token expired" });
      return;
    }

    // Rotate tokens
    tokens.delete(oldAccessToken);
    refreshIndex.delete(refresh_token);

    const accessToken = randomToken();
    const refreshTokenNew = randomToken();
    const now = Date.now();

    const record: TokenRecord = {
      accessToken,
      refreshToken: refreshTokenNew,
      clientId: oldRecord.clientId,
      scope: oldRecord.scope,
      expiresAt: now + TOKEN_TTL_SECONDS * 1000,
      refreshExpiresAt: now + REFRESH_TTL_SECONDS * 1000,
    };

    tokens.set(accessToken, record);
    refreshIndex.set(refreshTokenNew, accessToken);

    res.json({
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: TOKEN_TTL_SECONDS,
      refresh_token: refreshTokenNew,
      scope: oldRecord.scope,
    });
  }
}
