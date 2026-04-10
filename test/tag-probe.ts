import "dotenv/config";
import { getClient } from "../src/client.js";
import * as fs from "fs";

const JOB_ID = 76633;
const EXPAND = [
  "techs_assigned",
  "tasks",
  "notes",
  "equipment",
  "custom_fields",
  "products",
  "services",
  "other_charges",
  "labor_charges",
  "expenses",
  "payments",
  "invoices",
  "visits",
  "signatures",
  "documents",
  "pictures",
  "agents",
].join(",");

const TAGS_TO_FIND = ["CM", "Quarterly"];

function searchForTags(
  obj: unknown,
  path: string,
  results: { path: string; value: unknown }[],
): void {
  if (obj == null) return;

  if (typeof obj === "string") {
    for (const tag of TAGS_TO_FIND) {
      if (obj.includes(tag)) {
        results.push({ path, value: obj.length > 200 ? obj.slice(0, 200) + "..." : obj });
      }
    }
    return;
  }

  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      searchForTags(obj[i], `${path}[${i}]`, results);
    }
    return;
  }

  if (typeof obj === "object") {
    for (const [key, value] of Object.entries(obj as Record<string, unknown>)) {
      // Flag key names that look tag-related
      const keyLower = key.toLowerCase();
      if (
        keyLower.includes("tag") ||
        keyLower.includes("label") ||
        keyLower.includes("flag")
      ) {
        results.push({
          path: `${path}.${key} [KEY MATCH]`,
          value: typeof value === "string" && value.length > 200 ? value.slice(0, 200) + "..." : value,
        });
      }
      searchForTags(value, `${path}.${key}`, results);
    }
  }
}

async function main() {
  console.log(`=== Tag Probe: Job #${JOB_ID} ===\n`);

  const client = getClient();

  // First, find the internal ID by searching for the job number
  console.log(`Searching for job number ${JOB_ID}...`);
  const searchResponse = await client.get<Record<string, unknown>[]>("jobs", {
    "filters[number]": String(JOB_ID),
    "per-page": "1",
    fields: "id,number",
  });
  const matches = searchResponse.data;
  if (!Array.isArray(matches) || matches.length === 0) {
    console.log("ERROR: No job found with that number.");
    return;
  }
  const internalId = matches[0].id;
  console.log(`Found internal ID: ${internalId}\n`);

  console.log(`Fetching with expand: ${EXPAND}\n`);
  const response = await client.get<Record<string, unknown>>(`jobs/${internalId}`, {
    expand: EXPAND,
  });

  const job = response.data;

  // Write full JSON to file for manual inspection
  const outPath = "test/tag-probe-output.json";
  fs.writeFileSync(outPath, JSON.stringify(job, null, 2), "utf-8");
  console.log(`Full response written to ${outPath}\n`);

  // Show all top-level keys
  console.log("--- Top-level keys ---");
  for (const [key, value] of Object.entries(job)) {
    const type =
      value === null
        ? "null"
        : Array.isArray(value)
          ? `array[${value.length}]`
          : typeof value;
    const preview =
      typeof value === "string"
        ? ` = "${value.slice(0, 80)}"`
        : typeof value === "number" || typeof value === "boolean"
          ? ` = ${value}`
          : "";
    console.log(`  ${key}: ${type}${preview}`);
  }

  // Deep search for tag strings
  console.log("\n--- Searching for tag strings: CM, Quarterly ---\n");
  const results: { path: string; value: unknown }[] = [];
  searchForTags(job, "job", results);

  if (results.length === 0) {
    console.log("  NO MATCHES FOUND for 'CM' or 'Quarterly' in any field.");
  } else {
    for (const r of results) {
      console.log(`  FOUND at: ${r.path}`);
      console.log(`    Value: ${JSON.stringify(r.value)}`);
      console.log();
    }
  }

  console.log(`\n--- Summary ---`);
  console.log(`Total matches: ${results.length}`);
  console.log(`Rate limit remaining: ${response.rateLimit.remaining}`);
  console.log("\n=== Probe Complete ===");
}

main().catch((err) => {
  console.error("Probe failed:", err);
  process.exit(1);
});
