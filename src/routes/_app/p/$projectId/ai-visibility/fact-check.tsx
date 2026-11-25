import { createFileRoute } from "@tanstack/react-router";
import {
  FactCheckPage,
  factCheckQueryOptions,
} from "@/client/features/ai-visibility/fork/FactCheckPage";
import { pageHead } from "@/client/lib/pageHead";
import { queryClient } from "@/client/tanstack-db/queryClient";

// Fork (fact check).
export const Route = createFileRoute(
  "/_app/p/$projectId/ai-visibility/fact-check",
)({
  head: () => pageHead("Fact Check"),
  loader: ({ params }) => {
    void queryClient.prefetchQuery(factCheckQueryOptions(params.projectId));
  },
  component: FactCheckRoute,
});

function FactCheckRoute() {
  const { projectId } = Route.useParams();
  return <FactCheckPage projectId={projectId} />;
}
