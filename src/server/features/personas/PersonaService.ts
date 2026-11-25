import { runBatch } from "@/db/runBatch";
import { AiVisibilityRepository } from "@/server/features/ai-visibility/repositories/AiVisibilityRepository";
import { aiPromptIsBranded } from "@/server/features/ai-visibility/services/aiVisibilityMatching";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { AppError } from "@/server/lib/errors";
import { ownBrandName } from "@/shared/ai-visibility";
import { normalizeSavedKeywordTags } from "@/shared/saved-keyword-tags";
import {
  PERSONA_LIMIT,
  PROMPT_STAGES,
  type PromptMetaFilter,
  type SavePersonaInput,
  type SetPromptMetaInput,
} from "@/types/schemas/personas";
import {
  PersonaRepository as repo,
  type PromptMetaPatch,
  type PromptMetaRow,
} from "./PersonaRepository";

// Fork (personas). Every ID from a caller is checked against projectId
// before a write: persona, prompt and tag must belong to the same project.

const BRANDED_SHARE_LIMIT = 0.3;

async function savePersona(input: SavePersonaInput) {
  const { projectId, id, name, description } = input;
  if (id) {
    if (!(await repo.getPersona(projectId, id)))
      throw new AppError("NOT_FOUND", "This persona is not in the project.");
    await repo.updatePersona(projectId, id, { name, description });
    return repo.getPersona(projectId, id);
  }
  if ((await repo.countPersonas(projectId)) >= PERSONA_LIMIT)
    throw new AppError(
      "VALIDATION_ERROR",
      `A project can have up to ${PERSONA_LIMIT} personas.`,
    );
  const newId = crypto.randomUUID();
  await repo.insertPersona({ id: newId, projectId, name, description });
  return repo.getPersona(projectId, newId);
}

async function deletePersona(projectId: string, id: string) {
  await repo.deletePersona(projectId, id);
}

/** Personas, tags and each prompt's meta and tag IDs. */
async function getPromptMeta(projectId: string) {
  const [personas, tags, meta, assignments] = await Promise.all([
    repo.listPersonas(projectId),
    repo.listTags(projectId),
    repo.listMeta(projectId),
    repo.listTagAssignments(projectId),
  ]);
  const prompts: Record<
    string,
    {
      personaId: string | null;
      intent: PromptMetaRow["intent"];
      stage: PromptMetaRow["stage"];
      branded: boolean | null;
      source: PromptMetaRow["source"];
      tagIds: string[];
    }
  > = {};
  const entry = (promptId: string) =>
    (prompts[promptId] ??= {
      personaId: null,
      intent: null,
      stage: null,
      branded: null,
      source: "manual",
      tagIds: [],
    });
  for (const row of meta)
    Object.assign(entry(row.promptId), {
      personaId: row.personaId,
      intent: row.intent,
      stage: row.stage,
      branded: row.branded,
      source: row.source,
    });
  for (const row of assignments) entry(row.promptId).tagIds.push(row.tagId);
  return { personas, tags, prompts };
}

async function setPromptMeta(input: SetPromptMetaInput) {
  const { projectId, promptIds, tagIds, tagNames } = input;
  const ids = [...new Set(promptIds)];
  if ((await repo.projectPromptIds(projectId, ids)).length !== ids.length)
    throw new AppError(
      "VALIDATION_ERROR",
      "A prompt ID is not part of this project's AI tracker.",
    );
  if (input.personaId && !(await repo.getPersona(projectId, input.personaId)))
    throw new AppError(
      "VALIDATION_ERROR",
      "This persona is not in the project.",
    );
  let tags = await repo.listTags(projectId);
  if (tagIds?.some((id) => !tags.some((tag) => tag.id === id)))
    throw new AppError("VALIDATION_ERROR", "A tag ID is not in the project.");
  let nextTagIds: string[] | undefined;
  if (tagIds || tagNames) {
    const named = normalizeSavedKeywordTags(tagNames);
    await repo.insertTags(
      projectId,
      named.filter(
        (n) => !tags.some((tag) => tag.normalizedName === n.normalizedName),
      ),
    );
    if (named.length > 0) tags = await repo.listTags(projectId);
    nextTagIds = [
      ...new Set([
        ...(tagIds ?? []),
        ...named.flatMap(
          (n) =>
            tags.find((tag) => tag.normalizedName === n.normalizedName)?.id ??
            [],
        ),
      ]),
    ];
  }
  const patch: PromptMetaPatch = {};
  if (input.personaId !== undefined) patch.personaId = input.personaId;
  if (input.intent !== undefined) patch.intent = input.intent;
  if (input.stage !== undefined) patch.stage = input.stage;
  if (input.branded !== undefined) patch.branded = input.branded;
  if (input.source !== undefined) patch.source = input.source;
  await runBatch((tx) => repo.writeMeta(tx, projectId, ids, patch, nextTagIds));
  return getPromptMeta(projectId);
}

/**
 * Gaps in the tracked prompts, without a model call: personas without a
 * prompt, buyer stages without a prompt, and a branded share above 30 %.
 */
async function getCoverage(projectId: string) {
  const [config, project, { personas, prompts: meta }] = await Promise.all([
    AiVisibilityRepository.getConfiguration(projectId),
    AiVisibilityRepository.getProject(projectId),
    getPromptMeta(projectId),
  ]);
  const prompts = config?.prompts.filter((p) => !p.archived) ?? [];
  const own = project?.domain && {
    name: ownBrandName(project),
    domain: project.domain,
  };
  const branded = prompts.filter(
    (p) =>
      meta[p.id]?.branded ?? (own ? aiPromptIsBranded(p.text, own) : false),
  ).length;
  const brandedShare = prompts.length ? branded / prompts.length : 0;
  return {
    promptCount: prompts.length,
    personasWithoutPrompts: personas
      .filter(
        (persona) => !prompts.some((p) => meta[p.id]?.personaId === persona.id),
      )
      .map(({ id, name }) => ({ id, name })),
    stagesWithoutPrompts: PROMPT_STAGES.filter(
      (stage) => !prompts.some((p) => meta[p.id]?.stage === stage),
    ),
    brandedShare,
    brandedShareTooHigh: brandedShare > BRANDED_SHARE_LIMIT,
  };
}

export const PersonaService = {
  listPersonas: (projectId: string) => repo.listPersonas(projectId),
  savePersona,
  deletePersona,
  getPromptMeta,
  setPromptMeta,
  getCoverage,
  /** Prompt IDs for the AI visibility result filters, or null for no filter. */
  matchingPromptIds: (projectId: string, filter: PromptMetaFilter) =>
    repo.matchingPromptIds(projectId, filter),
  suggestPersonas: async (
    projectId: string,
    maxCostUsd: number,
    customer: BillingCustomerContext,
  ) =>
    (await import("./personaGenerator")).suggestPersonas(
      projectId,
      maxCostUsd,
      customer,
    ),
  suggestPersonaPrompts: async (
    projectId: string,
    personaId: string,
    maxCostUsd: number,
    customer: BillingCustomerContext,
  ) =>
    (await import("./personaGenerator")).suggestPersonaPrompts(
      projectId,
      personaId,
      maxCostUsd,
      customer,
    ),
};
