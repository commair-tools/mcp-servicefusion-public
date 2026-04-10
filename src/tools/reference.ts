import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getClient } from "../client.js";
import { fetchAllPages } from "../utils/pagination.js";
import { StaticCache } from "../utils/cache.js";

// ────────────────────────────────────────────
// get_job_categories
// ────────────────────────────────────────────

interface CategoryRecord {
  id: number;
  name: string;
  [key: string]: unknown;
}

const categoryCache = new StaticCache<CategoryRecord[]>();

// ────────────────────────────────────────────
// get_sources
// ────────────────────────────────────────────

interface SourceRecord {
  id: number;
  name: string;
  [key: string]: unknown;
}

const sourceCache = new StaticCache<SourceRecord[]>();

// ────────────────────────────────────────────
// get_me
// ────────────────────────────────────────────

interface MeRecord {
  id: number;
  [key: string]: unknown;
}

export function registerReferenceTools(server: McpServer): void {

server.registerTool(
  "get_job_categories",
  {
    title: "Get Job Categories",
    description:
      "List all available job categories (e.g., 'Commercial Service', 'Residential Install'). Use these values when creating jobs or filtering by category. Results are cached for 30 minutes.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async () => {
    try {
      const cached = categoryCache.get("job-categories");
      if (cached) {
        return {
          content: [
            {
              type: "text" as const,
              text:
                `${cached.length} job categories (cached):\n\n` +
                JSON.stringify(cached, null, 2),
            },
          ],
        };
      }

      const client = getClient();
      const { items, totalCount } = await fetchAllPages<CategoryRecord>(
        client,
        "job-categories",
      );

      categoryCache.set("job-categories", items);

      return {
        content: [
          {
            type: "text" as const,
            text:
              `${totalCount} job categories:\n\n` +
              JSON.stringify(items, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error fetching job categories: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

server.registerTool(
  "get_sources",
  {
    title: "Get Lead Sources",
    description:
      "List all available lead sources. Use these values when creating jobs, estimates, or customers. Results are cached for 30 minutes.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async () => {
    try {
      const cached = sourceCache.get("sources");
      if (cached) {
        return {
          content: [
            {
              type: "text" as const,
              text:
                `${cached.length} lead sources (cached):\n\n` +
                JSON.stringify(cached, null, 2),
            },
          ],
        };
      }

      const client = getClient();
      const { items, totalCount } = await fetchAllPages<SourceRecord>(
        client,
        "sources",
      );

      sourceCache.set("sources", items);

      return {
        content: [
          {
            type: "text" as const,
            text:
              `${totalCount} lead sources:\n\n` +
              JSON.stringify(items, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error fetching lead sources: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

server.registerTool(
  "get_me",
  {
    title: "Get Current User",
    description:
      "Get current authenticated user info. Useful for verifying API connectivity and credentials.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async () => {
    try {
      const client = getClient();
      const response = await client.get<MeRecord>("me");
      const user = response.data;

      return {
        content: [
          {
            type: "text" as const,
            text: "Current user:\n\n" + JSON.stringify(user, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error fetching current user: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

} // end registerReferenceTools
