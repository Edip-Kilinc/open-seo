import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db";
import type { runBatch } from "@/db/runBatch";
import {
  aiPromptMeta,
  aiPrompts,
  aiPromptTagAssignments,
  aiPromptTags,
  aiTrackers,
  projectPersonas,
} from "@/db/schema";
import type { PromptMetaFilter } from "@/types/schemas/personas";

// Fork (personas).
type Tx = Parameters<Parameters<typeof runBatch>[0]>[0];
export type PromptMetaRow = typeof aiPromptMeta.$inferSelect;
export type PromptMetaPatch = Partial<
  Pick<PromptMetaRow, "personaId" | "intent" | "stage" | "branded" | "source">
>;

const listPersonas = (projectId: string) =>
  db
    .select()
    .from(projectPersonas)
    .where(eq(projectPersonas.projectId, projectId))
    .orderBy(asc(projectPersonas.createdAt), asc(projectPersonas.id));

async function getPersona(projectId: string, id: string) {
  const [row] = await db
    .select()
    .from(projectPersonas)
    .where(
      and(eq(projectPersonas.id, id), eq(projectPersonas.projectId, projectId)),
    )
    .limit(1);
  return row ?? null;
}

const listTags = (projectId: string) =>
  db
    .select({
      id: aiPromptTags.id,
      name: aiPromptTags.name,
      normalizedName: aiPromptTags.normalizedName,
      color: aiPromptTags.color,
    })
    .from(aiPromptTags)
    .where(eq(aiPromptTags.projectId, projectId))
    .orderBy(asc(aiPromptTags.normalizedName));

/** The given prompt IDs that belong to the project's tracker. */
async function projectPromptIds(projectId: string, promptIds: string[]) {
  const rows = await db
    .select({ id: aiPrompts.id })
    .from(aiPrompts)
    .innerJoin(aiTrackers, eq(aiTrackers.id, aiPrompts.trackerId))
    .where(
      and(
        eq(aiTrackers.projectId, projectId),
        inArray(aiPrompts.id, promptIds),
      ),
    );
  return rows.map((row) => row.id);
}

async function insertTags(
  projectId: string,
  tags: { name: string; normalizedName: string }[],
) {
  if (tags.length === 0) return;
  await db
    .insert(aiPromptTags)
    .values(tags.map((tag) => ({ id: crypto.randomUUID(), projectId, ...tag })))
    .onConflictDoNothing();
}

/** Upserts meta for each prompt and, when tagIds is given, replaces their tags. */
function writeMeta(
  tx: Tx,
  projectId: string,
  promptIds: string[],
  patch: PromptMetaPatch,
  tagIds: string[] | undefined,
) {
  const statements: Promise<unknown>[] = [];
  if (Object.keys(patch).length > 0)
    for (const promptId of promptIds)
      statements.push(
        tx
          .insert(aiPromptMeta)
          .values({ promptId, projectId, ...patch })
          .onConflictDoUpdate({ target: aiPromptMeta.promptId, set: patch }),
      );
  if (tagIds) {
    statements.push(
      tx
        .delete(aiPromptTagAssignments)
        .where(
          and(
            eq(aiPromptTagAssignments.projectId, projectId),
            inArray(aiPromptTagAssignments.promptId, promptIds),
          ),
        ),
    );
    if (tagIds.length > 0)
      statements.push(
        tx
          .insert(aiPromptTagAssignments)
          .values(
            promptIds.flatMap((promptId) =>
              tagIds.map((tagId) => ({ promptId, tagId, projectId })),
            ),
          ),
      );
  }
  return statements;
}

/** Prompt IDs matching every given filter, or null when no filter is set. */
async function matchingPromptIds(projectId: string, filter: PromptMetaFilter) {
  const { personaId, intent, stage, tagId } = filter;
  let ids: Set<string> | null = null;
  if (personaId || intent || stage) {
    const rows = await db
      .select({ id: aiPromptMeta.promptId })
      .from(aiPromptMeta)
      .where(
        and(
          eq(aiPromptMeta.projectId, projectId),
          personaId ? eq(aiPromptMeta.personaId, personaId) : undefined,
          intent ? eq(aiPromptMeta.intent, intent) : undefined,
          stage ? eq(aiPromptMeta.stage, stage) : undefined,
        ),
      );
    ids = new Set(rows.map((row) => row.id));
  }
  if (tagId) {
    const tagged = await db
      .select({ id: aiPromptTagAssignments.promptId })
      .from(aiPromptTagAssignments)
      .where(
        and(
          eq(aiPromptTagAssignments.projectId, projectId),
          eq(aiPromptTagAssignments.tagId, tagId),
        ),
      );
    const previous = ids;
    ids = new Set(
      tagged.map((row) => row.id).filter((id) => !previous || previous.has(id)),
    );
  }
  return ids;
}

/**
 * Statements that give each re-created prompt the meta and tags of the prompt
 * it replaced. They run after the new prompt rows are written.
 */
export function copyPromptMeta(
  tx: Tx,
  replaced: { from: string; to: string }[],
) {
  return replaced.flatMap(({ from, to }) => [
    tx
      .insert(aiPromptMeta)
      .select(
        tx
          .select({
            promptId: sql<string>`${to}`.as("prompt_id"),
            projectId: aiPromptMeta.projectId,
            personaId: aiPromptMeta.personaId,
            intent: aiPromptMeta.intent,
            stage: aiPromptMeta.stage,
            branded: aiPromptMeta.branded,
            source: aiPromptMeta.source,
          })
          .from(aiPromptMeta)
          .where(eq(aiPromptMeta.promptId, from)),
      )
      .onConflictDoNothing(),
    tx
      .insert(aiPromptTagAssignments)
      .select(
        tx
          .select({
            promptId: sql<string>`${to}`.as("prompt_id"),
            tagId: aiPromptTagAssignments.tagId,
            projectId: aiPromptTagAssignments.projectId,
            createdAt: aiPromptTagAssignments.createdAt,
          })
          .from(aiPromptTagAssignments)
          .where(eq(aiPromptTagAssignments.promptId, from)),
      )
      .onConflictDoNothing(),
  ]);
}

export const PersonaRepository = {
  listPersonas,
  getPersona,
  countPersonas: async (projectId: string) =>
    (await listPersonas(projectId)).length,
  insertPersona: (row: typeof projectPersonas.$inferInsert) =>
    db.insert(projectPersonas).values(row),
  updatePersona: (
    projectId: string,
    id: string,
    values: { name: string; description: string },
  ) =>
    db
      .update(projectPersonas)
      .set({ ...values, updatedAt: new Date().toISOString() })
      .where(
        and(
          eq(projectPersonas.id, id),
          eq(projectPersonas.projectId, projectId),
        ),
      ),
  deletePersona: (projectId: string, id: string) =>
    db
      .delete(projectPersonas)
      .where(
        and(
          eq(projectPersonas.id, id),
          eq(projectPersonas.projectId, projectId),
        ),
      ),
  listTags,
  insertTags,
  listMeta: (projectId: string) =>
    db.select().from(aiPromptMeta).where(eq(aiPromptMeta.projectId, projectId)),
  listTagAssignments: (projectId: string) =>
    db
      .select({
        promptId: aiPromptTagAssignments.promptId,
        tagId: aiPromptTagAssignments.tagId,
      })
      .from(aiPromptTagAssignments)
      .where(eq(aiPromptTagAssignments.projectId, projectId)),
  projectPromptIds,
  writeMeta,
  matchingPromptIds,
};
