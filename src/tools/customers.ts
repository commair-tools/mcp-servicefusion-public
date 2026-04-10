import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getClient } from "../client.js";
import { buildFilterParams } from "../utils/filters.js";

interface CustomerRecord {
  id: number;
  customer_name: string;
  [key: string]: unknown;
}

export function registerCustomerTools(server: McpServer): void {

server.registerTool(
  "search_customers",
  {
    title: "Search Customers",
    description:
      "Search for customers by name, phone, email, or address. Returns matching customer records with contact details. Use this to look up customer information or find the exact customer name for use with get_customer_jobs.",
    inputSchema: {
      name: z
        .string()
        .optional()
        .describe("Search by customer/company name (partial match)."),
      phone: z
        .string()
        .optional()
        .describe("Search by phone number (partial match)."),
      email: z
        .string()
        .optional()
        .describe("Search by email address (exact match)."),
      address: z
        .string()
        .optional()
        .describe("Search by street address (partial match)."),
      city: z
        .string()
        .optional()
        .describe("Filter by city (exact match)."),
      zip_code: z
        .string()
        .optional()
        .describe("Filter by zip/postal code (exact match)."),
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
      if (args.name) filters.name = args.name;
      if (args.phone) filters.phone = args.phone;
      if (args.email) filters.email = args.email;
      if (args.address) filters.address = args.address;
      if (args.city) filters.city = args.city;
      if (args.zip_code) filters.zip_code = args.zip_code;

      const filterParams = buildFilterParams(filters);
      const params: Record<string, string> = {
        ...filterParams,
        sort: "customer_name",
        page: String(args.page ?? 1),
        "per-page": String(args.per_page ?? 20),
      };

      const response = await client.get<CustomerRecord[]>(
        "customers",
        params,
      );
      const customers = response.data;
      const pagination = response.pagination;

      if (!Array.isArray(customers) || customers.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No customers found matching the search criteria.",
            },
          ],
        };
      }

      let text = `Found ${pagination?.totalCount ?? customers.length} customer(s) matching search criteria:\n`;
      if (pagination && pagination.pageCount > 1) {
        text += `Page ${pagination.currentPage} of ${pagination.pageCount} (${pagination.totalCount} total results)\n`;
      }
      text += "\n" + JSON.stringify(customers, null, 2);

      return { content: [{ type: "text" as const, text }] };
    } catch (error) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error searching customers: ${error instanceof Error ? error.message : String(error)}`,
          },
        ],
        isError: true,
      };
    }
  },
);

} // end registerCustomerTools
