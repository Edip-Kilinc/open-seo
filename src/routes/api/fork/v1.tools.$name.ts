import { env } from "cloudflare:workers";
import { createFileRoute } from "@tanstack/react-router";

// Fork (portal gateway): one MCP tool per request for the portal's BFF, with
// the org-bound API key /mcp takes. The MCP stack loads on first use only.
export const Route = createFileRoute("/api/fork/v1/tools/$name")({
  server: {
    handlers: {
      POST: async ({ request, params }) => {
        const { handlePortalToolRequest } =
          await import("@/server/mcp/fork-portal-gateway");
        return handlePortalToolRequest(request, params.name, env);
      },
    },
  },
});
