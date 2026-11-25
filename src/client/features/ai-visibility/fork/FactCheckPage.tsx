import { useState } from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { CardShell } from "@/client/components/CardShell";
import { Button } from "@/client/components/ui/button";
import { Input } from "@/client/components/ui/input";
import { Switch } from "@/client/components/ui/switch";
import {
  deleteProjectFact,
  getFactCheck,
  saveProjectFact,
  setFactCheckEnabled,
  setFactFindingStatus,
  suggestProjectFacts,
} from "@/serverFunctions/factCheck";
import {
  FACT_CATEGORIES,
  FACT_FINDING_STATUSES,
  factFindingStatusSchema,
  factInputSchema,
  type FactCategory,
  type FactFindingStatus,
} from "@/shared/fact-check";
import { AI_ENGINE_LABELS } from "@/shared/ai-visibility";
import { AiLoading, AiQueryError, aiDate } from "../shared";

// Fork (fact check).
export const factCheckQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["factCheck", projectId],
    queryFn: () => getFactCheck({ data: { projectId } }),
  });

type Draft = {
  id?: string;
  category: FactCategory;
  statement: string;
  sourceUrl: string;
};
const EMPTY: Draft = { category: "other", statement: "", sourceUrl: "" };
const selectClass =
  "h-9 rounded-md border border-input bg-transparent px-2 text-sm";

export function FactCheckPage({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery(factCheckQueryOptions(projectId));
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: ["factCheck", projectId] });
  // Bumped after an add, which remounts the empty "new fact" row.
  const [newRow, setNewRow] = useState(0);
  const [suggestions, setSuggestions] = useState<Draft[]>([]);

  const toggle = useMutation({
    mutationFn: (enabled: boolean) =>
      setFactCheckEnabled({ data: { projectId, enabled } }),
    onSuccess: refresh,
  });
  const save = useMutation({
    mutationFn: (fact: Draft) =>
      saveProjectFact({
        data: {
          projectId,
          id: fact.id,
          category: fact.category,
          statement: fact.statement,
          sourceUrl: fact.sourceUrl.trim() || null,
        },
      }),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteProjectFact({ data: { projectId, id } }),
    onSuccess: refresh,
  });
  const suggest = useMutation({
    mutationFn: () => suggestProjectFacts({ data: { projectId } }),
    onSuccess: ({ suggestions: list }) =>
      setSuggestions(
        list.map((s) => ({
          category: s.category,
          statement: s.statement,
          sourceUrl: s.sourceUrl ?? "",
        })),
      ),
  });
  const setStatus = useMutation({
    mutationFn: (input: { id: string; status: FactFindingStatus }) =>
      setFactFindingStatus({ data: { projectId, ...input } }),
    onSuccess: refresh,
  });

  if (query.isPending) return <AiLoading />;
  if (query.isError)
    return (
      <AiQueryError error={query.error} retry={() => void query.refetch()} />
    );
  const data = query.data;
  const error =
    toggle.error ??
    save.error ??
    remove.error ??
    suggest.error ??
    setStatus.error;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold">Fact check</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          After each tracking run, answers that mention your brand are checked
          against the facts below. Only contradictions are listed.
        </p>
      </div>
      <label className="flex items-center gap-3 text-sm">
        <Switch
          checked={data.enabled}
          disabled={!data.hasTracker || toggle.isPending}
          onCheckedChange={(enabled) => toggle.mutate(enabled)}
        />
        {data.hasTracker
          ? "Check answers after each run (about $0.001–0.002 per answer that mentions your brand)"
          : "Set up prompt tracking first."}
      </label>
      {error && <AiQueryError error={error} />}

      <CardShell
        title="Facts"
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={suggest.isPending}
            onClick={() => suggest.mutate()}
          >
            {suggest.isPending && <Loader2 className="size-4 animate-spin" />}
            Suggest facts
          </Button>
        }
      >
        <div className="space-y-3">
          {data.facts.length === 0 && (
            <p className="text-sm text-muted-foreground">
              No facts yet. Without facts nothing is checked.
            </p>
          )}
          {data.facts.map((fact) => (
            <FactRow
              key={fact.id}
              fact={{
                id: fact.id,
                category: fact.category,
                statement: fact.statement,
                sourceUrl: fact.sourceUrl ?? "",
              }}
              onSave={(next) => save.mutate(next)}
              onDelete={() => remove.mutate(fact.id)}
            />
          ))}
          {suggestions.map((fact, index) => (
            <FactRow
              key={`suggestion-${index}`}
              fact={fact}
              suggestion
              onSave={(next) =>
                save.mutate(next, {
                  onSuccess: () =>
                    setSuggestions((list) =>
                      list.filter((item) => item !== fact),
                    ),
                })
              }
              onDelete={() =>
                setSuggestions((list) => list.filter((item) => item !== fact))
              }
            />
          ))}
          <FactRow
            key={`new-${newRow}`}
            fact={EMPTY}
            onSave={(next) =>
              save.mutate(next, { onSuccess: () => setNewRow((n) => n + 1) })
            }
          />
        </div>
      </CardShell>

      <CardShell title="Findings">
        {data.findings.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No contradictions found yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-muted-foreground">
                <tr>
                  <th className="py-2 pr-3 font-medium">Quote</th>
                  <th className="py-2 pr-3 font-medium">Expected</th>
                  <th className="py-2 pr-3 font-medium">Engine</th>
                  <th className="py-2 pr-3 font-medium">Prompt</th>
                  <th className="py-2 pr-3 font-medium">Date</th>
                  <th className="py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {data.findings.map((finding) => (
                  <tr key={finding.id} className="border-t align-top">
                    <td className="py-2 pr-3">
                      <q>{finding.quote}</q>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {finding.explanation}
                      </p>
                    </td>
                    <td className="py-2 pr-3">{finding.expected}</td>
                    <td className="py-2 pr-3">
                      {AI_ENGINE_LABELS[finding.engine]}
                    </td>
                    <td className="py-2 pr-3">{finding.prompt}</td>
                    <td className="py-2 pr-3 whitespace-nowrap">
                      {aiDate(finding.collectedAt ?? finding.createdAt)}
                    </td>
                    <td className="py-2">
                      <select
                        aria-label="Status"
                        className={selectClass}
                        value={finding.status}
                        onChange={(event) =>
                          setStatus.mutate({
                            id: finding.id,
                            status: factFindingStatusSchema.parse(
                              event.target.value,
                            ),
                          })
                        }
                      >
                        {FACT_FINDING_STATUSES.map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CardShell>
    </div>
  );
}

function FactRow({
  fact,
  suggestion,
  onSave,
  onDelete,
}: {
  fact: Draft;
  suggestion?: boolean;
  onSave: (fact: Draft) => void;
  onDelete?: () => void;
}) {
  const [value, setValue] = useState(fact);
  const changed =
    value.category !== fact.category ||
    value.statement !== fact.statement ||
    value.sourceUrl !== fact.sourceUrl;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label="Category"
        className={selectClass}
        value={value.category}
        onChange={(event) =>
          setValue({
            ...value,
            category: factInputSchema.shape.category.parse(event.target.value),
          })
        }
      >
        {FACT_CATEGORIES.map((category) => (
          <option key={category} value={category}>
            {category}
          </option>
        ))}
      </select>
      <Input
        aria-label="Fact"
        className="min-w-64 flex-1"
        placeholder="One sentence, e.g. The first consultation is free."
        value={value.statement}
        onChange={(event) =>
          setValue({ ...value, statement: event.target.value })
        }
      />
      <Input
        aria-label="Source URL"
        className="w-64"
        placeholder="Source URL (optional)"
        value={value.sourceUrl}
        onChange={(event) =>
          setValue({ ...value, sourceUrl: event.target.value })
        }
      />
      <Button
        size="sm"
        disabled={!value.statement.trim() || (!suggestion && !changed)}
        onClick={() => onSave({ ...value, id: fact.id })}
      >
        {suggestion ? "Confirm" : fact.id ? "Save" : "Add"}
      </Button>
      {onDelete && (
        <Button size="sm" variant="ghost" onClick={onDelete}>
          {suggestion ? "Dismiss" : "Delete"}
        </Button>
      )}
    </div>
  );
}
