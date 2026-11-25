import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CardShell } from "@/client/components/CardShell";
import { QueryError } from "@/client/components/QueryState";
import { Button } from "@/client/components/ui/button";
import {
  decideBrandMemoryNote,
  getBrandMemoryNotes,
} from "@/serverFunctions/forkAlerts";
import { BRAND_SECTION_SLUGS } from "@/shared/fork-alerts";

// Fork (brand memory): agents propose notes, a person accepts or rejects them.
export function BrandMemoryNotesCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["brandMemoryNotes", projectId],
    queryFn: () => getBrandMemoryNotes({ data: { projectId } }),
  });
  const decide = useMutation({
    mutationFn: (input: { id: string; status: "accepted" | "rejected" }) =>
      decideBrandMemoryNote({ data: { projectId, ...input } }),
    onSuccess: () =>
      queryClient.invalidateQueries({
        queryKey: ["brandMemoryNotes", projectId],
      }),
  });

  return (
    <CardShell title="Brand memory notes">
      {query.isError ? (
        <QueryError
          error={query.error}
          fallback="Couldn't load the brand memory notes."
          onRetry={() => void query.refetch()}
          isRetrying={query.isFetching}
        />
      ) : !query.data ? null : (
        <div className="flex flex-1 flex-col gap-3 text-sm">
          <p className="text-muted-foreground">
            Agents read the custom sections {BRAND_SECTION_SLUGS.join(", ")} and
            the accepted notes below. Proposed notes reach them only once you
            accept them.
          </p>
          {query.data.length === 0 ? (
            <p className="text-muted-foreground">No notes yet.</p>
          ) : null}
          {query.data.map((note) => (
            <div
              key={note.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-3"
            >
              <div className="min-w-0">
                <p>{note.note}</p>
                <p className="text-muted-foreground">
                  {note.status} · {note.origin}
                  {note.sourceRef ? ` · ${note.sourceRef}` : ""}
                </p>
              </div>
              {note.status === "proposed" ? (
                <div className="flex gap-2">
                  <Button
                    type="button"
                    pending={
                      decide.isPending &&
                      decide.variables.id === note.id &&
                      decide.variables.status === "accepted"
                    }
                    onClick={() =>
                      decide.mutate({ id: note.id, status: "accepted" })
                    }
                  >
                    Accept
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    pending={
                      decide.isPending &&
                      decide.variables.id === note.id &&
                      decide.variables.status === "rejected"
                    }
                    onClick={() =>
                      decide.mutate({ id: note.id, status: "rejected" })
                    }
                  >
                    Reject
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </CardShell>
  );
}
