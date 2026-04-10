import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { registerJobTools } from "./tools/jobs.js";
import { registerCustomerTools } from "./tools/customers.js";
import { registerInvoiceTools } from "./tools/invoices.js";
import { registerTechTools } from "./tools/techs.js";
import { registerEquipmentTools } from "./tools/equipment.js";
import { registerCreateTools } from "./tools/create.js";
import { registerReferenceTools } from "./tools/reference.js";
import { registerResources } from "./resources.js";

export function createServer(): McpServer {
  const server = new McpServer(
    {
      name: "service-fusion",
      version: "1.0.0",
    },
    {
      capabilities: {
        logging: {},
        resources: {},
      },
    },
  );

  registerJobTools(server);
  registerCustomerTools(server);
  registerInvoiceTools(server);
  registerTechTools(server);
  registerEquipmentTools(server);
  registerCreateTools(server);
  registerReferenceTools(server);
  registerResources(server);

  return server;
}
