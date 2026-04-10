import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getClient } from "../client.js";
import { fetchAllPages } from "../utils/pagination.js";
import { StaticCache } from "../utils/cache.js";

interface TechRecord {
  id: number;
  first_name: string;
  last_name: string;
  [key: string]: unknown;
}

const techCache = new StaticCache<TechRecord[]>();

export function registerTechTools(server: McpServer): void {

server.registerTool(
  "get_techs",
  {
    title: "Get Technicians",
    description:
      "List all technicians. Returns tech names and details. Results are cached for 30 minutes.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async () => {
    try {
      const cached = techCache.get("techs");
      if (cached) {
        return {
          content: [
            {
              type: "text" as const,
              text: `${cached.length} technicians (cached):\n\n` +
                JSON.stringify(cached, null, 2),
            },
          ],
        };
      }

      const client = getClient();
      const { items, totalCount } = await fetchAllPages<TechRecord>(
        client,
        "techs",
      );

      techCache.set("techs", items);

      return {
        content: [
          {
            type: "text" as const,
            text: `${totalCount} technicians:\n\n` +
              JSON.stringify(items, null, 2),
          },
        ],
      };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error fetching technicians: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

} // end registerTechTools
