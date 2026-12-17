import { buildGraphProjectionTerms, inferPrimaryNodeKind, inferPrimaryRelationType } from "@neobuni/core";
import { createMemoryGraphSource, upsertMemoryGraphEdge, upsertMemoryGraphNode } from "@neobuni/db";
import { Effect } from "effect";

interface ProjectableMemory {
  content: string;
  id: string;
  keywords: string[];
  sourceEndTs?: string | null;
  sourceStartTs?: string | null;
  type: "event" | "thought" | "preference" | "fact" | "task";
  unresolved?: boolean;
}

const addSource = (profileId: string, memory: ProjectableMemory, target: { targetKind: "node" | "edge"; targetId: string }, confidence: number) =>
  createMemoryGraphSource(profileId, { ...target, sourceType: "memory", sourceId: memory.id, evidenceText: memory.content, confidence });

const addEdge = (profileId: string, memory: ProjectableMemory, input: { fromNodeId: string; relationType: string; toNodeId: string; weight: number }) =>
  Effect.gen(function* () {
    const edge = yield* upsertMemoryGraphEdge(profileId, {
      ...input,
      sourceType: "memory",
      sourceId: memory.id,
      validFromTs: memory.sourceStartTs ?? null,
      validToTs: memory.sourceEndTs ?? null,
    });
    yield* addSource(profileId, memory, { targetKind: "edge", targetId: edge.id }, input.relationType === "related_to" ? 0.6 : 0.74);
  });

const projectMemoryToGraph = Effect.fnUntraced(function* (profileId: string, memory: ProjectableMemory) {
  const primaryNode = yield* upsertMemoryGraphNode(profileId, {
    kind: inferPrimaryNodeKind(memory.type),
    canonicalName: `${memory.type}:${memory.id}`,
    summary: memory.content,
    status: memory.unresolved ? "open" : "active",
    payload: {
      memoryId: memory.id,
      memoryType: memory.type,
      unresolved: memory.unresolved ?? false,
      sourceStartTs: memory.sourceStartTs ?? null,
      sourceEndTs: memory.sourceEndTs ?? null,
    },
  });
  yield* addSource(profileId, memory, { targetKind: "node", targetId: primaryNode.id }, 0.92);
  const topicNodes = yield* Effect.forEach(buildGraphProjectionTerms(memory), (term) =>
    Effect.gen(function* () {
      const topic = yield* upsertMemoryGraphNode(profileId, {
        kind: "topic",
        canonicalName: term,
        summary: memory.content,
        payload: { memoryId: memory.id, extractedFrom: "memory_keywords" },
      });
      yield* addSource(profileId, memory, { targetKind: "node", targetId: topic.id }, 0.72);
      return topic;
    })
  );
  const relationType = inferPrimaryRelationType(memory.type);
  for (const topicNode of topicNodes) {
    if (topicNode.id !== primaryNode.id) {
      yield* addEdge(profileId, memory, { fromNodeId: primaryNode.id, relationType, toNodeId: topicNode.id, weight: memory.unresolved ? 0.95 : 0.78 });
    }
  }
  const related = topicNodes.filter((node) => node.id !== primaryNode.id);
  for (let index = 0; index < related.length - 1; index += 1) {
    const left = related[index];
    const right = related[index + 1];
    if (left && right && left.id !== right.id) {
      yield* addEdge(profileId, memory, { fromNodeId: left.id, relationType: "related_to", toNodeId: right.id, weight: 0.56 });
    }
  }
  return { primaryNodeId: primaryNode.id, topicNodeCount: topicNodes.length };
});

const projectMemoriesToGraph = Effect.fn("graphProjector.projectMemoriesToGraph")(function* (profileId: string, memories: ProjectableMemory[]) {
  const results = yield* Effect.forEach(memories, (memory) => projectMemoryToGraph(profileId, memory));
  return { projectedCount: memories.length, topicNodeCount: results.reduce((sum, result) => sum + result.topicNodeCount, 0) };
});

export type { ProjectableMemory };
export { projectMemoriesToGraph };
