import { z } from "zod";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { getClient } from "../client.js";
import { ServiceFusionApiError } from "../client.js";

interface CreatedRecord {
  id: number;
  number?: string;
  status?: string;
  customer_name?: string;
  [key: string]: unknown;
}

function errorResult(message: string) {
  return {
    content: [{ type: "text" as const, text: message }],
    isError: true,
  };
}

export function registerCreateTools(server: McpServer): void {

// ────────────────────────────────────────────
// create_job
// ────────────────────────────────────────────

server.registerTool(
  "create_job",
  {
    title: "Create Job",
    description:
      "Create a new service job in Service Fusion. Requires an exact customer name (use search_customers to find it), a category (use get_job_categories or try 'Commercial Service', 'Residential Service', etc.), and a status (use get_job_statuses or try 'Scheduled', 'Confirmed', etc.). Returns the created job record with its assigned job number.",
    inputSchema: {
      customer_name: z
        .string()
        .min(1)
        .describe(
          "Exact customer name as it appears in Service Fusion. Use search_customers to find the correct name.",
        ),
      category: z
        .string()
        .min(1)
        .describe(
          "Job category — must be an exact match (e.g., 'Commercial Service', 'Residential Service', 'Commercial Install', 'Residential Install', 'Commercial Maintenance', 'Residential Maintenance').",
        ),
      status: z
        .string()
        .min(1)
        .describe(
          "Job status — must be an exact match (e.g., 'Scheduled', 'Confirmed', 'Unscheduled'). Use get_job_statuses for the full list.",
        ),
      description: z
        .string()
        .optional()
        .describe("Job description / work to be performed."),
      start_date: z
        .string()
        .optional()
        .describe(
          "Scheduled start date/time (ISO 8601: YYYY-MM-DDTHH:MM:SS or YYYY-MM-DD).",
        ),
      end_date: z
        .string()
        .optional()
        .describe("Scheduled end date/time (ISO 8601)."),
      source: z
        .string()
        .optional()
        .describe("Lead source (exact match). Use get_sources for valid values."),
      priority: z
        .string()
        .optional()
        .describe("Job priority (e.g., 'Normal', 'High', 'Emergency'). Default: 'Normal'."),
      contact_first_name: z
        .string()
        .optional()
        .describe("On-site contact first name (overrides customer default)."),
      contact_last_name: z
        .string()
        .optional()
        .describe("On-site contact last name (overrides customer default)."),
      street_1: z
        .string()
        .optional()
        .describe("Job site street address (overrides customer default)."),
      city: z
        .string()
        .optional()
        .describe("Job site city (overrides customer default)."),
      state_prov: z
        .string()
        .optional()
        .describe("Job site state/province (overrides customer default)."),
      postal_code: z
        .string()
        .optional()
        .describe("Job site postal code (overrides customer default)."),
      tech_notes: z
        .string()
        .optional()
        .describe("Internal notes visible to technicians."),
      note_to_customer: z
        .string()
        .optional()
        .describe("Notes visible to the customer."),
      po_number: z
        .string()
        .optional()
        .describe("Customer purchase order number."),
      payment_type: z
        .string()
        .optional()
        .describe("Payment type (e.g., 'Check', 'Credit Card')."),
      called_in_by: z
        .string()
        .optional()
        .describe("Name of person who called in the job."),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  async (args) => {
    try {
      const client = getClient();

      const payload: Record<string, unknown> = {
        customer_name: args.customer_name,
        category: args.category,
        status: args.status,
      };
      if (args.description) payload.description = args.description;
      if (args.start_date) payload.start_date = args.start_date;
      if (args.end_date) payload.end_date = args.end_date;
      if (args.source) payload.source = args.source;
      if (args.priority) payload.priority = args.priority;
      if (args.contact_first_name)
        payload.contact_first_name = args.contact_first_name;
      if (args.contact_last_name)
        payload.contact_last_name = args.contact_last_name;
      if (args.street_1) payload.street_1 = args.street_1;
      if (args.city) payload.city = args.city;
      if (args.state_prov) payload.state_prov = args.state_prov;
      if (args.postal_code) payload.postal_code = args.postal_code;
      if (args.tech_notes) payload.tech_notes = args.tech_notes;
      if (args.note_to_customer)
        payload.note_to_customer = args.note_to_customer;
      if (args.po_number) payload.po_number = args.po_number;
      if (args.payment_type) payload.payment_type = args.payment_type;
      if (args.called_in_by) payload.called_in_by = args.called_in_by;

      const response = await client.post<CreatedRecord>("jobs", payload);
      const job = response.data;

      const summary =
        `Job created successfully: Job #${job.number ?? job.id}` +
        ` — ${job.status ?? "New"}` +
        ` — ${job.customer_name ?? args.customer_name}`;

      return {
        content: [
          {
            type: "text" as const,
            text: summary + "\n\n" + JSON.stringify(job, null, 2),
          },
        ],
      };
    } catch (error) {
      if (error instanceof ServiceFusionApiError) {
        return errorResult(
          `Failed to create job (HTTP ${error.statusCode}):\n${error.responseBody}`,
        );
      }
      return errorResult(
        `Error creating job: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
);

// ────────────────────────────────────────────
// create_estimate
// ────────────────────────────────────────────

server.registerTool(
  "create_estimate",
  {
    title: "Create Estimate",
    description:
      "Create a new estimate in Service Fusion. Requires an exact customer name (use search_customers to find it) and a category. Returns the created estimate record with its assigned number.",
    inputSchema: {
      customer_name: z
        .string()
        .min(1)
        .describe(
          "Exact customer name as it appears in Service Fusion. Use search_customers to find the correct name.",
        ),
      category: z
        .string()
        .min(1)
        .describe(
          "Estimate category — must be an exact match (e.g., 'Commercial Service', 'Residential Service', 'Commercial Install').",
        ),
      description: z
        .string()
        .optional()
        .describe("Estimate description / work to be quoted."),
      start_date: z
        .string()
        .optional()
        .describe(
          "Proposed start date/time (ISO 8601: YYYY-MM-DDTHH:MM:SS or YYYY-MM-DD).",
        ),
      end_date: z
        .string()
        .optional()
        .describe("Proposed end date/time (ISO 8601)."),
      source: z
        .string()
        .optional()
        .describe("Lead source (exact match). Use get_sources for valid values."),
      contact_first_name: z
        .string()
        .optional()
        .describe("On-site contact first name (overrides customer default)."),
      contact_last_name: z
        .string()
        .optional()
        .describe("On-site contact last name (overrides customer default)."),
      street_1: z
        .string()
        .optional()
        .describe("Site street address (overrides customer default)."),
      city: z
        .string()
        .optional()
        .describe("Site city (overrides customer default)."),
      state_prov: z
        .string()
        .optional()
        .describe("Site state/province (overrides customer default)."),
      postal_code: z
        .string()
        .optional()
        .describe("Site postal code (overrides customer default)."),
      tech_notes: z
        .string()
        .optional()
        .describe("Internal notes."),
      note_to_customer: z
        .string()
        .optional()
        .describe("Notes visible to the customer."),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  async (args) => {
    try {
      const client = getClient();

      const payload: Record<string, unknown> = {
        customer_name: args.customer_name,
        category: args.category,
      };
      if (args.description) payload.description = args.description;
      if (args.start_date) payload.start_date = args.start_date;
      if (args.end_date) payload.end_date = args.end_date;
      if (args.source) payload.source = args.source;
      if (args.contact_first_name)
        payload.contact_first_name = args.contact_first_name;
      if (args.contact_last_name)
        payload.contact_last_name = args.contact_last_name;
      if (args.street_1) payload.street_1 = args.street_1;
      if (args.city) payload.city = args.city;
      if (args.state_prov) payload.state_prov = args.state_prov;
      if (args.postal_code) payload.postal_code = args.postal_code;
      if (args.tech_notes) payload.tech_notes = args.tech_notes;
      if (args.note_to_customer)
        payload.note_to_customer = args.note_to_customer;

      const response = await client.post<CreatedRecord>("estimates", payload);
      const estimate = response.data;

      const summary =
        `Estimate created successfully:` +
        ` #${estimate.number ?? estimate.id}` +
        ` — ${estimate.status ?? "Estimate Requested"}` +
        ` — ${estimate.customer_name ?? args.customer_name}`;

      return {
        content: [
          {
            type: "text" as const,
            text: summary + "\n\n" + JSON.stringify(estimate, null, 2),
          },
        ],
      };
    } catch (error) {
      if (error instanceof ServiceFusionApiError) {
        return errorResult(
          `Failed to create estimate (HTTP ${error.statusCode}):\n${error.responseBody}`,
        );
      }
      return errorResult(
        `Error creating estimate: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
);

// ────────────────────────────────────────────
// create_customer
// ────────────────────────────────────────────

server.registerTool(
  "create_customer",
  {
    title: "Create Customer",
    description:
      "Create a new customer record in Service Fusion. Note: This endpoint may require elevated API permissions. If you get a 403 error, customer creation must be done through the Service Fusion web UI instead.",
    inputSchema: {
      customer_name: z
        .string()
        .min(1)
        .describe("Customer or company name."),
      first_name: z
        .string()
        .optional()
        .describe("Primary contact first name."),
      last_name: z
        .string()
        .optional()
        .describe("Primary contact last name."),
      email: z
        .string()
        .optional()
        .describe("Primary contact email address."),
      phone: z
        .string()
        .optional()
        .describe("Primary phone number."),
      mobile_phone: z
        .string()
        .optional()
        .describe("Mobile phone number."),
      street_1: z
        .string()
        .optional()
        .describe("Street address line 1."),
      street_2: z
        .string()
        .optional()
        .describe("Street address line 2 (suite, unit, etc.)."),
      city: z
        .string()
        .optional()
        .describe("City."),
      state_prov: z
        .string()
        .optional()
        .describe("State or province (2-letter code, e.g., 'TX')."),
      postal_code: z
        .string()
        .optional()
        .describe("ZIP or postal code."),
      source: z
        .string()
        .optional()
        .describe("Lead source."),
      payment_type: z
        .string()
        .optional()
        .describe("Default payment type."),
      notes: z
        .string()
        .optional()
        .describe("Customer notes."),
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  async (args) => {
    try {
      const client = getClient();

      const payload: Record<string, unknown> = {
        customer_name: args.customer_name,
      };
      if (args.first_name) payload.first_name = args.first_name;
      if (args.last_name) payload.last_name = args.last_name;
      if (args.email) payload.email = args.email;
      if (args.phone) payload.phone = args.phone;
      if (args.mobile_phone) payload.mobile_phone = args.mobile_phone;
      if (args.street_1) payload.street_1 = args.street_1;
      if (args.street_2) payload.street_2 = args.street_2;
      if (args.city) payload.city = args.city;
      if (args.state_prov) payload.state_prov = args.state_prov;
      if (args.postal_code) payload.postal_code = args.postal_code;
      if (args.source) payload.source = args.source;
      if (args.payment_type) payload.payment_type = args.payment_type;
      if (args.notes) payload.notes = args.notes;

      const response = await client.post<CreatedRecord>("customers", payload);
      const customer = response.data;

      const summary =
        `Customer created successfully: ID ${customer.id}` +
        ` — ${customer.customer_name ?? args.customer_name}`;

      return {
        content: [
          {
            type: "text" as const,
            text: summary + "\n\n" + JSON.stringify(customer, null, 2),
          },
        ],
      };
    } catch (error) {
      if (error instanceof ServiceFusionApiError) {
        if (error.statusCode === 403) {
          return errorResult(
            "Failed to create customer: 403 Forbidden. The current API credentials do not have permission to create customers. Please create the customer through the Service Fusion web UI instead.",
          );
        }
        return errorResult(
          `Failed to create customer (HTTP ${error.statusCode}):\n${error.responseBody}`,
        );
      }
      return errorResult(
        `Error creating customer: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  },
);

} // end registerCreateTools
