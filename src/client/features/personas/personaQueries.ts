import { queryOptions, useQueryClient } from "@tanstack/react-query";
import { getPersonaCoverage, getPromptMeta } from "@/serverFunctions/personas";

// Fork (personas).
export const promptMetaQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["promptMeta", projectId],
    queryFn: () => getPromptMeta({ data: { projectId } }),
  });

export const personaCoverageQueryOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["promptMeta", projectId, "coverage"],
    queryFn: () => getPersonaCoverage({ data: { projectId } }),
  });

export function useRefreshPromptMeta(projectId: string) {
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({ queryKey: ["promptMeta", projectId] });
}

export const INTENT_LABELS = {
  awareness: "Awareness",
  consideration: "Consideration",
  comparison: "Comparison",
  recommendation: "Recommendation",
  purchase: "Purchase",
  brand: "Brand check",
} as const;

export const STAGE_LABELS = {
  problem: "Problem",
  solution: "Solutions",
  comparison: "Comparison",
  vendor: "Vendor choice",
  brand: "Brand",
} as const;
