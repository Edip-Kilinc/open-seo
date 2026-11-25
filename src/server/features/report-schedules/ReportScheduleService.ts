import { env } from "cloudflare:workers";
import { z } from "zod";
import { ReportTemplateService } from "@/server/features/reports/services/ReportTemplateService";
import { AppError } from "@/server/lib/errors";
import { deliverReportDue } from "./deliverReportDue";
import { computeNextRunAt } from "./nextRunAt";
import {
  ReportScheduleRepository,
  type ReportSchedule,
} from "./ReportScheduleRepository";

// Fork (report schedules). Authorization happens in the caller
// (requireProjectContext / withMcpProjectAuth); every query here is scoped to
// the projectId or organizationId it was handed.

// Raw shape, so the MCP tool can spread it next to projectId.
export const reportScheduleFields = {
  scheduleId: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Omit to create. Pass an id from list_report_schedules to change it.",
    ),
  templateId: z
    .string()
    .min(1)
    .nullable()
    .optional()
    .describe(
      "Report template the agent should follow, from list_report_templates.",
    ),
  cadence: z.enum(["weekly", "monthly"]),
  weekday: z
    .number()
    .int()
    .min(0)
    .max(6)
    .optional()
    .describe("Weekly only: 0 = Sunday … 6 = Saturday."),
  dayOfMonth: z
    .number()
    .int()
    .min(1)
    .max(31)
    .optional()
    .describe(
      "Monthly only: 1-31. Days past a month's end run on its last day.",
    ),
  hourUtc: z.number().int().min(0).max(23).describe("Hour of the run, UTC."),
  delivery: z
    .enum(["webhook", "none"])
    .default("webhook")
    .describe(
      "webhook (default): also notify the organization's webhook when due. none: polling only.",
    ),
  enabled: z
    .boolean()
    .default(true)
    .describe("false pauses the schedule. Default true."),
} as const;

export const reportScheduleInputSchema = z
  .object(reportScheduleFields)
  .refine((s) => (s.cadence === "weekly" ? s.weekday !== undefined : true), {
    message: "Weekly schedules need weekday (0 = Sunday … 6 = Saturday).",
  })
  .refine(
    (s) => (s.cadence === "monthly" ? s.dayOfMonth !== undefined : true),
    {
      message: "Monthly schedules need dayOfMonth (1-31).",
    },
  );
type ReportScheduleInput = z.infer<typeof reportScheduleInputSchema>;

const notFound = (scheduleId: string) =>
  new AppError(
    "NOT_FOUND",
    `No report schedule ${scheduleId} in this project. Call list_report_schedules to see what exists.`,
  );

async function getSchedule(
  projectId: string,
  scheduleId: string,
): Promise<ReportSchedule> {
  const schedule = await ReportScheduleRepository.getSchedule(
    projectId,
    scheduleId,
  );
  if (!schedule) throw notFound(scheduleId);
  return schedule;
}

async function saveSchedule(
  projectId: string,
  input: ReportScheduleInput,
): Promise<ReportSchedule> {
  if (input.scheduleId) await getSchedule(projectId, input.scheduleId);
  if (input.templateId) {
    await ReportTemplateService.getReportTemplate(projectId, input.templateId);
  }
  const timing = {
    cadence: input.cadence,
    weekday: input.cadence === "weekly" ? (input.weekday ?? null) : null,
    dayOfMonth: input.cadence === "monthly" ? (input.dayOfMonth ?? null) : null,
    hourUtc: input.hourUtc,
  };
  const id = input.scheduleId ?? crypto.randomUUID();
  await ReportScheduleRepository.upsertSchedule({
    id,
    projectId,
    templateId: input.templateId ?? null,
    ...timing,
    nextRunAt: computeNextRunAt(timing, new Date()),
    delivery: input.delivery,
    enabled: input.enabled,
  });
  return getSchedule(projectId, id);
}

/** Cron: emit `report.due` for every schedule whose time has come. */
async function runDueSchedules(): Promise<{ due: number }> {
  const now = new Date();
  const due = await ReportScheduleRepository.listDueSchedules(
    now.toISOString(),
    100,
  );
  for (const { schedule, organizationId } of due) {
    await deliverReportDue({
      type: "report.due",
      scheduleId: schedule.id,
      projectId: schedule.projectId,
      organizationId,
      templateId: schedule.templateId,
      cadence: schedule.cadence,
      delivery: schedule.delivery,
      dueAt: schedule.nextRunAt,
    });
    // From now, not from the old slot: a server that was down for weeks
    // emits one event, not one per missed slot.
    await ReportScheduleRepository.setNextRunAt(
      schedule.id,
      computeNextRunAt(schedule, now),
    );
  }
  return { due: due.length };
}

// ------------------------------------------------------------------ branding

const REPORT_LOGO_MAX_BYTES = 200_000;
const logoKey = (organizationId: string) =>
  `report-branding/${organizationId}/logo`;

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function logoType(bytes: Uint8Array): "image/png" | "image/svg+xml" | null {
  if (PNG_SIGNATURE.every((byte, i) => bytes[i] === byte)) return "image/png";
  const head = new TextDecoder()
    .decode(bytes.slice(0, 1024))
    .trimStart()
    .toLowerCase();
  if (head.startsWith("<svg") || head.startsWith("<?xml")) {
    return new TextDecoder().decode(bytes).toLowerCase().includes("<svg")
      ? "image/svg+xml"
      : null;
  }
  return null;
}

// WCAG relative luminance; the color is an accent line on a white report, so
// it must reach the 3:1 non-text contrast minimum against white.
function contrastWithWhite(hex: string): number {
  const channel = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const l = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return 1.05 / (l + 0.05);
}

async function getBranding(organizationId: string) {
  const row = await ReportScheduleRepository.getBranding(organizationId);
  return {
    hasLogo: Boolean(row?.logoType),
    brandColor: row?.brandColor ?? null,
    updatedAt: row?.updatedAt ?? null,
  };
}

/**
 * `logoBase64`: undefined keeps the logo, null removes it. `brandColor`: same,
 * as #rrggbb.
 */
async function saveBranding(
  organizationId: string,
  input: { logoBase64?: string | null; brandColor?: string | null },
) {
  const current = await ReportScheduleRepository.getBranding(organizationId);
  let type = current?.logoType ?? null;
  if (input.logoBase64 === null) {
    await env.R2.delete(logoKey(organizationId));
    type = null;
  } else if (input.logoBase64 !== undefined) {
    const bytes = Uint8Array.from(Buffer.from(input.logoBase64, "base64"));
    if (bytes.length === 0 || bytes.length > REPORT_LOGO_MAX_BYTES) {
      throw new AppError(
        "VALIDATION_ERROR",
        "The logo must be a PNG or SVG file of at most 200 KB.",
      );
    }
    type = logoType(bytes);
    if (!type) {
      throw new AppError("VALIDATION_ERROR", "The logo must be a PNG or SVG.");
    }
    await env.R2.put(logoKey(organizationId), bytes, {
      httpMetadata: { contentType: type },
    });
  }
  let brandColor = current?.brandColor ?? null;
  if (input.brandColor !== undefined) {
    if (input.brandColor !== null) {
      if (!/^#[0-9a-f]{6}$/i.test(input.brandColor)) {
        throw new AppError(
          "VALIDATION_ERROR",
          "Brand color must be a hex color like #1d4ed8.",
        );
      }
      if (contrastWithWhite(input.brandColor) < 3) {
        throw new AppError(
          "VALIDATION_ERROR",
          "This color is too light to read on a white report. Pick a darker one (contrast at least 3:1).",
        );
      }
    }
    brandColor = input.brandColor?.toLowerCase() ?? null;
  }
  await ReportScheduleRepository.upsertBranding({
    organizationId,
    logoType: type,
    brandColor,
    updatedAt: new Date().toISOString(),
  });
  return getBranding(organizationId);
}

async function getLogo(
  organizationId: string,
): Promise<{ body: ReadableStream; type: string } | null> {
  const row = await ReportScheduleRepository.getBranding(organizationId);
  if (!row?.logoType) return null;
  const object = await env.R2.get(logoKey(organizationId));
  return object ? { body: object.body, type: row.logoType } : null;
}

export const ReportScheduleService = {
  listSchedules: ReportScheduleRepository.listSchedules,
  getSchedule,
  saveSchedule,
  runDueSchedules,
  listDueRuns: ReportScheduleRepository.listOpenRuns,
  linkReport: ReportScheduleRepository.linkReport,
  getBranding,
  saveBranding,
  getLogo,
} as const;
