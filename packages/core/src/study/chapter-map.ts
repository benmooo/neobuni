import chaptersJson from "./templates/system-architect-2026-chapters.json";

interface TextbookChapterMap {
  source: string;
  topics: Record<string, { chapters: number[]; title: string }>;
}

const chapterMap = chaptersJson as TextbookChapterMap;

const textbookChaptersForTopic = (topicId: string): number[] => chapterMap.topics[topicId]?.chapters ?? [];

const textbookSourceTitle = (): string => chapterMap.source;

const textbookChaptersForTopics = (topicIds: readonly string[]): number[] => [...new Set(topicIds.flatMap((topicId) => textbookChaptersForTopic(topicId)))];

export { textbookChaptersForTopic, textbookChaptersForTopics, textbookSourceTitle };
