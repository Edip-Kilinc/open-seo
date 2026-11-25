import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { InlineConfirm } from "@/client/components/InlineConfirm";
import { SectionHeader } from "@/client/components/PageHeader";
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
import { Input } from "@/client/components/ui/input";
import { Textarea } from "@/client/components/ui/textarea";
import {
  aiVisibilityKey,
  useAiVisibilityTracker,
} from "@/client/features/ai-visibility/shared";
import { TrackerPatchReview } from "@/client/features/ai-visibility/TrackerPatchReview";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import type { AiTrackerState } from "@/shared/ai-visibility";
import {
  deletePersona,
  savePersona,
  setPromptMeta,
  suggestPersonaPrompts,
  suggestPersonas,
} from "@/serverFunctions/personas";
import {
  PERSONA_GENERATION_MAX_COST_USD,
  PERSONA_LIMIT,
  type PromptIntent,
  type PromptStage,
} from "@/types/schemas/personas";
import {
  INTENT_LABELS,
  STAGE_LABELS,
  personaCoverageQueryOptions,
  promptMetaQueryOptions,
  useRefreshPromptMeta,
} from "./personaQueries";

// Fork (personas): the "Personas" section of the project context page.
type Persona = { id?: string; name: string; description: string };
type SuggestedPrompt = {
  text: string;
  intent: PromptIntent;
  stage: PromptStage;
};
const onError = (error: unknown) => toast.error(getStandardErrorMessage(error));
const maxCostUsd = PERSONA_GENERATION_MAX_COST_USD;

/** Shows the upper-bound cost of one generator call before it runs. */
function CostConfirm({
  title,
  onConfirm,
  onClose,
}: {
  title: string;
  onConfirm: () => void;
  onClose: () => void;
}) {
  return (
    <AlertDialog open onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            One model call, estimated at up to ${maxCostUsd.toFixed(2)} in
            credits. Nothing is saved until you add a suggestion.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            Generate
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export function PersonasSection({ projectId }: { projectId: string }) {
  const meta = useQuery(promptMetaQueryOptions(projectId));
  const coverage = useQuery(personaCoverageQueryOptions(projectId));
  const refresh = useRefreshPromptMeta(projectId);
  const [suggested, setSuggested] = useState<Persona[]>([]);
  const [confirming, setConfirming] = useState(false);
  const suggest = useMutation({
    mutationFn: () => suggestPersonas({ data: { projectId, maxCostUsd } }),
    onSuccess: (result) => setSuggested(result.personas),
    onError,
  });
  const save = useMutation({
    mutationFn: (persona: Persona) =>
      savePersona({ data: { projectId, ...persona } }),
    onSuccess: refresh,
    onError,
  });
  const personas = meta.data?.personas ?? [];
  const gaps = coverage.data;
  return (
    <section className="space-y-3">
      <SectionHeader
        title="Personas"
        hint="Who your AI prompts are for. Up to 8 per project."
        action={
          <Button
            size="sm"
            variant="outline"
            disabled={suggest.isPending || personas.length >= PERSONA_LIMIT}
            onClick={() => setConfirming(true)}
          >
            <Sparkles />
            {suggest.isPending ? "Suggesting…" : "Suggest personas"}
          </Button>
        }
      />
      {confirming && (
        <CostConfirm
          title="Suggest personas?"
          onConfirm={() => suggest.mutate()}
          onClose={() => setConfirming(false)}
        />
      )}
      {gaps && gaps.promptCount > 0 && (
        <p className="text-xs text-muted-foreground">
          Coverage:{" "}
          {gaps.stagesWithoutPrompts.length
            ? `no prompts for ${gaps.stagesWithoutPrompts.map((s) => STAGE_LABELS[s]).join(", ")}`
            : "every stage has prompts"}
          {gaps.personasWithoutPrompts.length > 0 &&
            ` · no prompts for ${gaps.personasWithoutPrompts.map((p) => p.name).join(", ")}`}
          {gaps.brandedShareTooHigh &&
            ` · ${Math.round(gaps.brandedShare * 100)} % branded prompts (over 30 %)`}
        </p>
      )}
      <ul className="space-y-2">
        {personas.map((persona) => (
          <PersonaRow
            key={persona.id}
            projectId={projectId}
            persona={persona}
          />
        ))}
      </ul>
      {suggested.length > 0 && (
        <ul className="space-y-2 rounded-md border border-dashed p-3">
          {suggested.map((persona) => (
            <li key={persona.name} className="flex items-start gap-3 text-sm">
              <div className="flex-1">
                <p className="font-medium">{persona.name}</p>
                <p className="text-muted-foreground">{persona.description}</p>
              </div>
              <Button
                size="sm"
                variant="outline"
                disabled={save.isPending}
                onClick={() =>
                  save.mutate(persona, {
                    onSuccess: () =>
                      setSuggested((list) => list.filter((p) => p !== persona)),
                  })
                }
              >
                Add
              </Button>
            </li>
          ))}
        </ul>
      )}
      {personas.length < PERSONA_LIMIT && (
        <PersonaForm
          pending={save.isPending}
          onSave={(persona, reset) =>
            save.mutate(persona, { onSuccess: reset })
          }
        />
      )}
    </section>
  );
}

function PersonaForm({
  initial = { name: "", description: "" },
  pending,
  onSave,
  onCancel,
}: {
  initial?: Persona;
  pending: boolean;
  onSave: (persona: Persona, reset: () => void) => void;
  onCancel?: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  return (
    <form
      className="space-y-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (draft.name.trim())
          onSave(draft, () => setDraft({ name: "", description: "" }));
      }}
    >
      <Input
        aria-label="Persona name"
        placeholder="e.g. Agency owner"
        value={draft.name}
        onChange={(event) => setDraft({ ...draft, name: event.target.value })}
      />
      <Textarea
        aria-label="Persona description"
        placeholder="Who they are, their role, problems and objections."
        value={draft.description}
        onChange={(event) =>
          setDraft({ ...draft, description: event.target.value })
        }
      />
      <div className="flex gap-2">
        <Button
          size="sm"
          type="submit"
          disabled={pending || !draft.name.trim()}
        >
          {initial.id ? "Save persona" : "Add persona"}
        </Button>
        {onCancel && (
          <Button size="sm" variant="ghost" type="button" onClick={onCancel}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

function PersonaRow({
  projectId,
  persona,
}: {
  projectId: string;
  persona: { id: string; name: string; description: string };
}) {
  const queryClient = useQueryClient();
  const refresh = useRefreshPromptMeta(projectId);
  const [editing, setEditing] = useState(false);
  const [prompts, setPrompts] = useState<SuggestedPrompt[]>([]);
  const [confirming, setConfirming] = useState(false);
  const [tracking, setTracking] = useState<SuggestedPrompt | null>(null);
  const tracker = useAiVisibilityTracker(projectId);
  const save = useMutation({
    mutationFn: (next: Persona) =>
      savePersona({ data: { projectId, ...next, id: persona.id } }),
    onSuccess: async () => {
      setEditing(false);
      await refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => deletePersona({ data: { projectId, id: persona.id } }),
    onSuccess: refresh,
    onError,
  });
  const suggest = useMutation({
    mutationFn: () =>
      suggestPersonaPrompts({
        data: { projectId, personaId: persona.id, maxCostUsd },
      }),
    onSuccess: (result) => setPrompts(result.prompts),
    onError,
  });
  // After the tracking cost review saved the prompt, tag it with this persona.
  const tag = useMutation({
    mutationFn: async ({
      prompt,
      state,
    }: {
      prompt: SuggestedPrompt;
      state: AiTrackerState;
    }) => {
      const saved = state.prompts.find(
        (p) => !p.archived && p.text === prompt.text.trim(),
      );
      if (saved)
        await setPromptMeta({
          data: {
            projectId,
            promptIds: [saved.id],
            personaId: persona.id,
            intent: prompt.intent,
            stage: prompt.stage,
            source: "persona_generator",
          },
        });
    },
    onSuccess: async (_, { prompt }) => {
      setPrompts((list) => list.filter((p) => p !== prompt));
      await Promise.all([
        refresh(),
        queryClient.invalidateQueries({ queryKey: aiVisibilityKey(projectId) }),
      ]);
    },
    onError,
  });
  if (editing)
    return (
      <li>
        <PersonaForm
          initial={persona}
          pending={save.isPending}
          onSave={(next) => save.mutate(next)}
          onCancel={() => setEditing(false)}
        />
      </li>
    );
  return (
    <li className="space-y-2 rounded-md border p-3 text-sm">
      <div className="flex items-start gap-3">
        <div className="flex-1">
          <p className="font-medium">{persona.name}</p>
          {persona.description && (
            <p className="whitespace-pre-line text-muted-foreground">
              {persona.description}
            </p>
          )}
        </div>
        <Button
          size="sm"
          variant="ghost"
          disabled={suggest.isPending}
          onClick={() => setConfirming(true)}
        >
          {suggest.isPending ? "Suggesting…" : "Suggest prompts"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
          Edit
        </Button>
        <InlineConfirm
          label={`Remove ${persona.name}`}
          pending={remove.isPending}
          onConfirm={() => remove.mutate()}
        />
      </div>
      {prompts.length > 0 && (
        <ul className="space-y-1.5 border-t pt-2">
          {prompts.map((prompt) => (
            <li key={prompt.text} className="flex items-center gap-2">
              <span className="flex-1">{prompt.text}</span>
              <Badge variant="outline">{INTENT_LABELS[prompt.intent]}</Badge>
              <Badge variant="outline">{STAGE_LABELS[prompt.stage]}</Badge>
              <Button
                size="sm"
                variant="outline"
                disabled={tag.isPending || !tracker.data}
                onClick={() => setTracking(prompt)}
              >
                Track
              </Button>
            </li>
          ))}
        </ul>
      )}
      {confirming && (
        <CostConfirm
          title={`Suggest prompts for ${persona.name}?`}
          onConfirm={() => suggest.mutate()}
          onClose={() => setConfirming(false)}
        />
      )}
      {tracking && tracker.data && (
        // The prompt list's save path: shows what tracking the prompt costs.
        <TrackerPatchReview
          projectId={projectId}
          state={tracker.data}
          patch={{
            prompts: [
              { text: tracking.text, topic: persona.name.slice(0, 100) },
            ],
          }}
          onClose={() => setTracking(null)}
          onSaved={(state) => {
            tag.mutate({ prompt: tracking, state });
            setTracking(null);
          }}
        />
      )}
    </li>
  );
}
