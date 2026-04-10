import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Load the full API reference once at startup
function loadApiReference(): string {
  const candidates = [
    path.join(__dirname, "..", "service-fusion-api-reference.md"),
    path.join(__dirname, "..", "..", "service-fusion-api-reference.md"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) {
      return fs.readFileSync(p, "utf-8");
    }
  }
  return "# Service Fusion API Reference\n\nReference file not found.";
}

const fullDoc = loadApiReference();

// Split the doc into sections by top-level ## headings
function splitSections(doc: string): Map<string, string> {
  const sections = new Map<string, string>();
  const lines = doc.split("\n");
  let currentKey = "overview";
  let currentLines: string[] = [];

  for (const line of lines) {
    const match = line.match(/^## (.+)/);
    if (match) {
      if (currentLines.length > 0) {
        sections.set(currentKey, currentLines.join("\n"));
      }
      currentKey = match[1].trim();
      currentLines = [line];
    } else {
      currentLines.push(line);
    }
  }
  if (currentLines.length > 0) {
    sections.set(currentKey, currentLines.join("\n"));
  }

  return sections;
}

const sections = splitSections(fullDoc);

function toSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[{}]+/g, "")
    .replace(/[^a-z0-9\-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "");
}

// Build the section index for the tool
const sectionList = [...sections.entries()].map(([name, content]) => ({
  name,
  slug: toSlug(name),
  lines: content.split("\n").length,
}));

const validSections = sectionList.map((s) => s.slug);

export function registerResources(server: McpServer): void {
  // ────────────────────────────────────────────
  // Tool: get_api_docs
  // ────────────────────────────────────────────
  server.registerTool(
    "get_api_docs",
    {
      title: "Get API Documentation",
      description:
        'Look up Service Fusion REST API documentation. Call with section="index" to see all available sections, or pass a specific section like "jobs", "customers", "estimates", "data-types", "authentication", etc. Returns official endpoint docs including parameters, filters, field lists, request/response schemas, and examples.',
      inputSchema: {
        section: z
          .string()
          .describe(
            'Section to retrieve. Use "index" for table of contents, or a section slug like "jobs", "customers", "estimates", "invoices", "techs", "data-types", "authentication", "known-issues". Use "full" for the complete reference (large).',
          ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
    },
    async (args) => {
      const requested = args.section.toLowerCase().trim();

      // Index
      if (requested === "index" || requested === "toc") {
        const index = sectionList
          .map(
            (s) =>
              `- **${s.name}** → section: "${s.slug}" (${s.lines} lines)`,
          )
          .join("\n");
        return {
          content: [
            {
              type: "text" as const,
              text:
                "# Service Fusion API Reference — Sections\n\n" +
                'Call get_api_docs with one of these section values:\n\n' +
                index,
            },
          ],
        };
      }

      // Full doc
      if (requested === "full" || requested === "all") {
        return {
          content: [
            {
              type: "text" as const,
              text: fullDoc,
            },
          ],
        };
      }

      // Find matching section — try exact slug match, then startsWith, then includes
      let match: string | undefined;
      for (const [name] of sections) {
        if (toSlug(name) === requested) {
          match = name;
          break;
        }
      }
      if (!match) {
        // startsWith: "customer" matches "customers", "job" matches "jobs"
        for (const [name] of sections) {
          const slug = toSlug(name);
          if (slug.startsWith(requested)) {
            match = name;
            break;
          }
        }
      }
      if (!match) {
        // contains: broader fallback
        for (const [name] of sections) {
          const slug = toSlug(name);
          if (slug.includes(requested)) {
            match = name;
            break;
          }
        }
      }

      if (match && sections.has(match)) {
        return {
          content: [
            {
              type: "text" as const,
              text: sections.get(match)!,
            },
          ],
        };
      }

      // No match — return suggestions
      const suggestions = sectionList
        .filter((s) => s.slug.includes(requested) || requested.includes(s.slug))
        .map((s) => s.slug);

      return {
        content: [
          {
            type: "text" as const,
            text:
              `Section "${requested}" not found.\n\n` +
              (suggestions.length > 0
                ? `Did you mean: ${suggestions.join(", ")}?\n\n`
                : "") +
              `Available sections: ${sectionList.map((s) => s.slug).join(", ")}\n\n` +
              'Call get_api_docs with section: "index" to see all sections with descriptions.',
          },
        ],
        isError: true,
      };
    },
  );

  // ────────────────────────────────────────────
  // MCP Resources (for clients that support them)
  // ────────────────────────────────────────────
  server.registerResource(
    "api-reference",
    "sf://api-reference/full",
    {
      description:
        "Complete Service Fusion REST API reference. Use the get_api_docs tool instead if your client doesn't support resources.",
      mimeType: "text/markdown",
    },
    async () => ({
      contents: [
        {
          uri: "sf://api-reference/full",
          mimeType: "text/markdown",
          text: fullDoc,
        },
      ],
    }),
  );

  for (const [name, content] of sections) {
    const slug = toSlug(name);
    const uri = `sf://api-reference/${slug}`;
    const description = name.startsWith("/")
      ? `SF API docs for ${name} endpoint.`
      : `SF API docs — ${name}.`;

    server.registerResource(
      `api-ref-${slug}`,
      uri,
      { description, mimeType: "text/markdown" },
      async () => ({
        contents: [{ uri, mimeType: "text/markdown", text: content }],
      }),
    );
  }
}
