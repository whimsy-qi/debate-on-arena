import type {
  ArenaThemeId,
  AudioMode,
  CareerAiReview,
  FinalReport,
  MatchParticipant,
  SavedMatchRecord,
  Side,
  SpeechLengthMode,
  SpeechTurn,
  TopicItem,
} from '../types/debate';

function matchesCacheKey(userId: string) {
  return `debate_on_matches_${userId}`;
}

function reviewCacheKey(userId: string) {
  return `debate_on_career_review_${userId}`;
}

/** Builds a SavedMatchRecord with normalized 3-dimension skill metrics for growth charts */
export function buildSavedMatchRecord(params: {
  id?: string;
  topic: TopicItem;
  theme: ArenaThemeId;
  lengthMode: SpeechLengthMode;
  audioMode: AudioMode;
  playerSide: Side;
  participants: MatchParticipant[];
  history: SpeechTurn[];
  report: FinalReport;
}): SavedMatchRecord {
  const {
    id,
    topic,
    theme,
    lengthMode,
    audioMode,
    playerSide,
    participants,
    history,
    report,
  } = params;

  const playerTurns = history.filter((h) => h.speakerId === 'player');
  const playerSwings = playerTurns.map((h) =>
    playerSide === 'pro' ? h.voteDeltaPro : -h.voteDeltaPro
  );
  const playerTotalSwing = playerSwings.reduce((acc, v) => acc + v, 0);
  const playerTurnsCount = playerTurns.length;
  const avgTurnSwing =
    playerTurnsCount > 0 ? Number((playerTotalSwing / playerTurnsCount).toFixed(1)) : 0;
  const cracksInflicted = playerTurns.filter((h) => Boolean(h.crackedTargetId)).length;

  const getScores = (h: SpeechTurn) => {
    if (h.scores) return h.scores;
    const swing = playerSide === 'pro' ? h.voteDeltaPro : -h.voteDeltaPro;
    return {
      clash: Math.max(-2, Math.min(4, Math.round(swing * 0.35))),
      logic: Math.max(-1, Math.min(4, Math.round(swing * 0.35))),
      impact: Math.max(0, Math.min(3, Math.round(swing * 0.25))),
    };
  };

  const scoreList = playerTurns.map(getScores);
  const avgClash =
    scoreList.length > 0
      ? Number((scoreList.reduce((a, s) => a + s.clash, 0) / scoreList.length).toFixed(2))
      : 0;
  const avgLogic =
    scoreList.length > 0
      ? Number((scoreList.reduce((a, s) => a + s.logic, 0) / scoreList.length).toFixed(2))
      : 0;
  const avgImpact =
    scoreList.length > 0
      ? Number((scoreList.reduce((a, s) => a + s.impact, 0) / scoreList.length).toFixed(2))
      : 0;

  const clashNorm = ((avgClash + 3) / 7) * 38;
  const logicNorm = ((avgLogic + 2) / 6) * 38;
  const impactNorm = (avgImpact / 3) * 24;
  const compositeScore = Math.max(
    12,
    Math.min(100, Math.round(clashNorm + logicNorm + impactNorm + (report.playerIsMvp ? 6 : 0)))
  );

  return {
    id: id || `match-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    createdAt: Date.now(),
    topic,
    theme,
    lengthMode,
    audioMode,
    playerSide,
    participants,
    history,
    report,
    metrics: {
      won: report.winnerSide === playerSide,
      draw: report.winnerSide === 'draw',
      isMvp: report.playerIsMvp,
      playerTotalSwing,
      playerTurnsCount,
      avgTurnSwing,
      cracksInflicted,
      avgClash,
      avgLogic,
      avgImpact,
      compositeScore,
    },
  };
}

function readLocalMatches(userId: string): SavedMatchRecord[] {
  try {
    const raw = localStorage.getItem(matchesCacheKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as SavedMatchRecord[]) : [];
  } catch {
    return [];
  }
}

function writeLocalMatches(userId: string, records: SavedMatchRecord[]) {
  try {
    localStorage.setItem(matchesCacheKey(userId), JSON.stringify(records.slice(0, 150)));
  } catch {
    // ignore storage quota
  }
}

/** Loads ONLY the currently logged-in user's matches from backend (/api/matches) */
export async function fetchMatchHistory(userId: string): Promise<SavedMatchRecord[]> {
  try {
    const res = await fetch('/api/matches', { credentials: 'same-origin' });
    if (res.ok) {
      const data = (await res.json()) as { records?: SavedMatchRecord[] };
      const remote = Array.isArray(data.records) ? data.records : [];
      const sorted = remote.sort((a, b) => b.createdAt - a.createdAt);
      writeLocalMatches(userId, sorted);
      return sorted;
    }
  } catch {
    // fallback to this user's namespaced local cache
  }
  return readLocalMatches(userId).sort((a, b) => b.createdAt - a.createdAt);
}

/** Persists a newly completed match strictly into the current user's isolated store */
export async function saveMatchRecord(
  userId: string,
  record: SavedMatchRecord
): Promise<SavedMatchRecord[]> {
  const local = readLocalMatches(userId).filter((r) => r.id !== record.id);
  const nextLocal = [record, ...local].sort((a, b) => b.createdAt - a.createdAt);
  writeLocalMatches(userId, nextLocal);

  try {
    await fetch('/api/matches', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(record),
    });
  } catch {
    // local cache for this userId already updated
  }
  return nextLocal;
}

export async function deleteMatchRecord(
  userId: string,
  id: string
): Promise<SavedMatchRecord[]> {
  const nextLocal = readLocalMatches(userId).filter((r) => r.id !== id);
  writeLocalMatches(userId, nextLocal);
  try {
    await fetch(`/api/matches?id=${encodeURIComponent(id)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    });
  } catch {
    // ignore
  }
  return nextLocal;
}

export async function fetchCareerReview(userId: string): Promise<CareerAiReview | null> {
  try {
    const res = await fetch('/api/career-review', { credentials: 'same-origin' });
    if (res.ok) {
      const data = (await res.json()) as { review?: CareerAiReview | null };
      if (data.review) {
        try {
          localStorage.setItem(reviewCacheKey(userId), JSON.stringify(data.review));
        } catch {
          // ignore
        }
        return data.review;
      }
      return null;
    }
  } catch {
    // fallback to namespaced cache
  }
  try {
    const raw = localStorage.getItem(reviewCacheKey(userId));
    return raw ? (JSON.parse(raw) as CareerAiReview) : null;
  } catch {
    return null;
  }
}

export async function saveCareerReview(userId: string, review: CareerAiReview): Promise<void> {
  try {
    localStorage.setItem(reviewCacheKey(userId), JSON.stringify(review));
  } catch {
    // ignore
  }
  try {
    await fetch('/api/career-review', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(review),
    });
  } catch {
    // ignore
  }
}
