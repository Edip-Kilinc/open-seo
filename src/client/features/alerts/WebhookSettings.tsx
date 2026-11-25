import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { CardShell } from "@/client/components/CardShell";
import { QueryError } from "@/client/components/QueryState";
import { Button } from "@/client/components/ui/button";
import { Checkbox } from "@/client/components/ui/checkbox";
import { Input } from "@/client/components/ui/input";
import {
  createOrgWebhook,
  getOrgWebhooks,
  setOrgWebhookEnabled,
} from "@/serverFunctions/forkAlerts";
import { WEBHOOK_EVENT_TYPES } from "@/shared/fork-alerts";

// Fork (alerts): organization webhooks, admins and owners only.
type EventType = (typeof WEBHOOK_EVENT_TYPES)[number];

export function WebhookSettings() {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["orgWebhooks"],
    queryFn: () => getOrgWebhooks(),
  });
  const [url, setUrl] = useState("");
  const [types, setTypes] = useState<EventType[]>([...WEBHOOK_EVENT_TYPES]);
  const [secret, setSecret] = useState<string | null>(null);
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["orgWebhooks"] });

  const create = useMutation({
    mutationFn: () => createOrgWebhook({ data: { url, eventTypes: types } }),
    onSuccess: async (result) => {
      setSecret(result.secret);
      setUrl("");
      await refresh();
    },
    onError: () =>
      toast.error(
        "Couldn't add the webhook. Use a public https URL and pick at least one event.",
      ),
  });
  const toggle = useMutation({
    mutationFn: (input: { id: string; enabled: boolean }) =>
      setOrgWebhookEnabled({ data: input }),
    onSuccess: refresh,
  });

  if (query.isError)
    return (
      <QueryError
        error={query.error}
        fallback="Couldn't load the webhooks."
        onRetry={() => void query.refetch()}
        isRetrying={query.isFetching}
      />
    );
  if (!query.data?.canManage) return null;

  return (
    <section id="webhooks" className="scroll-mt-6">
      <CardShell title="Webhooks (alerts and weekly digest)">
        <div className="flex flex-1 flex-col gap-4 text-sm">
          <p className="text-muted-foreground">
            OpenSEO posts alert events and a weekly digest as JSON, signed with
            HMAC-SHA256 over <code>timestamp.body</code> in the
            X-OpenSEO-Signature header (timestamp in X-OpenSEO-Timestamp, event
            id in X-OpenSEO-Event-Id). Public https URLs only.
          </p>
          {secret ? (
            <div className="flex flex-col gap-1">
              <p className="font-medium">
                Copy the signing secret now; it is shown only once:
              </p>
              <code className="break-all rounded bg-muted p-2">{secret}</code>
            </div>
          ) : null}
          {query.data.webhooks.map((hook) => (
            <div
              key={hook.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
            >
              <div className="min-w-0">
                <p className="break-all font-medium">{hook.url}</p>
                <p className="text-muted-foreground">
                  {hook.eventTypes.join(", ")}
                </p>
              </div>
              <Button
                type="button"
                variant="outline"
                pending={toggle.isPending && toggle.variables.id === hook.id}
                onClick={() =>
                  toggle.mutate({ id: hook.id, enabled: !hook.enabled })
                }
              >
                {hook.enabled ? "Disable" : "Enable"}
              </Button>
            </div>
          ))}
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              create.mutate();
            }}
          >
            <Input
              aria-label="Webhook URL"
              placeholder="https://n8n.example.com/webhook/openseo"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
            />
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {WEBHOOK_EVENT_TYPES.map((type) => (
                <label key={type} className="flex items-center gap-2">
                  <Checkbox
                    checked={types.includes(type)}
                    onCheckedChange={(checked) =>
                      setTypes((current) =>
                        checked
                          ? [...current, type]
                          : current.filter((value) => value !== type),
                      )
                    }
                  />
                  {type}
                </label>
              ))}
            </div>
            <div>
              <Button type="submit" pending={create.isPending}>
                Add webhook
              </Button>
            </div>
          </form>
        </div>
      </CardShell>
    </section>
  );
}
