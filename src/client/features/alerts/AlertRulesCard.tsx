import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CardShell } from "@/client/components/CardShell";
import { QueryError } from "@/client/components/QueryState";
import { Button } from "@/client/components/ui/button";
import {
  getProjectAlerts,
  saveProjectAlertRule,
} from "@/serverFunctions/forkAlerts";
import {
  ALERT_KIND_INFO,
  ALERT_KINDS,
  type AlertKind,
} from "@/shared/fork-alerts";

// Fork (alerts): one row per rule kind, plus the latest events. Thresholds
// and cadence are set via MCP (save_alert_rule); here rules switch on and off.
export function AlertRulesCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["projectAlerts", projectId],
    queryFn: () => getProjectAlerts({ data: { projectId } }),
  });
  const save = useMutation({
    mutationFn: (input: { kind: AlertKind; enabled: boolean }) => {
      const rule = query.data?.rules.find((row) => row.kind === input.kind);
      return saveProjectAlertRule({
        data: {
          projectId,
          kind: input.kind,
          enabled: input.enabled,
          threshold:
            rule?.threshold ?? ALERT_KIND_INFO[input.kind].defaultThreshold,
          cadence: rule?.cadence ?? "daily",
        },
      });
    },
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["projectAlerts", projectId] }),
  });

  return (
    <section id="alerts" className="scroll-mt-6">
      <CardShell title="Alerts">
        {query.isError ? (
          <QueryError
            error={query.error}
            fallback="Couldn't load the alert rules."
            onRetry={() => void query.refetch()}
            isRetrying={query.isFetching}
          />
        ) : !query.data ? null : (
          <div className="flex flex-1 flex-col gap-4 text-sm">
            <p className="text-muted-foreground">
              Rules check data OpenSEO already has and send matches to the
              organization&rsquo;s webhooks (Settings → Organization).
            </p>
            {ALERT_KINDS.map((kind) => {
              const rule = query.data.rules.find((row) => row.kind === kind);
              const enabled = rule?.enabled ?? false;
              return (
                <div
                  key={kind}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{ALERT_KIND_INFO[kind].label}</p>
                    <p className="text-muted-foreground">
                      {ALERT_KIND_INFO[kind].threshold}:{" "}
                      {rule?.threshold ??
                        ALERT_KIND_INFO[kind].defaultThreshold}
                      {rule ? ` · ${rule.cadence}` : ""}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant={enabled ? "outline" : "default"}
                    pending={save.isPending && save.variables.kind === kind}
                    onClick={() => save.mutate({ kind, enabled: !enabled })}
                  >
                    {enabled ? "Turn off" : "Turn on"}
                  </Button>
                </div>
              );
            })}
            {query.data.events.length > 0 ? (
              <div className="flex flex-col gap-1">
                <p className="font-medium">Latest events</p>
                {query.data.events.map((event) => (
                  <p key={event.id} className="text-muted-foreground">
                    {event.createdAt.slice(0, 16).replace("T", " ")} ·{" "}
                    {event.type} ·{" "}
                    {event.deliveredAt
                      ? (event.lastError ?? "delivered")
                      : `pending (${event.attempts} attempts)`}
                  </p>
                ))}
              </div>
            ) : null}
          </div>
        )}
      </CardShell>
    </section>
  );
}
