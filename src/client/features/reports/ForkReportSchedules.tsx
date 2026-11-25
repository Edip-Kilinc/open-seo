import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Label } from "@/client/components/ui/label";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  getReportBranding,
  listReportSchedules,
  saveReportBranding,
  saveReportSchedule,
} from "@/serverFunctions/reportSchedules";
import type { ReportTemplate } from "@/types/schemas/report-templates";

// Fork (report schedules): the "Schedule" and "Branding" sections on the
// report templates page, and the branding bar above the report frame.

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SELECT_CLASS =
  "h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground";

const brandingQueryKey = ["report-branding"] as const;

type Schedule = Awaited<
  ReturnType<typeof listReportSchedules>
>["schedules"][number];

function scheduleLabel(s: Schedule) {
  const hour = `${String(s.hourUtc).padStart(2, "0")}:00 UTC`;
  return s.cadence === "weekly"
    ? `Weekly, ${WEEKDAYS[s.weekday ?? 1]} ${hour}`
    : `Monthly, day ${s.dayOfMonth} ${hour}`;
}

export function ReportSchedulesSection({
  projectId,
  templates,
}: {
  projectId: string;
  templates: ReportTemplate[];
}) {
  const queryClient = useQueryClient();
  const queryKey = ["report-schedules", projectId];
  const schedulesQuery = useQuery({
    queryKey,
    queryFn: () => listReportSchedules({ data: { projectId } }),
  });
  const [cadence, setCadence] = useState<"weekly" | "monthly">("monthly");
  const [day, setDay] = useState(1);
  const [hourUtc, setHourUtc] = useState(6);
  const [templateId, setTemplateId] = useState("");

  const save = useMutation({
    mutationFn: (
      data: Omit<Parameters<typeof saveReportSchedule>[0]["data"], "projectId">,
    ) => saveReportSchedule({ data: { projectId, ...data } }),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey }),
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });

  const toggle = (s: Schedule) =>
    save.mutate({
      scheduleId: s.id,
      templateId: s.templateId,
      cadence: s.cadence,
      weekday: s.weekday ?? undefined,
      dayOfMonth: s.dayOfMonth ?? undefined,
      hourUtc: s.hourUtc,
      delivery: s.delivery,
      enabled: !s.enabled,
    });

  const templateName = (id: string | null) =>
    templates.find((t) => t.id === id)?.name ?? "No template";

  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div>
        <h2 className="text-base font-semibold">Schedule</h2>
        <p className="text-sm text-muted-foreground">
          When a schedule comes due, OpenSEO emits a report.due event. Your
          agent picks it up (MCP: list_due_reports) and saves the report with
          its scheduleId.
        </p>
      </div>
      {(schedulesQuery.data?.schedules ?? []).map((s) => (
        <div
          key={s.id}
          className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-sm"
        >
          <span className="font-medium">{scheduleLabel(s)}</span>
          <span className="text-muted-foreground">
            {templateName(s.templateId)} · next{" "}
            {s.nextRunAt.slice(0, 16).replace("T", " ")} UTC
            {s.enabled ? "" : " · paused"}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={save.isPending}
            onClick={() => toggle(s)}
          >
            {s.enabled ? "Pause" : "Resume"}
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap items-end gap-2 border-t border-border pt-3">
        <select
          aria-label="Cadence"
          className={SELECT_CLASS}
          value={cadence}
          onChange={(e) => {
            const next = e.target.value === "weekly" ? "weekly" : "monthly";
            setCadence(next);
            setDay(1);
          }}
        >
          <option value="monthly">Monthly</option>
          <option value="weekly">Weekly</option>
        </select>
        <select
          aria-label={cadence === "weekly" ? "Weekday" : "Day of month"}
          className={SELECT_CLASS}
          value={day}
          onChange={(e) => setDay(Number(e.target.value))}
        >
          {cadence === "weekly"
            ? WEEKDAYS.map((name, i) => (
                <option key={name} value={i}>
                  {name}
                </option>
              ))
            : Array.from({ length: 31 }, (_, i) => (
                <option key={i} value={i + 1}>
                  {i === 30 ? "31 (last day)" : `Day ${i + 1}`}
                </option>
              ))}
        </select>
        <select
          aria-label="Hour (UTC)"
          className={SELECT_CLASS}
          value={hourUtc}
          onChange={(e) => setHourUtc(Number(e.target.value))}
        >
          {Array.from({ length: 24 }, (_, h) => (
            <option key={h} value={h}>
              {String(h).padStart(2, "0")}:00 UTC
            </option>
          ))}
        </select>
        <select
          aria-label="Template"
          className={SELECT_CLASS}
          value={templateId}
          onChange={(e) => setTemplateId(e.target.value)}
        >
          <option value="">No template</option>
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <Button
          disabled={save.isPending}
          onClick={() =>
            save.mutate({
              templateId: templateId || null,
              cadence,
              weekday: cadence === "weekly" ? day : undefined,
              dayOfMonth: cadence === "monthly" ? day : undefined,
              hourUtc,
              delivery: "webhook",
              enabled: true,
            })
          }
        >
          Add schedule
        </Button>
      </div>
    </section>
  );
}

const logoSrc = (updatedAt: string | null) =>
  `/api/fork/report-logo?v=${encodeURIComponent(updatedAt ?? "")}`;

export function ReportBrandingSection() {
  const queryClient = useQueryClient();
  const brandingQuery = useQuery({
    queryKey: brandingQueryKey,
    queryFn: () => getReportBranding(),
  });
  const [color, setColor] = useState<string | null>(null);
  const save = useMutation({
    mutationFn: (data: { logoBase64?: string | null; brandColor?: string }) =>
      saveReportBranding({ data }),
    onSuccess: () => {
      toast.success("Branding saved");
      void queryClient.invalidateQueries({ queryKey: brandingQueryKey });
    },
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });
  const branding = brandingQuery.data;
  if (!branding) return null;

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    save.mutate({ logoBase64: btoa(binary) });
  };

  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-4">
      <div>
        <h2 className="text-base font-semibold">Branding</h2>
        <p className="text-sm text-muted-foreground">
          Logo (PNG or SVG, at most 200 KB) and brand color shown above every
          report and on share pages of this organization.
        </p>
      </div>
      <div className="flex flex-wrap items-end gap-4">
        {branding.hasLogo ? (
          <img
            src={logoSrc(branding.updatedAt)}
            alt="Report logo"
            className="h-10 w-auto"
          />
        ) : null}
        {branding.canManage ? (
          <>
            <div className="space-y-1">
              <Label htmlFor="report-logo">Logo</Label>
              <Input
                id="report-logo"
                type="file"
                accept="image/png,image/svg+xml"
                disabled={save.isPending}
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="report-color">Brand color</Label>
              <input
                id="report-color"
                type="color"
                className="h-10 w-16 rounded-lg border border-input bg-background"
                value={color ?? branding.brandColor ?? "#1d4ed8"}
                onChange={(e) => setColor(e.target.value)}
              />
            </div>
            <Button
              variant="outline"
              disabled={save.isPending || color === null}
              onClick={() => color && save.mutate({ brandColor: color })}
            >
              Save color
            </Button>
            {branding.hasLogo ? (
              <Button
                variant="ghost"
                disabled={save.isPending}
                onClick={() => save.mutate({ logoBase64: null })}
              >
                Remove logo
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
    </section>
  );
}

/** Logo and brand color above the report frame; nothing when unset. */
export function ReportBrandingBar() {
  const { data } = useQuery({
    queryKey: brandingQueryKey,
    queryFn: () => getReportBranding(),
  });
  if (!data || (!data.hasLogo && !data.brandColor)) return null;
  return (
    <div
      className="flex h-10 shrink-0 items-center px-2"
      style={
        data.brandColor
          ? { borderBottom: `3px solid ${data.brandColor}` }
          : undefined
      }
    >
      {data.hasLogo ? (
        <img src={logoSrc(data.updatedAt)} alt="" className="h-7 w-auto" />
      ) : null}
    </div>
  );
}
