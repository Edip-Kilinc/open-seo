import { z } from "zod";
import {
  AeoTaskService,
  type AeoTask,
} from "@/server/features/aeo-tasks/AeoTaskService";
import { buildProjectMeta } from "@/server/mcp/context";
import { mcpResponse } from "@/server/mcp/formatters";
import { optionalMetaOutputSchema } from "@/server/mcp/output-schemas";
import { withMcpProjectAuth } from "@/server/mcp/project-auth";
import { projectIdSchema } from "@/server/mcp/schemas";
import {
  AEO_DRAFT_MAX_COST_USD,
  AEO_TASK_STATUSES,
  AEO_TASK_TYPES,
  aeoMaxCostSchema,
} from "@/shared/aeo-tasks";

// Fork (AEO tasks). Tasks are always loaded by (id, projectId).
const tasksPath = (projectId: string) => `/p/${projectId}/ai-visibility/tasks`;
const readOnly = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
} as const;
const taskOutput = z.looseObject({
  task: z.record(z.string(), z.unknown()),
  ...optionalMetaOutputSchema,
});
const line = (t: AeoTask) =>
  `- [${t.priority}] ${t.type} (${t.status}) ${t.title} (id ${t.id})`;

const listInput = {
  projectId: projectIdSchema,
  status: z.enum(AEO_TASK_STATUSES).optional().describe("Default: all."),
  type: z.enum(AEO_TASK_TYPES).optional(),
  minPriority: z.number().int().min(0).max(100).optional(),
} as const;

export const listAeoTasksTool = {
  name: "list_aeo_tasks",
  config: {
    title: "List AEO tasks",
    description:
      "List the project's AEO tasks (what to do so AI assistants name and cite the brand more), sorted by priority 0-100. Each task has type, status, priority breakdown, evidence and drafts. Filter by status, type or minimum priority. Reads only; uses no credits.",
    inputSchema: listInput,
    outputSchema: z.looseObject({
      tasks: z.array(z.record(z.string(), z.unknown())),
      ...optionalMetaOutputSchema,
    }),
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof listInput>>, context) => {
      const tasks = await AeoTaskService.listTasks(args.projectId, args);
      return mcpResponse({
        text: tasks.length
          ? tasks.map(line).join("\n")
          : "No AEO tasks. They are created after AI visibility runs.",
        meta: buildProjectMeta(
          context,
          args.projectId,
          tasksPath(args.projectId),
        ),
        structuredContent: { tasks },
      });
    },
  ),
};

const getInput = { projectId: projectIdSchema, id: z.string().min(1) } as const;

export const getAeoTaskTool = {
  name: "get_aeo_task",
  config: {
    title: "Get AEO task",
    description:
      "Get one AEO task with its evidence (prompts, answers, cited sources, GSC queries and pages, facts), priority breakdown, steps, before/after mention rate and drafts. Reads only; uses no credits.",
    inputSchema: getInput,
    outputSchema: taskOutput,
    annotations: readOnly,
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof getInput>>, context) => {
      const task = await AeoTaskService.getTask(args.projectId, args.id);
      return mcpResponse({
        text: [
          line(task),
          task.rationale,
          ...task.steps.map((s, i) => `${i + 1}. ${s}`),
          ...task.evidence.map((e) => `* ${e.kind}: ${e.value ?? e.refId}`),
        ].join("\n"),
        meta: buildProjectMeta(
          context,
          args.projectId,
          tasksPath(args.projectId),
        ),
        structuredContent: { task },
      });
    },
  ),
};

const statusInput = {
  ...getInput,
  status: z.enum(AEO_TASK_STATUSES),
} as const;

export const updateAeoTaskStatusTool = {
  name: "update_aeo_task_status",
  config: {
    title: "Update AEO task status",
    description:
      "Set an AEO task to open, in_progress, done or dismissed. Done stores the current mention rate of the task's prompts; the rate 4 weeks later is added by the daily job. Done and dismissed topics are not opened again. Uses no credits.",
    inputSchema: statusInput,
    outputSchema: taskOutput,
    annotations: {
      readOnlyHint: false,
      openWorldHint: false,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof statusInput>>, context) => {
      const task = await AeoTaskService.setStatus(
        args.projectId,
        args.id,
        args.status,
      );
      return mcpResponse({
        text: `Task ${task.id} is now ${task.status}.`,
        meta: buildProjectMeta(
          context,
          args.projectId,
          tasksPath(args.projectId),
        ),
        structuredContent: { task },
      });
    },
  ),
};

const draftInput = {
  ...getInput,
  maxCostUsd: aeoMaxCostSchema(AEO_DRAFT_MAX_COST_USD),
} as const;

export const draftAeoTaskTool = {
  name: "draft_aeo_task",
  config: {
    title: "Draft AEO task content",
    description: `Write a Markdown draft for one AEO task (article, page section with FAQ, correction or portal pitch, by task type) from this project's prompts, cited source URLs and project context. Costs credits for one model call, estimated at up to $${AEO_DRAFT_MAX_COST_USD}: show the user this estimate first and pass it as maxCostUsd; the call is refused when the estimate is higher. The draft is saved on the task.`,
    inputSchema: draftInput,
    outputSchema: z.looseObject({
      draft: z.record(z.string(), z.unknown()),
      ...optionalMetaOutputSchema,
    }),
    annotations: {
      readOnlyHint: false,
      openWorldHint: true,
      destructiveHint: false,
    },
  },
  handler: withMcpProjectAuth(
    async (args: z.infer<z.ZodObject<typeof draftInput>>, context) => {
      const draft = await AeoTaskService.draftTask(
        args.projectId,
        args.id,
        args.maxCostUsd,
        context.billing,
      );
      return mcpResponse({
        text: draft.markdown,
        meta: buildProjectMeta(
          context,
          args.projectId,
          tasksPath(args.projectId),
        ),
        structuredContent: { draft },
      });
    },
  ),
};
