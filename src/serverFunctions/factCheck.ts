import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { FactCheckService } from "@/server/features/ai-visibility/fork/factCheck";
import { requireProjectContext } from "@/serverFunctions/middleware";
import { FACT_FINDING_STATUSES, saveFactSchema } from "@/shared/fact-check";

// Fork (fact check).
const projectScopedSchema = z.object({ projectId: z.string().min(1) });
const idSchema = projectScopedSchema.extend({ id: z.string().min(1) });

export const getFactCheck = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => {
    const [settings, facts, findings] = await Promise.all([
      FactCheckService.getSwitch(context.projectId),
      FactCheckService.listFacts(context.projectId),
      FactCheckService.listFindings(context.projectId),
    ]);
    return { ...settings, facts, findings };
  });

export const setFactCheckEnabled = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema.extend({ enabled: z.boolean() }))
  .handler(({ data, context }) =>
    FactCheckService.setEnabled(context.projectId, data.enabled),
  );

export const saveProjectFact = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(saveFactSchema)
  .handler(({ data, context }) =>
    FactCheckService.saveFact({ ...data, projectId: context.projectId }),
  );

export const deleteProjectFact = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(idSchema)
  .handler(async ({ data, context }) => {
    await FactCheckService.deleteFact(context.projectId, data.id);
    return { ok: true as const };
  });

export const suggestProjectFacts = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(async ({ context }) => ({
    suggestions: await FactCheckService.suggestFacts(
      context.projectId,
      context,
    ),
  }));

export const setFactFindingStatus = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(idSchema.extend({ status: z.enum(FACT_FINDING_STATUSES) }))
  .handler(async ({ data, context }) => {
    await FactCheckService.setFindingStatus(
      context.projectId,
      data.id,
      data.status,
    );
    return { ok: true as const };
  });
