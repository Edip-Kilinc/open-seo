import { useState } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { CardShell } from "@/client/components/CardShell";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/client/components/ui/alert-dialog";
import { Badge } from "@/client/components/ui/badge";
import { Button } from "@/client/components/ui/button";
import {
  AiLoading,
  AiQueryError,
  aiDate,
} from "@/client/features/ai-visibility/shared";
import {
  draftAeoTask,
  formulateAeoTasks,
  listAeoTasks,
  setAeoTaskStatus,
} from "@/serverFunctions/aeoTasks";
import {
  AEO_DRAFT_MAX_COST_USD,
  AEO_FORMULATE_MAX_COST_USD,
  AEO_TASK_STATUSES,
  AEO_TASK_TYPE_LABELS,
  type AeoTaskStatus,
} from "@/shared/aeo-tasks";

// Fork (AEO tasks).
export const aeoTasksQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["aeoTasks", projectId],
    queryFn: () => listAeoTasks({ data: { projectId } }),
  });

type Task = Awaited<ReturnType<typeof listAeoTasks>>[number];
type Confirm = { title: string; cost: number; run: () => void };

const STATUS_LABELS: Record<AeoTaskStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  done: "Done",
  dismissed: "Dismissed",
};
const rate = (value: number | null) =>
  value === null ? "–" : `${Math.round(value * 100)} %`;

function CostConfirm({
  confirm,
  onClose,
}: {
  confirm: Confirm;
  onClose: () => void;
}) {
  return (
    <AlertDialog open onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{confirm.title}</AlertDialogTitle>
          <AlertDialogDescription>
            One model call, estimated at up to ${confirm.cost.toFixed(2)} in
            credits.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button
            onClick={() => {
              confirm.run();
              onClose();
            }}
          >
            Continue
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function AeoTasksPage({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery(aeoTasksQueryOptions(projectId));
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["aeoTasks", projectId] });
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [showClosed, setShowClosed] = useState(false);

  const setStatus = useMutation({
    mutationFn: (input: { id: string; status: AeoTaskStatus }) =>
      setAeoTaskStatus({ data: { projectId, ...input } }),
    onSuccess: refresh,
  });
  const formulate = useMutation({
    mutationFn: () =>
      formulateAeoTasks({
        data: { projectId, maxCostUsd: AEO_FORMULATE_MAX_COST_USD },
      }),
    onSuccess: refresh,
  });
  const draft = useMutation({
    mutationFn: (id: string) =>
      draftAeoTask({
        data: { projectId, id, maxCostUsd: AEO_DRAFT_MAX_COST_USD },
      }),
    onSuccess: refresh,
  });

  if (query.isPending) return <AiLoading />;
  if (query.isError)
    return (
      <AiQueryError error={query.error} retry={() => void query.refetch()} />
    );
  const tasks = query.data.filter(
    (task) =>
      showClosed || task.status === "open" || task.status === "in_progress",
  );
  const error = setStatus.error ?? formulate.error ?? draft.error;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">AEO tasks</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            What to do so AI assistants name and cite you more. Found by rules
            after each tracking run and daily with Search Console.
          </p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setShowClosed((v) => !v)}
          >
            {showClosed ? "Hide done and dismissed" : "Show done and dismissed"}
          </Button>
          <Button
            size="sm"
            disabled={formulate.isPending}
            onClick={() =>
              setConfirm({
                title: "Write titles and steps for the top 10 tasks",
                cost: AEO_FORMULATE_MAX_COST_USD,
                run: () => formulate.mutate(),
              })
            }
          >
            {formulate.isPending && <Loader2 className="size-4 animate-spin" />}
            Write steps for top 10
          </Button>
        </div>
      </div>
      {error && <AiQueryError error={error} />}
      {formulate.data && (
        <p className="text-sm text-muted-foreground">
          {formulate.data.formulated} tasks updated. Tasks are reworded at most
          once a week.
        </p>
      )}
      {tasks.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No tasks yet. They appear after the next tracking run.
        </p>
      ) : (
        tasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            busy={setStatus.isPending}
            drafting={draft.isPending && draft.variables === task.id}
            onStatus={(status) => setStatus.mutate({ id: task.id, status })}
            onDraft={() =>
              setConfirm({
                title: `Create a draft for "${task.title}"`,
                cost: AEO_DRAFT_MAX_COST_USD,
                run: () => draft.mutate(task.id),
              })
            }
          />
        ))
      )}
      {confirm && (
        <CostConfirm confirm={confirm} onClose={() => setConfirm(null)} />
      )}
    </div>
  );
}

function TaskCard({
  task,
  busy,
  drafting,
  onStatus,
  onDraft,
}: {
  task: Task;
  busy: boolean;
  drafting: boolean;
  onStatus: (status: AeoTaskStatus) => void;
  onDraft: () => void;
}) {
  const [showDraft, setShowDraft] = useState(false);
  const parts = task.breakdown?.parts;
  const latestDraft = task.drafts[0];
  return (
    <CardShell
      title={`${task.priority} · ${task.title}`}
      action={
        <Badge variant="outline">{AEO_TASK_TYPE_LABELS[task.type]}</Badge>
      }
    >
      <div className="space-y-3 text-sm">
        <p>{task.rationale}</p>
        {parts && task.breakdown && (
          <p className="text-xs text-muted-foreground">
            Priority {task.priority} = prompts {parts.prompts} + personas{" "}
            {parts.personas} + Search Console {parts.gsc} + engines{" "}
            {parts.engines} (feasibility ×{task.breakdown.feasibility})
          </p>
        )}
        {task.steps.length > 0 && (
          <ol className="list-decimal space-y-1 pl-5">
            {task.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        )}
        <details>
          <summary className="cursor-pointer text-muted-foreground">
            Evidence ({task.evidence.length})
          </summary>
          <ul className="mt-2 space-y-1">
            {task.evidence.map((e) => (
              <li key={e.id} className="break-words">
                <span className="text-muted-foreground">{e.kind}: </span>
                {e.kind === "source" && e.refId?.startsWith("http") ? (
                  <a
                    className="underline"
                    href={e.refId}
                    target="_blank"
                    rel="noreferrer noopener"
                  >
                    {e.value ?? e.refId}
                  </a>
                ) : (
                  (e.value ?? e.refId)
                )}
              </li>
            ))}
          </ul>
        </details>
        {task.status === "done" && (
          <p className="text-muted-foreground">
            Mention rate before: {rate(task.mentionRateBefore)}
            {task.mentionRateAfter !== null
              ? `, after 4 weeks: ${rate(task.mentionRateAfter)}`
              : `, after: measured from ${aiDate(task.measuredFrom)}`}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {AEO_TASK_STATUSES.map((status) => (
            <Button
              key={status}
              size="sm"
              variant={task.status === status ? "default" : "outline"}
              disabled={busy || task.status === status}
              onClick={() => onStatus(status)}
            >
              {STATUS_LABELS[status]}
            </Button>
          ))}
          <Button
            size="sm"
            variant="secondary"
            disabled={drafting}
            onClick={onDraft}
          >
            {drafting && <Loader2 className="size-4 animate-spin" />}
            Create draft
          </Button>
          {latestDraft && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setShowDraft((v) => !v)}
            >
              {showDraft ? "Hide draft" : `View draft (${task.drafts.length})`}
            </Button>
          )}
        </div>
        {showDraft && latestDraft && (
          <div className="rounded-md border p-3">
            <p className="mb-2 text-xs text-muted-foreground">
              {aiDate(latestDraft.createdAt)} · {latestDraft.model} · $
              {latestDraft.costUsd.toFixed(3)}
            </p>
            <pre className="whitespace-pre-wrap font-sans">
              {latestDraft.markdown}
            </pre>
          </div>
        )}
      </div>
    </CardShell>
  );
}
