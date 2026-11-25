import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { BrandMemoryService } from "./BrandMemoryService";

// Real in-memory SQLite with the fork migration, so the status filter runs as
// generated SQL.
vi.mock("cloudflare:workers", () => ({ env: { DATABASE_PROVIDER: "d1" } }));
vi.mock("@/db", async () => {
  const { createClient } = await import("@libsql/client");
  const { drizzle } = await import("drizzle-orm/libsql");
  const client = createClient({ url: "file::memory:" });
  await client.executeMultiple(
    [
      "CREATE TABLE organization (id text PRIMARY KEY);",
      "CREATE TABLE projects (id text PRIMARY KEY);",
      "INSERT INTO projects (id) VALUES ('p1');",
      readFileSync("drizzle/sqlite/9008_fork_alerts.sql", "utf8"),
    ].join("\n"),
  );
  return { db: drizzle(client) };
});
vi.mock(
  "@/server/features/project-context/repositories/ProjectContextRepository",
  () => ({
    ProjectContextRepository: {
      listSections: () =>
        Promise.resolve([
          {
            key: "custom:brand-voice",
            content: "Warm, direct.",
            updatedAt: "x",
          },
          { key: "custom:launch-plan", content: "Not brand.", updatedAt: "x" },
        ]),
    },
  }),
);

describe("BrandMemoryService", () => {
  it("returns a proposed note only after a person accepts it", async () => {
    const { id } = await BrandMemoryService.proposeNote({
      projectId: "p1",
      note: "Never call the product cheap.",
      origin: "user_correction",
    });

    const before = await BrandMemoryService.getBrandMemory("p1");
    expect(before.notes).toEqual([]);
    expect(before.sections.map((s) => s.content)).toEqual([
      "Warm, direct.",
      null,
      null,
    ]);

    await BrandMemoryService.decideNote("p1", id, "accepted");
    const after = await BrandMemoryService.getBrandMemory("p1");
    expect(after.notes.map((n) => n.note)).toEqual([
      "Never call the product cheap.",
    ]);
  });
});
