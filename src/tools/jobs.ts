import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getClient } from "../client.js";
import { buildFilterParams } from "../utils/filters.js";
import { fetchAllPages } from "../utils/pagination.js";
import { StaticCache } from "../utils/cache.js";

// -- Shared constants --

const JOB_LIST_FIELDS = [
  "id", "number", "status", "sub_status", "priority",
  "description", "customer_name", "customer_id",
  "contact_first_name", "contact_last_name",
  "street_1", "city", "state_prov", "postal_code", "location_name",
  "start_date", "end_date",
  "category", "total", "due_total", "payment_status",
  "is_requires_follow_up",
].join(",");

const JOB_LIST_EXPAND = "techs_assigned";

const JOB_DETAIL_EXPAND = [
  "techs_assigned", "tasks", "notes", "equipment",
  "products", "services", "other_charges", "labor_charges",
  "expenses", "payments", "invoices",
  "visits", "visits.techs_assigned",
  "pictures", "documents",
].join(",");

interface StatusRecord {
  id: number;
  code: string;
  name: string;
  is_custom: boolean;
  category: string;
}

const statusCache = new StaticCache<StatusRecord[]>();

interface JobRecord {
  id: number;
  number: string;
  status: string;
  customer_name: string;
  start_date: string;
  [key: string]: unknown;
}

// -- Helpers --

function formatJobListResponse(
  jobs: JobRecord[],
  summary: string,
  pagination?: { currentPage: number; pageCount: number; totalCount: number } | null,
) {
  let text = summary + "\n\n";
  if (pagination && pagination.pageCount > 1) {
    text += `Page ${pagination.currentPage} of ${pagination.pageCount} (${pagination.totalCount} total results)\n\n`;
  }
  text += JSON.stringify(jobs, null, 2);
  return { content: [{ type: "text" as const, text }] };
}

function errorResult(message: string) {
  return { content: [{ type: "text" as const, text: message }], isError: true };
}

function formatStatusResponse(statuses: StatusRecord[], suffix: string) {
  const grouped: Record<string, string[]> = {};
  for (const s of statuses) {
    const cat = s.category || "OTHER";
    if (!grouped[cat]) grouped[cat] = [];
    grouped[cat].push(s.name);
  }

  let text = `${statuses.length} job statuses available ${suffix}\n\n`;
  for (const [category, names] of Object.entries(grouped)) {
    text += `${category}:\n  ${names.join(", ")}\n\n`;
  }
  return { content: [{ type: "text" as const, text: text.trimEnd() }] };
}

// -- Registration --

export function registerJobTools(server: McpServer): void {

// -- Tool 1: get_todays_jobs --

server.registerTool(
  "get_todays_jobs",
  {
    title: "Get Today's Jobs",
    description:
      "Get all jobs scheduled for today. Returns jobs with start_date matching today's date, including assigned technicians. Use this for daily dispatch review, morning briefings, or checking the current day's workload.",
    inputSchema: {
      status: z
        .string()
        .optional()
        .describe(
          "Filter by job status (e.g., 'Scheduled', 'Dispatched', 'In Progress'). Comma-separated for multiple statuses. Omit to get all statuses.",
        ),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ status }) => {
    try {
      const client = getClient();
      const today = new Date().toISOString().split("T")[0];

      const filters: Record<string, unknown> = {
        start_date: { gte: today, lte: today },
      };
      if (status) filters.status = status;

      const filterParams = buildFilterParams(filters);
      const params: Record<string, string> = {
        ...filterParams,
        fields: JOB_LIST_FIELDS,
        expand: JOB_LIST_EXPAND,
        sort: "start_date,customer_name",
      };

      const { items, totalCount } = await fetchAllPages<JobRecord>(
        client,
        "jobs",
        params,
      );

      if (items.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No jobs found for today (${today})${status ? ` with status: ${status}` : ""}.`,
            },
          ],
        };
      }

      return formatJobListResponse(
        items,
        `Found ${totalCount} job${totalCount !== 1 ? "s" : ""} for today (${today})${status ? ` with status: ${status}` : ""}:`,
      );
    } catch (error) {
      return errorResult(
        `Error fetching today's jobs: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
);

// -- Tool 2: search_jobs --

server.registerTool(
  "search_jobs",
  {
    title: "Search Jobs",
    description:
      "Search for jobs with flexible filters. Supports filtering by status, customer name, date range, address, phone, email, category, and more. Returns paginated results sorted by most recent first by default.",
    inputSchema: {
      status: z
        .string()
        .optional()
        .describe(
          "Filter by job status. Comma-separated for multiple (e.g., 'Open,Scheduled'). Common statuses: Open, Scheduled, Dispatched, In Progress, Completed, Cancelled.",
        ),
      sub_status: z
        .string()
        .optional()
        .describe(
          "Filter by sub-status (exact match). May not be supported by all accounts.",
        ),
      customer_name: z
        .string()
        .optional()
        .describe("Filter by customer name (partial match)."),
      start_date_gte: z
        .string()
        .optional()
        .describe("Jobs starting on or after this date (YYYY-MM-DD)."),
      start_date_lte: z
        .string()
        .optional()
        .describe("Jobs starting on or before this date (YYYY-MM-DD)."),
      end_date_gte: z
        .string()
        .optional()
        .describe("Jobs ending on or after this date (YYYY-MM-DD)."),
      end_date_lte: z
        .string()
        .optional()
        .describe("Jobs ending on or before this date (YYYY-MM-DD)."),
      address: z
        .string()
        .optional()
        .describe("Filter by job address (partial match)."),
      city: z
        .string()
        .optional()
        .describe("Filter by city (exact match)."),
      zip_code: z
        .string()
        .optional()
        .describe("Filter by zip/postal code (exact match)."),
      phone: z
        .string()
        .optional()
        .describe("Filter by phone number (partial match)."),
      email: z
        .string()
        .optional()
        .describe("Filter by email address (exact match)."),
      category: z
        .string()
        .optional()
        .describe("Filter by job category. Comma-separated for multiple."),
      source: z
        .string()
        .optional()
        .describe("Filter by lead source. Comma-separated for multiple."),
      number: z
        .string()
        .optional()
        .describe("Filter by job number (partial match)."),
      sort: z
        .string()
        .optional()
        .describe(
          "Sort results. Prefix with '-' for descending. Examples: '-start_date', 'customer_name', '-created_at'. Default: '-start_date'.",
        ),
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
      if (args.status) filters.status = args.status;
      if (args.sub_status) filters.sub_status = args.sub_status;
      if (args.customer_name) filters.customer_name = args.customer_name;
      if (args.address) filters.address = args.address;
      if (args.city) filters.city = args.city;
      if (args.zip_code) filters.zip_code = args.zip_code;
      if (args.phone) filters.phone = args.phone;
      if (args.email) filters.email = args.email;
      if (args.category) filters.category = args.category;
      if (args.source) filters.source = args.source;
      if (args.number) filters.number = args.number;

      if (args.start_date_gte || args.start_date_lte) {
        filters.start_date = {
          ...(args.start_date_gte ? { gte: args.start_date_gte } : {}),
          ...(args.start_date_lte ? { lte: args.start_date_lte } : {}),
        };
      }
      if (args.end_date_gte || args.end_date_lte) {
        filters.end_date = {
          ...(args.end_date_gte ? { gte: args.end_date_gte } : {}),
          ...(args.end_date_lte ? { lte: args.end_date_lte } : {}),
        };
      }

      const filterParams = buildFilterParams(filters);
      const params: Record<string, string> = {
        ...filterParams,
        fields: JOB_LIST_FIELDS,
        expand: JOB_LIST_EXPAND,
        sort: args.sort ?? "-start_date",
        page: String(args.page ?? 1),
        "per-page": String(args.per_page ?? 20),
      };

      const response = await client.get<JobRecord[]>("jobs", params);
      const jobs = response.data;
      const pagination = response.pagination;

      if (!Array.isArray(jobs) || jobs.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: "No jobs found matching the search criteria.",
            },
          ],
        };
      }

      return formatJobListResponse(
        jobs,
        `Found ${pagination?.totalCount ?? jobs.length} job(s) matching search criteria:`,
        pagination,
      );
    } catch (error) {
      return errorResult(
        `Error searching jobs: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
);

// -- Tool 3: get_job_details --

server.registerTool(
  "get_job_details",
  {
    title: "Get Job Details",
    description:
      "Get complete details for a single job by its internal ID or display number. Returns the full job record with all related data: assigned technicians, tasks, notes, equipment, products, services, charges, payments, invoices, and visit history. Provide either job_id (internal) or job_number (display).",
    inputSchema: {
      job_id: z
        .number()
        .int()
        .positive()
        .optional()
        .describe("Internal numeric job ID. Provide this OR job_number."),
      job_number: z
        .string()
        .optional()
        .describe(
          "Display job number as shown in Service Fusion (e.g., '76633'). Provide this OR job_id.",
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
    try {
      if (!args.job_id && !args.job_number) {
        return errorResult(
          "Provide either job_id (internal ID) or job_number (display number).",
        );
      }

      const client = getClient();
      let resolvedId = args.job_id;

      if (!resolvedId && args.job_number) {
        const search = await client.get<JobRecord[]>("jobs", {
          "filters[number]": args.job_number,
          "per-page": "1",
          fields: "id,number",
          sort: "-start_date",
        });
        const matches = search.data;
        if (!Array.isArray(matches) || matches.length === 0) {
          return errorResult(
            `No job found with number "${args.job_number}".`,
          );
        }
        resolvedId = matches[0].id as number;
      }

      const response = await client.get<JobRecord>(`jobs/${resolvedId}`, {
        expand: JOB_DETAIL_EXPAND,
      });

      const job = response.data;
      const summary = `Job #${job.number ?? resolvedId} — ${job.status ?? "Unknown"} — ${job.customer_name ?? "Unknown Customer"}`;

      return {
        content: [
          {
            type: "text" as const,
            text: summary + "\n\n" + JSON.stringify(job, null, 2),
          },
        ],
      };
    } catch (error) {
      const ref = args.job_number
        ? `job number "${args.job_number}"`
        : `job ID ${args.job_id}`;
      return errorResult(
        `Error fetching ${ref}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
);

// -- Tool 4: get_customer_jobs --

server.registerTool(
  "get_customer_jobs",
  {
    title: "Get Customer Jobs",
    description:
      "Get all jobs for a customer by name. Returns the complete job history sorted by most recent first, including assigned technicians. Use search_customers first to find the exact customer name.",
    inputSchema: {
      customer_name: z
        .string()
        .describe(
          "The customer name to search for (partial match). Use search_customers first to find the exact name.",
        ),
      status: z
        .string()
        .optional()
        .describe(
          "Optionally filter by job status. Comma-separated for multiple (e.g., 'Open,Scheduled').",
        ),
    },
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async ({ customer_name, status }) => {
    try {
      const client = getClient();

      const filters: Record<string, unknown> = {
        customer_name,
      };
      if (status) filters.status = status;

      const filterParams = buildFilterParams(filters);
      const params: Record<string, string> = {
        ...filterParams,
        fields: JOB_LIST_FIELDS,
        expand: JOB_LIST_EXPAND,
        sort: "-start_date",
      };

      const { items, totalCount } = await fetchAllPages<JobRecord>(
        client,
        "jobs",
        params,
      );

      if (items.length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text: `No jobs found for customer "${customer_name}"${status ? ` with status: ${status}` : ""}.`,
            },
          ],
        };
      }

      return formatJobListResponse(
        items,
        `Found ${totalCount} job${totalCount !== 1 ? "s" : ""} for "${customer_name}"${status ? ` with status: ${status}` : ""}:`,
      );
    } catch (error) {
      return errorResult(
        `Error fetching jobs for customer "${customer_name}": ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
);

// -- Tool 5: get_job_statuses --

server.registerTool(
  "get_job_statuses",
  {
    title: "Get Job Statuses",
    description:
      "List all available job statuses. Returns status names grouped by category (OPEN, OPEN_ACTIVE, CLOSED). Useful for knowing valid status values when filtering jobs. Results are cached for 30 minutes.",
    annotations: {
      readOnlyHint: true,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  },
  async () => {
    try {
      const cached = statusCache.get("job-statuses");
      if (cached) {
        return formatStatusResponse(cached, "(cached)");
      }

      const client = getClient();
      const { items } = await fetchAllPages<StatusRecord>(
        client,
        "job-statuses",
      );

      statusCache.set("job-statuses", items);
      return formatStatusResponse(items, "");
    } catch (error) {
      return errorResult(
        `Error fetching job statuses: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
);

} // end registerJobTools
