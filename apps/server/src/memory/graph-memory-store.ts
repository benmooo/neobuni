import type { EvidenceItem, RetrievalPlan } from "@neobuni/contracts";
import { getMemoryGraphNodesByIds, listMemoryGraphEdgesForNodeIds, listMemoryGraphSourcesForTargetIds, searchMemoryGraphNodes } from "@neobuni/db";
import { Effect } from "effect";

interface GraphRecallResult {
  items: EvidenceItem[];
  stats: { seedNodeCount: number; traversedEdgeCount: number; returnedItemCount: number };
  store: "graph";
}

const unique = <T>(values: T[]) => Array.from(new Set(values));

const normalizeSourceType = (value: string | undefined): EvidenceItem["provenance"]["sourceType"] =>
  value === "message" || value === "memory" || value === "knowledge_chunk" || value === "document" || value === "manual" ? value : "manual";

const toEvidenceKind = (kind: string): EvidenceItem["kind"] => (kind === "task" ? "task" : kind === "event" ? "event" : "entity");

const groupByTarget = <T extends { targetId: string }>(sources: T[]) => {
  const groups = new Map<string, T[]>();
  for (const source of sources) {
    groups.set(source.targetId, [...(groups.get(source.targetId) ?? []), source]);
  }
  return groups;
};

const recallGraphMemory = Effect.fn("graphMemory.recallGraphMemory")(function* (input: { profileId: string; plan: RetrievalPlan }) {
  const query = input.plan.queries.graph;
  if (!query) {
    return null;
  }
  const seeds = yield* searchMemoryGraphNodes(input.profileId, { terms: query.seedTerms, limit: query.limit });
  const seedNodeIds = seeds.map((node) => node.id);
  const edges = yield* listMemoryGraphEdgesForNodeIds(input.profileId, {
    nodeIds: seedNodeIds,
    relationTypes: query.relationTypes,
    limit: query.limit * Math.max(1, query.maxDepth),
  });
  const allNodeIds = unique([...seedNodeIds, ...edges.flatMap((edge) => [edge.fromNodeId, edge.toNodeId])]);
  const nodes = yield* getMemoryGraphNodesByIds(allNodeIds);
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const nodeSources = yield* listMemoryGraphSourcesForTargetIds(input.profileId, "node", allNodeIds);
  const edgeSources = yield* listMemoryGraphSourcesForTargetIds(
    input.profileId,
    "edge",
    edges.map((edge) => edge.id)
  );
  const nodeSourceByTarget = groupByTarget(nodeSources);
  const edgeSourceByTarget = groupByTarget(edgeSources);
  const reason = input.plan.reasons.includes("relationship_lookup") ? "relationship_lookup" : (input.plan.reasons[0] ?? "hybrid");
  const nodeItems: EvidenceItem[] = seeds.map((node) => {
    const source = nodeSourceByTarget.get(node.id)?.[0];
    return {
      id: `graph-node-${node.id}`,
      store: "graph",
      kind: toEvidenceKind(node.kind),
      title: node.canonicalName,
      content: node.summary || node.canonicalName,
      score: 0.52 + node.matchScore * 0.4,
      confidence: node.matchScore,
      recency: null,
      retrievalReason: reason,
      provenance: { sourceType: normalizeSourceType(source?.sourceType), sourceId: source?.sourceId ?? node.id, citationLabel: node.canonicalName },
      metadata: { nodeId: node.id, nodeKind: node.kind, nodeStatus: node.status, canonicalName: node.canonicalName, payload: node.payload },
    };
  });
  const relationItems: EvidenceItem[] = edges.flatMap((edge) => {
    const fromNode = nodeById.get(edge.fromNodeId);
    const toNode = nodeById.get(edge.toNodeId);
    if (!(fromNode && toNode)) {
      return [];
    }
    const source = edgeSourceByTarget.get(edge.id)?.[0];
    const label = `${fromNode.canonicalName} ${edge.relationType} ${toNode.canonicalName}`;
    return [
      {
        id: `graph-edge-${edge.id}`,
        store: "graph" as const,
        kind: "relation" as const,
        title: label,
        content: source?.evidenceText ?? `${fromNode.summary} -> ${toNode.summary}`,
        score: 0.46 + Math.min(edge.weight, 1) * 0.28,
        confidence: Math.min(edge.weight, 1),
        recency: null,
        retrievalReason: reason,
        provenance: {
          sourceType: normalizeSourceType(source?.sourceType ?? edge.sourceType),
          sourceId: source?.sourceId ?? edge.sourceId,
          citationLabel: label,
        },
        metadata: { edgeId: edge.id, relationType: edge.relationType, fromNodeId: edge.fromNodeId, toNodeId: edge.toNodeId, weight: edge.weight },
      },
    ];
  });
  const items = [...nodeItems, ...relationItems].sort((left, right) => right.score - left.score).slice(0, query.limit);
  return {
    store: "graph",
    items,
    stats: { seedNodeCount: seeds.length, traversedEdgeCount: edges.length, returnedItemCount: items.length },
  } satisfies GraphRecallResult;
});

export type { GraphRecallResult };
export { recallGraphMemory };
