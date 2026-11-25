import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { brandMemoryNotes } from "@/db/schema";

// Fork (brand memory).
type NoteStatus = (typeof brandMemoryNotes.$inferSelect)["status"];

function listNotes(projectId: string, status?: NoteStatus) {
  return db
    .select()
    .from(brandMemoryNotes)
    .where(
      and(
        eq(brandMemoryNotes.projectId, projectId),
        status ? eq(brandMemoryNotes.status, status) : undefined,
      ),
    )
    .orderBy(desc(brandMemoryNotes.createdAt))
    .limit(200);
}

async function insertNote(input: typeof brandMemoryNotes.$inferInsert) {
  const [row] = await db.insert(brandMemoryNotes).values(input).returning();
  if (!row) throw new Error("Failed to insert brand_memory_note");
  return row;
}

async function setStatus(projectId: string, id: string, status: NoteStatus) {
  const rows = await db
    .update(brandMemoryNotes)
    .set({ status })
    .where(
      and(
        eq(brandMemoryNotes.id, id),
        eq(brandMemoryNotes.projectId, projectId),
      ),
    )
    .returning({ id: brandMemoryNotes.id });
  return rows.length > 0;
}

export const BrandMemoryRepository = { listNotes, insertNote, setStatus };
