import fallbackTopics from '../../server/topics.json';
import type { TopicItem } from '../types/debate';

export type DrawCategory = 'all' | 'philosophy' | 'life';

export interface DrawTopicResponse {
  topic: TopicItem;
  remaining: number;
  total: number;
  cycled: boolean;
}

export async function drawRandomTopic(
  category: DrawCategory,
  excludeIds: string[]
): Promise<DrawTopicResponse> {
  try {
    const params = new URLSearchParams({ category });
    if (excludeIds.length > 0) {
      params.set('exclude', excludeIds.join(','));
    }
    const res = await fetch(`/api/topics/next?${params.toString()}`);
    if (res.ok) {
      return (await res.json()) as DrawTopicResponse;
    }
  } catch {
    // Fall back to local static bundle if running without Node middleware
  }

  const all = fallbackTopics as TopicItem[];
  const pool =
    category === 'all' ? all : all.filter((item) => item.category === category);
  const excludeSet = new Set(excludeIds);
  let candidates = pool.filter((item) => !excludeSet.has(item.id));
  let cycled = false;
  if (candidates.length === 0) {
    candidates = pool;
    cycled = true;
  }
  const picked = candidates[Math.floor(Math.random() * candidates.length)];
  return {
    topic: picked,
    remaining: Math.max(0, candidates.length - 1),
    total: pool.length,
    cycled,
  };
}
