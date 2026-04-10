import "dotenv/config";
import { createServer } from "./server.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerOAuthRoutes, validateBearerToken } from "./oauth.js";

async function main(): Promise<void> {
  const transportMode =
    process.env.TRANSPORT || (process.env.PORT ? "http" : "stdio");

  if (transportMode === "http") {
    const express = (await import("express")).default;
    const { StreamableHTTPServerTransport } = await import(
      "@modelcontextprotocol/sdk/server/streamableHttp.js"
    );

    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));

    const PORT = parseInt(process.env.PORT || "3000", 10);
    const baseUrl = process.env.BASE_URL;
    if (!baseUrl) {
      throw new Error(
        "BASE_URL environment variable is required in HTTP mode (e.g., https://your-server.example.com)",
      );
    }

    // Register OAuth discovery + authorization + token endpoints
    registerOAuthRoutes(app, baseUrl);

    // Auth middleware for /mcp — validates OAuth tokens and static tokens
    app.use("/mcp", (req, res, next) => {
      const authHeader = req.headers.authorization;

      // If no auth is configured at all (no PIN, no static token), allow through
      if (!process.env.MCP_OAUTH_PIN && !process.env.MCP_AUTH_TOKEN) {
        return next();
      }

      if (validateBearerToken(authHeader)) {
        return next();
      }

      // Return 401 with WWW-Authenticate pointing to resource metadata
      // This triggers the OAuth discovery flow in MCP clients
      res.status(401)
        .set(
          "WWW-Authenticate",
          `Bearer resource_metadata="${baseUrl}/.well-known/oauth-protected-resource"`,
        )
        .json({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Unauthorized" },
          id: null,
        });
    });

    app.post("/mcp", async (req, res) => {
      const server = createServer();
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
      });
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
      res.on("close", () => {
        transport.close();
        server.close();
      });
    });

    app.get("/mcp", (_req, res) => {
      res.writeHead(405).end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Method not allowed." },
          id: null,
        }),
      );
    });

    app.delete("/mcp", (_req, res) => {
      res.writeHead(405).end(
        JSON.stringify({
          jsonrpc: "2.0",
          error: { code: -32000, message: "Method not allowed." },
          id: null,
        }),
      );
    });

    app.get("/health", (_req, res) => {
      res.json({ status: "ok" });
    });

    app.listen(PORT, () =>
      console.log(`MCP HTTP server listening on port ${PORT}`),
    );
  } else {
    const server = createServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("Service Fusion MCP Server running on stdio");
  }
}

main().catch((error: unknown) => {
  console.error("Fatal error in main():", error);
  process.exit(1);
});
