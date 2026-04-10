import "dotenv/config";
import { getAuth } from "../src/auth.js";
import { getClient } from "../src/client.js";

async function main() {
  console.log("--- Auth Test ---");
  const auth = getAuth();
  const token = await auth.getAccessToken();
  console.log("Token acquired:", token.slice(0, 8) + "...[redacted]");

  console.log("\n--- GET /me ---");
  const client = getClient();
  const response = await client.get("/me");
  console.log("Response:", JSON.stringify(response.data, null, 2));
  console.log("Rate limit:", JSON.stringify(response.rateLimit));
}

main().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});
