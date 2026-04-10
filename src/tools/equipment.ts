import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getClient } from "../client.js";

interface EquipmentRecord {
  id: number;
  [key: string]: unknown;
}

interface CustomerRecord {
  id: number;
  customer_name: string;
  [key: string]: unknown;
}

export function registerEquipmentTools(server: McpServer): void {

server.registerTool(
  "get_equipment",
  {
    title: "Get Equipment",
    description:
      "Get equipment records for a customer. Requires either customer_id or customer_name (resolved to ID automatically). Equipment includes type, make, model, serial number, location, warranty info, and custom fields (filter sizes, belt specs, etc.). Optionally fetch a single equipment record by equipment_id.",
    inputSchema: {
      customer_name: z
        .string()
        .optional()
        .describe(
          "Customer name to look up equipment for (partial match). Resolved to customer_id internally. Either this or customer_id is required.",
        ),
      customer_id: z
        .number()
        .int()
        .optional()
        .describe(
          "Customer ID (skips name resolution). Either this or customer_name is required.",
        ),
      equipment_id: z
        .number()
        .int()
        .optional()
        .describe("Specific equipment ID to fetch a single record."),
      page: z
        .number()
        .int()
        .min(1)
        .optional()
        .describe("Page number (default: 1)."),
      per_page: z
        .number()
        .int()
        .min(1)
        .max(50)
        .optional()
        .describe("Results per page (default: 50, max: 50)."),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async (args) => {
    try {
      const client = getClient();
      let customerId = args.customer_id;

      // Resolve customer_name → customer_id
      if (!customerId) {
        if (!args.customer_name) {
          return {
            content: [
              {
                type: "text" as const,
                text: "Either customer_name or customer_id is required to look up equipment.",
              },
            ],
            isError: true,
          };
        }

        const search = await client.get<CustomerRecord[]>("customers", {
          "filters[name]": args.customer_name,
          fields: "id,customer_name",
          sort: "customer_name",
          "per-page": "10",
        });

        const matches = search.data;
        if (!Array.isArray(matches) || matches.length === 0) {
          return {
            content: [
              {
                type: "text" as const,
                text: `No customer found matching "${args.customer_name}".`,
              },
            ],
            isError: true,
          };
        }

        if (matches.length > 1) {
          // Check for exact match first
          const exact = matches.find(
            (c) =>
              c.customer_name.toLowerCase() ===
              args.customer_name!.toLowerCase(),
          );
          if (exact) {
            customerId = exact.id;
          } else {
            const list = matches
              .map((c) => `  - ${c.customer_name} (ID: ${c.id})`)
              .join("\n");
            return {
              content: [
                {
                  type: "text" as const,
                  text:
                    `Multiple customers match "${args.customer_name}":\n${list}\n\n` +
                    "Please use a more specific name or provide the customer_id directly.",
                },
              ],
            };
          }
        } else {
          customerId = matches[0].id;
        }
      }

      // Fetch equipment
      if (args.equipment_id) {
        // Single equipment record
        const response = await client.get<EquipmentRecord>(
          `customers/${customerId}/equipment/${args.equipment_id}`,
          { expand: "custom_fields" },
        );

        return {
          content: [
            {
              type: "text" as const,
              text:
                `Equipment record #${args.equipment_id}:\n\n` +
                JSON.stringify(response.data, null, 2),
            },
          ],
        };
      } else {
        // List all equipment for customer
        const params: Record<string, string> = {
          expand: "custom_fields",
          sort: "-updated_at",
          page: String(args.page ?? 1),
          "per-page": String(args.per_page ?? 50),
        };

        const response = await client.get<EquipmentRecord[]>(
          `customers/${customerId}/equipment`,
          params,
        );

        const equipment = response.data;
        const pagination = response.pagination;

        if (!Array.isArray(equipment) || equipment.length === 0) {
          return {
            content: [
              {
                type: "text" as const,
                text: `No equipment records found for customer ID ${customerId}.`,
              },
            ],
          };
        }

        let text = `Found ${pagination?.totalCount ?? equipment.length} equipment record(s) for customer ID ${customerId}:\n`;
        if (pagination && pagination.pageCount > 1) {
          text += `Page ${pagination.currentPage} of ${pagination.pageCount} (${pagination.totalCount} total results)\n`;
        }
        text += "\n" + JSON.stringify(equipment, null, 2);

        return { content: [{ type: "text" as const, text }] };
      }
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error fetching equipment: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

} // end registerEquipmentTools
