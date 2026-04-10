import "dotenv/config";
import { getClient } from "../src/client.js";
import { ServiceFusionApiError } from "../src/client.js";

async function probe(endpoint: string, body: Record<string, unknown>) {
  const client = getClient();
  const label = Object.keys(body).length === 0 ? "{}" : JSON.stringify(body).slice(0, 120);
  try {
    const response = await client.post(endpoint, body);
    console.log(`  POST /${endpoint} (${label}): 201 — SUCCESS`);
    console.log(`    Response: ${JSON.stringify(response.data, null, 2).slice(0, 1000)}`);
    return { success: true, data: response.data };
  } catch (err) {
    if (err instanceof ServiceFusionApiError) {
      console.log(`  POST /${endpoint} (${label}): ${err.statusCode}`);
      console.log(`    Body: ${err.responseBody.slice(0, 1000)}`);
      return { success: false, statusCode: err.statusCode, body: err.responseBody };
    }
    console.log(`  POST /${endpoint} (${label}): NETWORK ERROR — ${err instanceof Error ? err.message : err}`);
    return { success: false };
  }
}

async function main() {
  console.log("=== Create Endpoint Discovery Probe ===\n");

  // Round 1: empty body — discover required fields from validation errors
  console.log("--- Round 1: Empty body ---\n");

  console.log("customers:");
  await probe("customers", {});
  console.log();

  console.log("jobs:");
  await probe("jobs", {});
  console.log();

  console.log("estimates:");
  await probe("estimates", {});
  console.log();

  console.log("=== Round 1 Complete ===\n");

  // Round 2: add customer_name — discover additional required fields
  console.log("--- Round 2: With customer_name ---\n");

  console.log("customers (with customer_name):");
  await probe("customers", { customer_name: "ZZZ API PROBE TEST - DELETE ME" });
  console.log();

  console.log("jobs (with customer_name):");
  await probe("jobs", { customer_name: "ZZZ API PROBE TEST - DELETE ME" });
  console.log();

  console.log("estimates (with customer_name):");
  await probe("estimates", { customer_name: "ZZZ API PROBE TEST - DELETE ME" });
  console.log();

  console.log("=== Round 2 Complete ===\n");

  // Round 3: use a real customer name from the API's list — discover further required fields
  // Using "4J School District" from the validation error list
  const realCustomer = "4J School District";

  console.log("--- Round 3: Real customer name, minimal payload ---\n");

  console.log("jobs (real customer, no other fields):");
  await probe("jobs", { customer_name: realCustomer });
  console.log();

  console.log("estimates (real customer, no other fields):");
  await probe("estimates", { customer_name: realCustomer });
  console.log();

  console.log("=== Round 3 Complete ===\n");

  // Round 4: add category — try a known category value or a fake one to see the valid list
  console.log("--- Round 4: customer_name + category ---\n");

  console.log("jobs (fake category to discover valid values):");
  await probe("jobs", { customer_name: realCustomer, category: "INVALID_PROBE" });
  console.log();

  console.log("=== Round 4 Complete ===\n");

  // Round 5: valid customer + valid category — discover if more fields are needed
  console.log("--- Round 5: customer_name + valid category ---\n");

  console.log("jobs (real customer + real category):");
  await probe("jobs", {
    customer_name: realCustomer,
    category: "Commercial Service",
    description: "ZZZ API PROBE TEST - DELETE ME",
  });
  console.log();

  console.log("estimates (real customer + real category):");
  await probe("estimates", {
    customer_name: realCustomer,
    category: "Commercial Service",
    description: "ZZZ API PROBE TEST - DELETE ME",
  });
  console.log();

  console.log("=== Round 5 Complete ===\n");

  // Round 6: jobs need status too — probe with fake status to see valid values, then real status
  console.log("--- Round 6: jobs with fake status ---\n");

  console.log("jobs (fake status to discover valid values):");
  await probe("jobs", {
    customer_name: realCustomer,
    category: "Commercial Service",
    description: "ZZZ API PROBE TEST - DELETE ME",
    status: "INVALID_PROBE",
  });
  console.log();

  // Try with a known status from get_job_statuses
  console.log("jobs (real status 'Scheduled'):");
  await probe("jobs", {
    customer_name: realCustomer,
    category: "Commercial Service",
    description: "ZZZ API PROBE TEST - DELETE ME",
    status: "Scheduled",
  });
  console.log();

  console.log("=== Round 6 Complete ===");
}

main().catch((err) => {
  console.error("Probe failed:", err);
  process.exit(1);
});
