import type { NewsBrief, NewsHeadline, NewsSource, NewsSourceFetchResult } from "@neobuni/contracts";

import { getNewsBriefById, getNewsSourceById, getNewsSourceDisplayName } from "./newsnow-catalog";

interface GetNewsBriefResult {
  briefId: NewsBrief["briefId"];
  briefLabel: string;
  count: number;
  items: NewsHeadline[];
  notes: string[];
  provider: "newsnow";
  sourceCount: number;
  sources: NewsSourceFetchResult[];
  updatedTime: string | null;
}

const interleaveHeadlines = (groups: NewsHeadline[][], maxItems: number) => {
  const nextGroups = groups.map((group) => [...group]);
  const items: NewsHeadline[] = [];
  while (items.length < maxItems) {
    const progressed = nextGroups.reduce((changed, group) => {
      if (items.length >= maxItems) {
        return changed;
      }
      const next = group.shift();
      if (!next) {
        return changed;
      }
      items.push(next);
      return true;
    }, false);
    if (!progressed) {
      break;
    }
  }
  return items;
};

const getLatestUpdatedTime = (sources: NewsSourceFetchResult[]) =>
  sources
    .map((source) => source.updatedTime)
    .filter((value): value is string => value !== null)
    .sort((left, right) => right.localeCompare(left))[0] ?? null;

const listBriefSourceCatalog = (brief: NewsBrief): NewsSource[] =>
  brief.sourceIds.flatMap((sourceId) => {
    const source = getNewsSourceById(sourceId);
    return source ? [source] : [];
  });

export type { GetNewsBriefResult };
export { getLatestUpdatedTime, getNewsBriefById, getNewsSourceDisplayName, interleaveHeadlines, listBriefSourceCatalog };
