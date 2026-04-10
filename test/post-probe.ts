import "dotenv/config";
import { getClient } from "../src/client.js";
import { ServiceFusionApiError } from "../src/client.js";

async function probePost(endpoint: string) {
  const client = getClient();
  try {
    const response = await client.post(endpoint, {});
    console.log(`  POST /${endpoint}: ${200} — SUCCESS (unexpected!)`);
    console.log(`    Response: ${JSON.stringify(response.data).slice(0, 200)}`);
  } catch (err) {
    if (err instanceof ServiceFusionApiError) {
      const bodyPreview = err.responseBody.slice(0, 200);
      console.log(`  POST /${endpoint}: ${err.statusCode} — ${interpretStatus(err.statusCode)}`);
      console.log(`    Body: ${bodyPreview}`);
    } else {
      console.log(`  POST /${endpoint}: NETWORK ERROR — ${err instanceof Error ? err.message : err}`);
    }
  }
}

function interpretStatus(code: number): string {
  switch (code) {
    case 405: return "Method Not Allowed (POST not supported)";
    case 422: return "Validation Error (POST exists, needs proper payload)";
    case 400: return "Bad Request (POST may exist, needs proper payload)";
    case 401: return "Unauthorized";
    case 403: return "Forbidden";
    case 404: return "Not Found";
    default: return `HTTP ${code}`;
  }
}

async function main() {
  console.log("=== POST Method Probe ===\n");
  console.log("Testing whether POST is accepted on GET-only endpoints.\n");

  const endpoints = ["equipment", "invoices", "techs"];

  for (const endpoint of endpoints) {
    await probePost(endpoint);
    console.log();
  }

  console.log("=== Probe Complete ===");
}

main().catch((err) => {
  console.error("Probe failed:", err);
  process.exit(1);
});
