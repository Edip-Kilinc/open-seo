import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Input } from "@/client/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/client/components/ui/table";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import { setPromptMeta } from "@/serverFunctions/personas";
import {
  PROMPT_INTENTS,
  PROMPT_STAGES,
  type PromptMetaFilter,
  type SetPromptMetaInput,
} from "@/types/schemas/personas";
import {
  INTENT_LABELS,
  STAGE_LABELS,
  promptMetaQueryOptions,
  useRefreshPromptMeta,
} from "./personaQueries";

// Fork (personas): persona, intent, stage and tag filter and editor for the
// tracked prompt list.
const NONE = "__none";
const intentOptions = PROMPT_INTENTS.map((value) => ({
  value,
  label: INTENT_LABELS[value],
}));
const stageOptions = PROMPT_STAGES.map((value) => ({
  value,
  label: STAGE_LABELS[value],
}));

export function usePromptMeta(projectId: string) {
  const query = useQuery(promptMetaQueryOptions(projectId));
  const [filter, setFilter] = useState<PromptMetaFilter>({});
  const data = query.data;
  const matches = (promptId: string) => {
    const meta = data?.prompts[promptId];
    return (
      (!filter.personaId || meta?.personaId === filter.personaId) &&
      (!filter.intent || meta?.intent === filter.intent) &&
      (!filter.stage || meta?.stage === filter.stage) &&
      (!filter.tagId || !!meta?.tagIds.includes(filter.tagId))
    );
  };
  return { projectId, data, filter, setFilter, matches };
}
type PromptMeta = ReturnType<typeof usePromptMeta>;

function MetaSelect<T extends string>({
  label,
  empty,
  value,
  options,
  onChange,
}: {
  label: string;
  empty: string;
  value: T | null | undefined;
  options: { value: T; label: string }[];
  onChange: (value: T | null) => void;
}) {
  const items = [{ value: NONE, label: empty }, ...options];
  return (
    <Select
      items={items}
      value={value ?? NONE}
      onValueChange={(next) =>
        onChange(options.find((option) => option.value === next)?.value ?? null)
      }
    >
      <SelectTrigger size="sm" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export function PromptMetaFilterBar({ meta }: { meta: PromptMeta }) {
  const { data, filter, setFilter } = meta;
  if (!data || (data.personas.length === 0 && data.tags.length === 0))
    return null;
  return (
    <>
      <MetaSelect
        label="Filter by persona"
        empty="All personas"
        value={filter.personaId}
        options={data.personas.map((p) => ({ value: p.id, label: p.name }))}
        onChange={(personaId) => setFilter({ ...filter, personaId })}
      />
      <MetaSelect
        label="Filter by intent"
        empty="All intents"
        value={filter.intent}
        options={intentOptions}
        onChange={(intent) => setFilter({ ...filter, intent: intent })}
      />
      <MetaSelect
        label="Filter by stage"
        empty="All stages"
        value={filter.stage}
        options={stageOptions}
        onChange={(stage) => setFilter({ ...filter, stage: stage })}
      />
      {data.tags.length > 0 && (
        <MetaSelect
          label="Filter by tag"
          empty="All tags"
          value={filter.tagId}
          options={data.tags.map((t) => ({ value: t.id, label: t.name }))}
          onChange={(tagId) => setFilter({ ...filter, tagId })}
        />
      )}
    </>
  );
}

export function PromptMetaTable({
  meta,
  prompts,
}: {
  meta: PromptMeta;
  prompts: { id: string; text: string }[];
}) {
  const refresh = useRefreshPromptMeta(meta.projectId);
  const update = useMutation({
    mutationFn: (patch: Omit<SetPromptMetaInput, "projectId">) =>
      setPromptMeta({ data: { projectId: meta.projectId, ...patch } }),
    onSuccess: refresh,
    onError: (error) => toast.error(getStandardErrorMessage(error)),
  });
  const data = meta.data;
  if (!data || prompts.length === 0) return null;
  const tagName = (id: string) => data.tags.find((t) => t.id === id)?.name;
  return (
    <div className="space-y-2">
      <h3 className="text-sm font-medium text-muted-foreground">
        Persona, intent, stage and tags
      </h3>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Prompt</TableHead>
            <TableHead>Persona</TableHead>
            <TableHead>Intent</TableHead>
            <TableHead>Stage</TableHead>
            <TableHead>Tags</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {prompts.map((prompt) => {
            const row = data.prompts[prompt.id];
            const set = (
              patch: Omit<SetPromptMetaInput, "projectId" | "promptIds">,
            ) => update.mutate({ promptIds: [prompt.id], ...patch });
            return (
              <TableRow key={prompt.id}>
                <TableCell className="max-w-80 truncate">
                  {prompt.text}
                </TableCell>
                <TableCell>
                  <MetaSelect
                    label="Persona"
                    empty="None"
                    value={row?.personaId}
                    options={data.personas.map((p) => ({
                      value: p.id,
                      label: p.name,
                    }))}
                    onChange={(personaId) => set({ personaId })}
                  />
                </TableCell>
                <TableCell>
                  <MetaSelect
                    label="Intent"
                    empty="None"
                    value={row?.intent}
                    options={intentOptions}
                    onChange={(intent) => set({ intent: intent })}
                  />
                </TableCell>
                <TableCell>
                  <MetaSelect
                    label="Stage"
                    empty="None"
                    value={row?.stage}
                    options={stageOptions}
                    onChange={(stage) => set({ stage: stage })}
                  />
                </TableCell>
                <TableCell>
                  <TagsInput
                    // Remount when saved tags change, so the field shows them.
                    key={row?.tagIds.join() ?? ""}
                    initial={(row?.tagIds ?? []).flatMap(
                      (id) => tagName(id) ?? [],
                    )}
                    onSave={(tagNames) => set({ tagNames, tagIds: [] })}
                  />
                </TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}

function TagsInput({
  initial,
  onSave,
}: {
  initial: string[];
  onSave: (names: string[]) => void;
}) {
  const [value, setValue] = useState(initial.join(", "));
  const names = value
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  return (
    <Input
      aria-label="Tags, comma separated"
      className="h-7 w-40"
      placeholder="Tags, comma separated"
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onBlur={() => {
        if (names.join(",") !== initial.join(",")) onSave(names);
      }}
    />
  );
}
