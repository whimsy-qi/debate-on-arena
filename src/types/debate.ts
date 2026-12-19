export type ArenaThemeId = 'studio' | 'roundtable' | 'parliament';

export type Side = 'pro' | 'con';

export type TopicCategory = 'philosophy' | 'life' | 'custom';

export type DebaterMood = 'calm' | 'confident' | 'cracked';

export type TacticalCardId = 'insight' | 'interrogate' | 'elevate';

export type ScreenMode = 'lobby' | 'arena' | 'report' | 'career';

export type SpeechLengthMode = 'deep' | 'fast';

export type AudioMode = 'silent' | 'mic';

export type AgentId =
  | 'zhan-qinglan'
  | 'pang-siying'
  | 'zhou-xuanyi'
  | 'huang-zhiyan'
  | 'chen-mingxuan'
  | 'xi-xiaohua'
  | 'xiong-zhao'
  | 'ma-weilan'
  | 'liang-qingyang'
  | 'zhang-zheyao';

export type AgentGroup = 'logic' | 'empathy' | 'sharp';

export interface ApiConfig {
  providerId: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  demoMode: boolean;
  // Volcengine Doubao Speech TTS (for 激情开麦 mode)
  ttsApiKey?: string;
  ttsAppId?: string;
  ttsAccessToken?: string;
  ttsResourceId?: string;
}

export interface TopicItem {
  id: string;
  title: string;
  proStance: string;
  conStance: string;
  category: TopicCategory;
  sourceTag?: string;
  hook: string;
  recommendedTheme: ArenaThemeId;
}

export interface AgentProfile {
  id: AgentId;
  name: string;
  codename: string;
  archetype: string;
  group: AgentGroup;
  summary: string;
  tagline: string;
  signatureMoves: [string, string, string];
  weakness: string;
  weaknessHint: string;
  accentColor: string;
  avatarUrl: string;
  voiceIntroUrl: string;
  voiceId: string;
  avatarEmoji: string;
  systemPrompt: string;
  crackedPrompt: string;
}

export interface MatchParticipant {
  id: string; // 'player' or AgentId
  name: string;
  codename: string;
  archetype: string;
  side: Side;
  seatLabel: string; // 正一 / 反一 / 正二 / 反二
  isHuman: boolean;
  mood: DebaterMood;
  crackedRoundsLeft: number;
  mvpVotes: number;
  agentProfile?: AgentProfile;
}

export interface SpeechTurn {
  id: string;
  round: number; // 1..4
  roundName: string;
  speakerId: string;
  speakerName: string;
  speakerSide: Side;
  seatLabel: string;
  content: string;
  targetId?: string;
  targetName?: string;
  cardUsed?: TacticalCardId;
  voteDeltaPro: number;
  proScoreAfter: number; // Out of 70 live audience votes
  scores?: { clash: number; logic: number; impact: number };
  breakdown?: string[];
  critTag?: string;
  critReason?: string;
  crackedTargetId?: string;
  crackedTargetName?: string;
  highlightQuote?: string;
  danmaku: string[];
}

export interface DanmakuBubble {
  id: string;
  text: string;
  side?: Side;
  lane: number;
}

export interface JudgeVerdict {
  judgeName: string;
  judgeTitle: string;
  judgeIcon: string;
  votedSide: Side;
  comment: string;
}

export interface FinalReport {
  winnerSide: Side | 'draw';
  initialProAudience: number; // Initial poll out of 70
  finalProAudience: number; // Final live audience out of 70
  finalConAudience: number;
  judgeProVotes: number; // 0, 10, 20, or 30
  judgeConVotes: number;
  finalProVotes: number; // Total out of 100
  finalConVotes: number;
  netSwingPro: number; // Audience swing vs initial baseline
  roundWinners: (Side | 'draw')[];
  mvpParticipantId: string;
  mvpName: string;
  mvpSide: Side;
  playerIsMvp: boolean;
  playerStyleTitle: string;
  playerBestQuote: string;
  tacticalTakeaway: string;
  judges: JudgeVerdict[];
  voteTimeline: { label: string; proVotes: number; speakerName: string }[];
}

export interface ImpactBanner {
  id: string;
  label: string;
  sublabel: string;
  tone: 'pro' | 'con' | 'crack' | 'card';
}

export interface SavedMatchRecord {
  id: string;
  createdAt: number;
  topic: TopicItem;
  theme: ArenaThemeId;
  lengthMode: SpeechLengthMode;
  audioMode: AudioMode;
  playerSide: Side;
  participants: MatchParticipant[];
  history: SpeechTurn[];
  report: FinalReport;
  metrics: {
    won: boolean;
    draw: boolean;
    isMvp: boolean;
    playerTotalSwing: number;
    playerTurnsCount: number;
    avgTurnSwing: number;
    cracksInflicted: number;
    avgClash: number; // -3..4
    avgLogic: number; // -2..4
    avgImpact: number; // 0..3
    compositeScore: number; // 0..100 normalized skill index for trend chart
  };
}

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  createdAt: number;
}

export interface CareerAiReview {
  generatedAt: number;
  matchCountAtGeneration: number;
  archetypeTitle: string;
  overallSummary: string;
  growthHighlights: string[];
  recurringWeaknesses: string[];
  nextTrainingPlan: string[];
}
