import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { AeoTaskService } from "@/server/features/aeo-tasks/AeoTaskService";
import { requireProjectContext } from "@/serverFunctions/middleware";
import {
  AEO_DRAFT_MAX_COST_USD,
  AEO_FORMULATE_MAX_COST_USD,
  AEO_TASK_STATUSES,
  aeoMaxCostSchema,
} from "@/shared/aeo-tasks";

// Fork (AEO tasks).
const projectScopedSchema = z.object({ projectId: z.string().min(1) });
const idSchema = projectScopedSchema.extend({ id: z.string().min(1) });

export const listAeoTasks = createServerFn({ method: "GET" })
  .middleware(requireProjectContext)
  .validator(projectScopedSchema)
  .handler(({ context }) => AeoTaskService.listTasks(context.projectId, {}));

export const setAeoTaskStatus = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(idSchema.extend({ status: z.enum(AEO_TASK_STATUSES) }))
  .handler(({ data, context }) =>
    AeoTaskService.setStatus(context.projectId, data.id, data.status),
  );

export const formulateAeoTasks = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    projectScopedSchema.extend({
      maxCostUsd: aeoMaxCostSchema(AEO_FORMULATE_MAX_COST_USD),
    }),
  )
  .handler(({ data, context }) =>
    AeoTaskService.formulateTopTasks(
      context.projectId,
      data.maxCostUsd,
      context,
    ),
  );

export const draftAeoTask = createServerFn({ method: "POST" })
  .middleware(requireProjectContext)
  .validator(
    idSchema.extend({ maxCostUsd: aeoMaxCostSchema(AEO_DRAFT_MAX_COST_USD) }),
  )
  .handler(({ data, context }) =>
    AeoTaskService.draftTask(
      context.projectId,
      data.id,
      data.maxCostUsd,
      context,
    ),
  );
