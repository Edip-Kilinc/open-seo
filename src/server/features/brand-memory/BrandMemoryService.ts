import { BrandMemoryRepository } from "@/server/features/brand-memory/BrandMemoryRepository";
import { ProjectContextRepository } from "@/server/features/project-context/repositories/ProjectContextRepository";
import { AppError } from "@/server/lib/errors";
import {
  BRAND_SECTION_SLUGS,
  type BRAND_MEMORY_ORIGINS,
} from "@/shared/fork-alerts";
import { CUSTOM_SECTION_KEY_PREFIX } from "@/types/schemas/projectContext";

// Fork (brand memory): the brand sections of the project context plus the
// notes a person accepted. Agents only propose notes.

/** Everything an agent needs about the brand, in one read. */
async function getBrandMemory(projectId: string) {
  const [sections, notes] = await Promise.all([
    ProjectContextRepository.listSections(projectId),
    BrandMemoryRepository.listNotes(projectId, "accepted"),
  ]);
  const bySlug = new Map(sections.map((row) => [row.key, row]));
  return {
    sections: BRAND_SECTION_SLUGS.map((slug) => {
      const row = bySlug.get(`${CUSTOM_SECTION_KEY_PREFIX}${slug}`);
      return {
        slug,
        content: row?.content ?? null,
        updatedAt: row?.updatedAt ?? null,
      };
    }),
    notes: notes.map((note) => ({
      id: note.id,
      note: note.note,
      origin: note.origin,
      createdAt: note.createdAt,
    })),
  };
}

async function proposeNote(input: {
  projectId: string;
  note: string;
  origin: (typeof BRAND_MEMORY_ORIGINS)[number];
  sourceRef?: string;
}) {
  const row = await BrandMemoryRepository.insertNote({
    id: crypto.randomUUID(),
    projectId: input.projectId,
    note: input.note,
    origin: input.origin,
    sourceRef: input.sourceRef ?? null,
    status: "proposed",
    createdAt: new Date().toISOString(),
  });
  return { id: row.id, status: row.status };
}

async function decideNote(
  projectId: string,
  id: string,
  status: "accepted" | "rejected",
) {
  if (!(await BrandMemoryRepository.setStatus(projectId, id, status)))
    throw new AppError("NOT_FOUND");
}

export const BrandMemoryService = {
  getBrandMemory,
  proposeNote,
  decideNote,
  listNotes: BrandMemoryRepository.listNotes,
};
