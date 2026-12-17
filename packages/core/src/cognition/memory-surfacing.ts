interface MemoryEntry {
  content: string;
  createdAt: string;
  id: string;
  importance: number;
  keywords: readonly string[];
  similarity?: number;
  type: string;
  unresolved: boolean;
}

interface SurfacingResult {
  memories: MemoryEntry[];
  tiers: {
    unresolved: string[];
    topicRelated: string[];
    recent: string[];
  };
}

const MAX_TOTAL = 8;
const MAX_UNRESOLVED = 2;
const MAX_TOPIC = 3;

const surfaceMemories = (
  scoredMemories: readonly MemoryEntry[],
  unresolvedMemories: readonly MemoryEntry[],
  recentMemories: readonly MemoryEntry[]
): SurfacingResult => {
  const selected = new Set<string>();
  const result: MemoryEntry[] = [];
  const tiers = {
    unresolved: [] as string[],
    topicRelated: [] as string[],
    recent: [] as string[],
  };

  for (const m of unresolvedMemories) {
    if (selected.size >= MAX_TOTAL) {
      break;
    }
    if (tiers.unresolved.length >= MAX_UNRESOLVED) {
      break;
    }
    if (selected.has(m.id)) {
      continue;
    }
    selected.add(m.id);
    result.push(m);
    tiers.unresolved.push(m.id);
  }

  for (const m of scoredMemories) {
    if (selected.size >= MAX_TOTAL) {
      break;
    }
    if (tiers.topicRelated.length >= MAX_TOPIC) {
      break;
    }
    if (selected.has(m.id)) {
      continue;
    }
    if ((m.similarity ?? 0) < 0.5) {
      continue;
    }
    selected.add(m.id);
    result.push(m);
    tiers.topicRelated.push(m.id);
  }

  for (const m of recentMemories) {
    if (selected.size >= MAX_TOTAL) {
      break;
    }
    if (selected.has(m.id)) {
      continue;
    }
    selected.add(m.id);
    result.push(m);
    tiers.recent.push(m.id);
  }

  return { memories: result, tiers };
};

export type { MemoryEntry, SurfacingResult };
export { surfaceMemories };
