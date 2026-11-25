import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { hasOrgPermission } from "@/lib/org-permissions";
import { requireOrgPermission } from "@/server/auth/org-gate";
import { AlertService } from "@/server/features/alerts/AlertService";
import { BrandMemoryService } from "@/server/features/brand-memory/BrandMemoryService";
import {
  ALERT_CADENCES,
  ALERT_KINDS,
  WEBHOOK_EVENT_TYPES,
} from "@/shared/fork-alerts";
import {
  requireAuthenticatedContext,
  requireProjectContext,
} from "@/serverFunctions/middleware";

// Fork (alerts, brand memory). Webhooks belong to the organization and only
// admins and owners see or change them.
const WEBHOOK_ADMIN = { organization: ["update" as const] };

export const getOrgWebhooks = createServerFn({ method: "GET" })
  .middleware(requireAuthenticatedContext)
  .handler(async ({ context }) => {
    const canManage = hasOrgPermission(context.role, WEBHOOK_ADMIN);
    return {
      canManage,
      webhooks: canManage
        ? await AlertService.listWebhooks(context.organizationId)
        : [],
    };
  });

export const createOrgWebhook = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(
    z.object({
      url: z.string().trim().min(1).max(2048),
      eventTypes: z.array(z.enum(WEBHOOK_EVENT_TYPES)).min(1),
    }),
  )
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, WEBHOOK_ADMIN);
    return AlertService.createWebhook({
      organizationId: context.organizationId,
      url: data.url,
      eventTypes: [...new Set(data.eventTypes)],
    });
  });

export const setOrgWebhookEnabled = createServerFn({ method: "POST" })
  .middleware(requireAuthenticatedContext)
  .validator(z.object({ id: z.string().min(1), enabled: z.boolean() }))
  .handler(async ({ data, context }) => {
    requireOrgPermission(context, WEBHOOK_ADMIN);
    await AlertService.setWebhookEnabled(
      context.organizationId,
      data.id,
      data.enabled,
    );
    return { ok: true };
  });

const projectScopedSchema = z.object({ projectId: z.string().min(1) });

export const getProjectAlerts = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const [rules, events] = await Promise.all([
      AlertService.listRules(context.projectId),
      AlertService.listEvents(context.projectId, 20),
    ]);
    // The UI shows the list only; the payload stays for MCP.
    return {
      rules,
      events: events.map(({ data: _payload, ...event }) => event),
    };
  });

export const saveProjectAlertRule = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectScopedSchema.extend({
      kind: z.enum(ALERT_KINDS),
      threshold: z.number().positive().max(10_000),
      cadence: z.enum(ALERT_CADENCES),
      enabled: z.boolean(),
    }),
  )
  .handler(async ({ data, context }) =>
    AlertService.saveRule({
      projectId: context.projectId,
      kind: data.kind,
      threshold: data.threshold,
      cadence: data.cadence,
      enabled: data.enabled,
    }),
  );

export const getBrandMemoryNotes = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const notes = await BrandMemoryService.listNotes(context.projectId);
    return notes.filter((note) => note.status !== "rejected");
  });

export const decideBrandMemoryNote = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectScopedSchema.extend({
      id: z.string().min(1),
      status: z.enum(["accepted", "rejected"]),
    }),
  )
  .handler(async ({ data, context }) => {
    await BrandMemoryService.decideNote(
      context.projectId,
      data.id,
      data.status,
    );
    return { ok: true };
  });
