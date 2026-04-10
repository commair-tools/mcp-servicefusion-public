import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getClient } from "../client.js";
import { buildFilterParams } from "../utils/filters.js";

interface InvoiceRecord {
  id: number;
  [key: string]: unknown;
}

export function registerInvoiceTools(server: McpServer): void {

server.registerTool(
  "get_open_invoices",
  {
    title: "Get Open Invoices",
    description:
      "Search invoices, optionally filtered by payment status or customer name. Use this to find outstanding balances, track payments, or review billing history.",
    inputSchema: {
      payment_status: z
        .string()
        .optional()
        .describe(
          "Filter by payment status (e.g., 'Outstanding', 'Partial', 'Paid'). Comma-separated for multiple.",
        ),
      customer_name: z
        .string()
        .optional()
        .describe("Filter by customer name (partial match)."),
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
        .describe("Results per page (default: 20, max: 50)."),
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

      const filters: Record<string, unknown> = {};
      if (args.payment_status) filters.payment_status = args.payment_status;
      if (args.customer_name) filters.customer_name = args.customer_name;

      const filterParams = buildFilterParams(filters);
      const params: Record<string, string> = {
        ...filterParams,
        page: String(args.page ?? 1),
        "per-page": String(args.per_page ?? 20),
      };

      const response = await client.get<InvoiceRecord[]>("invoices", params);
      const invoices = response.data;
      const pagination = response.pagination;

      if (!Array.isArray(invoices) || invoices.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No invoices found matching the search criteria.",
            },
          ],
        };
      }

      let text = `Found ${pagination?.totalCount ?? invoices.length} invoice(s):\n`;
      if (pagination && pagination.pageCount > 1) {
        text += `Page ${pagination.currentPage} of ${pagination.pageCount} (${pagination.totalCount} total results)\n`;
      }
      text += "\n" + JSON.stringify(invoices, null, 2);

      return { content: [{ type: "text" as const, text }] };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error fetching invoices: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

} // end registerInvoiceTools
