import { createFileRoute } from "@tanstack/react-router";
import {
  AeoTasksPage,
  aeoTasksQueryOptions,
} from "@/client/features/aeo-tasks/AeoTasksPage";
import { pageHead } from "@/client/lib/pageHead";
import { queryClient } from "@/client/tanstack-db/queryClient";

// Fork (AEO tasks).
export const Route = createFileRoute("/_app/p/$projectId/ai-visibility/tasks")({
  head: () => pageHead("AEO Tasks"),
  loader: ({ params }) => {
    void queryClient.prefetchQuery(aeoTasksQueryOptions(params.projectId));
  },
  component: AeoTasksRoute,
});

function AeoTasksRoute() {
  const { projectId } = Route.useParams();
  return <AeoTasksPage projectId={projectId} />;
}
