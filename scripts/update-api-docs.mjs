#!/usr/bin/env node
/**
 * Regenerate service-fusion-api-reference.md from the official RAML spec.
 *
 * The Service Fusion docs site (https://docs.servicefusion.com) is a Polymer
 * SPA that renders client-side from a RAML JSON spec at:
 *   https://docs.servicefusion.com/api.json
 *
 * This script downloads that spec and converts it to a standalone Markdown
 * reference. The output is used by the MCP server's get_api_docs tool and
 * MCP resources so that AI agents can look up endpoint details.
 *
 * Usage:
 *   node scripts/update-api-docs.mjs
 *
 * Output:
 *   service-fusion-api-reference.md (project root)
 *
 * No dependencies beyond Node.js ≥18 (uses native fetch).
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.join(__dirname, "..");
const SPEC_URL = "https://docs.servicefusion.com/api.json";
const OUT_FILE = path.join(PROJECT_ROOT, "service-fusion-api-reference.md");

// ─── Download ────────────────────────────────────────────────────────────────

async function downloadSpec() {
  console.log(`Downloading RAML spec from ${SPEC_URL} ...`);
  const res = await fetch(SPEC_URL);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);
  const text = await res.text();
  console.log(`  ${(text.length / 1024 / 1024).toFixed(1)} MB downloaded`);
  return JSON.parse(text);
}

// ─── Convert ─────────────────────────────────────────────────────────────────

function convert(spec) {
  let md = "";
  const w = (s = "") => { md += s + "\n"; };

  // Header
  w("# Service Fusion API Reference");
  w();
  w("> Auto-generated from the official RAML spec at docs.servicefusion.com");
  w(`> Generated: ${new Date().toISOString().split("T")[0]}`);
  w();
  w(`- **Base URL**: \`${spec.baseUri || "https://api.servicefusion.com"}\``);
  w(`- **Version**: ${spec.version || "v1"}`);
  w("- **Media Type**: application/json");
  w("- **Protocol**: HTTPS");
  w();

  // Auth
  if (spec.securitySchemes) {
    w("## Authentication");
    w();
    const schemes =
      typeof spec.securitySchemes === "object" &&
      !Array.isArray(spec.securitySchemes)
        ? Object.values(spec.securitySchemes)
        : Array.isArray(spec.securitySchemes)
          ? spec.securitySchemes
          : [];
    for (const scheme of schemes) {
      w(`### ${scheme.name || scheme.type}`);
      if (scheme.description) w(scheme.description);
      if (scheme.describedBy) {
        if (scheme.describedBy.queryParameters) {
          w("\n**Query Parameters:**");
          for (const p of scheme.describedBy.queryParameters) {
            w(`- \`${p.name}\`: ${p.description || p.type || ""}`);
          }
        }
        if (scheme.describedBy.headers) {
          w("\n**Headers:**");
          for (const h of scheme.describedBy.headers) {
            w(`- \`${h.name}\`: ${h.description || h.type || ""}`);
          }
        }
      }
      if (scheme.settings) {
        w("\n**Settings:**");
        for (const [k, v] of Object.entries(scheme.settings)) {
          if (v)
            w(
              `- **${k}**: \`${typeof v === "string" ? v : JSON.stringify(v)}\``,
            );
        }
      }
      w();
    }
  }

  // Traits
  if (spec.traits) {
    w("## Common Query Parameters (Traits)");
    w();
    for (const [traitName, trait] of Object.entries(spec.traits)) {
      if (trait.queryParameters && trait.queryParameters.length > 0) {
        w(`### ${traitName}`);
        w();
        w("| Parameter | Type | Required | Default | Description |");
        w("|-----------|------|----------|---------|-------------|");
        for (const p of trait.queryParameters) {
          const desc = (p.description || "").replace(/\n/g, " ").slice(0, 200);
          const enumVals = p.enum ? ` Enum: ${p.enum.join(", ")}` : "";
          w(
            `| \`${p.name}\` | ${p.type || "-"} | ${p.required ? "Yes" : "No"} | ${p.default || "-"} | ${desc}${enumVals} |`,
          );
        }
        w();
      }
    }
  }

  // Types
  if (spec.types) {
    w("## Data Types");
    w();
    const types =
      typeof spec.types === "object" && !Array.isArray(spec.types)
        ? Object.entries(spec.types)
        : [];
    for (const [typeName, typeDef] of types) {
      if (!typeDef || typeof typeDef !== "object") continue;
      w(`### ${typeName}`);
      w();
      if (typeDef.description) w(typeDef.description);
      const props = typeDef.properties || [];
      if (Array.isArray(props) && props.length > 0) {
        w();
        w("| Field | Type | Required | Description |");
        w("|-------|------|----------|-------------|");
        for (const p of props) {
          const name = p.name || p.key || "?";
          const type = p.type || "-";
          const required = p.required ? "Yes" : "No";
          const desc = (p.description || "")
            .replace(/\n/g, " ")
            .replace(/\|/g, "\\|")
            .slice(0, 200);
          w(`| \`${name}\` | ${type} | ${required} | ${desc} |`);
        }
      }
      w();
    }
  }

  // Endpoints
  function processResource(resource, parentPath = "") {
    const fullPath = parentPath + (resource.relativeUri || "");

    if (
      resource.description ||
      (resource.methods && resource.methods.length > 0)
    ) {
      w(`## ${fullPath}`);
      w();
      if (resource.description) w(resource.description);
      w();
    }

    if (resource.uriParameters && resource.uriParameters.length > 0) {
      w("**URI Parameters:**");
      w();
      w("| Parameter | Type | Required | Description |");
      w("|-----------|------|----------|-------------|");
      for (const p of resource.uriParameters) {
        const desc = (p.description || "").replace(/\n/g, " ");
        w(
          `| \`${p.name}\` | ${p.type || "-"} | ${p.required !== false ? "Yes" : "No"} | ${desc} |`,
        );
      }
      w();
    }

    if (resource.methods) {
      for (const method of resource.methods) {
        w(`### ${method.method.toUpperCase()} ${fullPath}`);
        w();
        if (method.description) {
          w(method.description.replace(/\n{3,}/g, "\n\n"));
          w();
        }
        if (method.is && method.is.length > 0) {
          w(
            `**Traits**: ${method.is.map((t) => (typeof t === "string" ? t : t.name || JSON.stringify(t))).join(", ")}`,
          );
          w();
        }

        // Query params
        if (method.queryParameters && method.queryParameters.length > 0) {
          w("**Query Parameters:**");
          w();
          w("| Parameter | Type | Required | Default | Description |");
          w("|-----------|------|----------|---------|-------------|");
          for (const p of method.queryParameters) {
            const desc = (p.description || "")
              .replace(/\n/g, " ")
              .slice(0, 300);
            const enumVals = p.enum
              ? ` Values: \`${p.enum.join("`, `")}\``
              : "";
            w(
              `| \`${p.name}\` | ${p.type || "-"} | ${p.required ? "Yes" : "No"} | ${p.default || "-"} | ${desc}${enumVals} |`,
            );
          }
          w();
        }

        // Request body
        if (method.body) {
          for (const body of Array.isArray(method.body)
            ? method.body
            : [method.body]) {
            if (!body) continue;
            w("**Request Body:**");
            if (body.type) w(`- Type: \`${body.type}\``);
            if (body.properties && body.properties.length > 0) {
              w();
              w("| Field | Type | Required | Description |");
              w("|-------|------|----------|-------------|");
              for (const p of body.properties) {
                const desc = (p.description || "")
                  .replace(/\n/g, " ")
                  .slice(0, 200);
                w(
                  `| \`${p.name || p.key}\` | ${p.type || "-"} | ${p.required ? "Yes" : "No"} | ${desc} |`,
                );
              }
            }
            writeExamples(w, body);
            w();
          }
        }

        // Responses
        if (method.responses) {
          w("**Responses:**");
          w();
          for (const resp of method.responses) {
            w(`#### ${resp.code}`);
            if (resp.description) w(resp.description);
            if (resp.body) {
              for (const body of Array.isArray(resp.body)
                ? resp.body
                : [resp.body]) {
                if (!body) continue;
                if (body.type) w(`- Type: \`${body.type}\``);
                if (body.properties && body.properties.length > 0) {
                  w();
                  w("| Field | Type | Required | Description |");
                  w("|-------|------|----------|-------------|");
                  for (const p of body.properties) {
                    const desc = (p.description || "")
                      .replace(/\n/g, " ")
                      .slice(0, 200);
                    w(
                      `| \`${p.name || p.key}\` | ${p.type || "-"} | ${p.required ? "Yes" : "No"} | ${desc} |`,
                    );
                  }
                }
                writeExamples(w, body);
              }
            }
            w();
          }
        }
      }
    }

    if (resource.resources) {
      for (const sub of resource.resources) {
        processResource(sub, fullPath);
      }
    }
  }

  function writeExamples(w, body) {
    if (body.example) {
      w();
      w("```json");
      w(
        typeof body.example === "string"
          ? body.example
          : JSON.stringify(body.example, null, 2),
      );
      w("```");
    }
    if (body.examples) {
      for (const ex of Array.isArray(body.examples)
        ? body.examples
        : [body.examples]) {
        if (ex && ex.value) {
          w();
          w(`**Example${ex.name ? ` (${ex.name})` : ""}:**`);
          w("```json");
          w(
            typeof ex.value === "string"
              ? ex.value
              : JSON.stringify(ex.value, null, 2),
          );
          w("```");
        }
      }
    }
  }

  if (spec.resources) {
    w("---");
    w("## API Endpoints");
    w();
    w("### Table of Contents");
    w();
    function tocResource(r, parent = "") {
      const p = parent + (r.relativeUri || "");
      if (r.methods) {
        for (const m of r.methods) {
          w(`- **${m.method.toUpperCase()}** \`${p}\``);
        }
      }
      if (r.resources) {
        for (const sub of r.resources) tocResource(sub, p);
      }
    }
    for (const r of spec.resources) tocResource(r);
    w();
    w("---");
    w();
    for (const resource of spec.resources) processResource(resource);
  }

  // Known issues
  w("---");
  w("## Known Issues");
  w();
  w("### Sort parameter required on /jobs (as of 2026-04-09)");
  w(
    "The `/jobs` endpoint hangs indefinitely when queried without a `sort` parameter.",
  );
  w(
    "Always include `sort=-start_date` (or another valid sort field) in all `/jobs` GET requests.",
  );
  w();
  w("### Equipment is a nested resource (not top-level)");
  w(
    "There is no `GET /equipment` endpoint. Equipment must be fetched via `GET /customers/{customer-id}/equipment`.",
  );
  w();

  return md;
}

// ─── Main ────────────────────────────────────────────────────────────────────

async function main() {
  const spec = await downloadSpec();
  const md = convert(spec);
  fs.writeFileSync(OUT_FILE, md);
  console.log(
    `\nWritten: ${OUT_FILE}\n  ${md.length.toLocaleString()} chars, ${md.split("\n").length.toLocaleString()} lines`,
  );
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
