import "dotenv/config";
import { getClient } from "../src/client.js";
import { buildFilterParams } from "../src/utils/filters.js";
import { fetchAllPages } from "../src/utils/pagination.js";

const JOB_LIST_FIELDS = [
  "id", "number", "status", "description", "customer_name", "customer_id",
  "start_date", "city", "state_prov", "total", "due_total",
].join(",");

interface JobRecord {
  id: number;
  number: string;
  status: string;
  customer_name: string;
  description: string;
  start_date: string;
  [key: string]: unknown;
}

interface CustomerRecord {
  id: number;
  customer_name: string;
  [key: string]: unknown;
}

function summarizeJobs(jobs: JobRecord[]) {
  for (const j of jobs.slice(0, 5)) {
    console.log(`  Job #${j.number} | ${j.status} | ${j.customer_name} | ${j.start_date}`);
  }
  if (jobs.length > 5) console.log(`  ... and ${jobs.length - 5} more`);
}

async function main() {
  const client = getClient();

  // ---- 1. get_todays_jobs ----
  console.log("\n========== 1. get_todays_jobs ==========");
  const today = new Date().toISOString().split("T")[0];
  const todayFilters = buildFilterParams({ start_date: { gte: today, lte: today } });
  const todayRes = await fetchAllPages<JobRecord>(client, "jobs", {
    ...todayFilters,
    fields: JOB_LIST_FIELDS,
    expand: "techs_assigned",
    sort: "start_date,customer_name",
  });
  console.log(`Found ${todayRes.totalCount} jobs for today (${today})`);
  summarizeJobs(todayRes.items);

  // ---- 1b. Discover valid statuses ----
  console.log("\n========== 1b. job-statuses ==========");
  const statusRes = await client.get<Array<{ id: number; name: string; category: string }>>("job-statuses", { "per-page": "50" });
  const statuses = Array.isArray(statusRes.data) ? statusRes.data : [];
  for (const s of statuses) {
    console.log(`  ${s.name} (${s.category})`);
  }

  // ---- 2. search_jobs (first valid status) ----
  const firstStatus = statuses[0]?.name ?? "Scheduled";
  console.log(`\n========== 2. search_jobs (status=${firstStatus}) ==========`);
  const statusFilters = buildFilterParams({ status: firstStatus });
  const statusRes2 = await client.get<JobRecord[]>("jobs", {
    ...statusFilters,
    fields: JOB_LIST_FIELDS,
    expand: "techs_assigned",
    sort: "-start_date",
    page: "1",
    "per-page": "10",
  });
  const statusJobs = Array.isArray(statusRes2.data) ? statusRes2.data : [];
  console.log(`Found ${statusRes2.pagination?.totalCount ?? statusJobs.length} "${firstStatus}" jobs (showing first ${statusJobs.length})`);
  summarizeJobs(statusJobs);

  // Grab a job ID for test 4
  const allJobs = [...todayRes.items, ...statusJobs];
  const sampleJobId = allJobs[0]?.id;

  // ---- 3. search_customers ----
  console.log("\n========== 3. search_customers ==========");
  // Fetch a few customers without filter to see real data
  const allCustRes = await client.get<CustomerRecord[]>("customers", {
    page: "1",
    "per-page": "5",
  });
  const allCust = Array.isArray(allCustRes.data) ? allCustRes.data : [];
  console.log(`Total customers: ${allCustRes.pagination?.totalCount ?? allCust.length}`);
  for (const c of allCust.slice(0, 5)) {
    console.log(`  ID: ${c.id} | ${c.customer_name}`);
  }

  // Test the name filter — try filters[customer_name] on customers endpoint
  const sampleName = allCust[0]?.customer_name;
  if (sampleName) {
    const searchTerm = sampleName.split(" ")[0];
    console.log(`\n  Searching with filters[customer_name]="${searchTerm}"...`);
    try {
      const nameFilters = buildFilterParams({ customer_name: searchTerm });
      const nameRes = await client.get<CustomerRecord[]>("customers", {
        ...nameFilters,
        page: "1",
        "per-page": "5",
      });
      const nameResults = Array.isArray(nameRes.data) ? nameRes.data : [];
      console.log(`  filters[customer_name] => ${nameRes.pagination?.totalCount ?? nameResults.length} results`);
      for (const c of nameResults.slice(0, 3)) {
        console.log(`    ID: ${c.id} | ${c.customer_name}`);
      }
    } catch {
      console.log(`  filters[customer_name] not supported, trying filters[name]...`);
      try {
        const nameFilters = buildFilterParams({ name: searchTerm });
        const nameRes = await client.get<CustomerRecord[]>("customers", {
          ...nameFilters,
          page: "1",
          "per-page": "5",
        });
        const nameResults = Array.isArray(nameRes.data) ? nameRes.data : [];
        console.log(`  filters[name] => ${nameRes.pagination?.totalCount ?? nameResults.length} results`);
        for (const c of nameResults.slice(0, 3)) {
          console.log(`    ID: ${c.id} | ${c.customer_name}`);
        }
      } catch (err2) {
        console.log(`  filters[name] also failed: ${err2 instanceof Error ? err2.message : err2}`);
      }
    }
  }

  const sampleCustomerName = allCust[0]?.customer_name;

  // ---- 4. get_job_details ----
  console.log("\n========== 4. get_job_details ==========");
  if (sampleJobId) {
    const detailRes = await client.get<JobRecord>(`jobs/${sampleJobId}`, {
      expand: "techs_assigned,tasks,notes,equipment",
    });
    const job = detailRes.data;
    console.log(`Job #${job.number} — ${job.status} — ${job.customer_name}`);
    console.log(`  Description: ${(job.description ?? "(none)").slice(0, 100)}`);
    console.log(`  Start: ${job.start_date}`);
    const techs = job.techs_assigned;
    if (Array.isArray(techs) && techs.length > 0) {
      console.log(`  Techs: ${techs.map((t: Record<string, unknown>) => t.name ?? `${t.first_name} ${t.last_name}`).join(", ")}`);
    }
    const notes = job.notes;
    if (Array.isArray(notes)) {
      console.log(`  Notes: ${notes.length} note(s)`);
    }
  } else {
    console.log("  SKIPPED — no job ID available from previous tests");
  }

  // ---- 5. get_customer_jobs ----
  console.log("\n========== 5. get_customer_jobs ==========");
  if (sampleCustomerName) {
    const custJobFilters = buildFilterParams({ customer_name: sampleCustomerName });
    const custJobRes = await fetchAllPages<JobRecord>(client, "jobs", {
      ...custJobFilters,
      fields: JOB_LIST_FIELDS,
      expand: "techs_assigned",
      sort: "-start_date",
    });
    console.log(`Found ${custJobRes.totalCount} jobs for "${sampleCustomerName}"`);
    summarizeJobs(custJobRes.items);
  } else {
    console.log("  SKIPPED — no customer name available from previous tests");
  }

  console.log("\n========== ALL TESTS COMPLETE ==========");
}

main().catch((err) => {
  console.error("\nTest failed:", err);
  process.exit(1);
});
