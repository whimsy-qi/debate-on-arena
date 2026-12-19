import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ShieldAlert,
  Shuffle,
  SkipForward,
  Sparkles,
  Square,
  Swords,
  Volume2,
  Wand2,
} from 'lucide-react';
import { AI_AGENTS, AGENT_MAP } from '../data/agents';
import { ARENA_THEMES, ARENA_THEME_LIST } from '../data/themes';
import { extractCustomTopic } from '../services/llm';
import { drawRandomTopic, type DrawCategory } from '../services/topicsApi';
import { soundEngine } from '../utils/sound';
import { voicePreviewPlayer } from '../utils/voicePreview';
import { VenueMiniPreview } from './VenueIllustrations';
import type {
  AgentId,
  AgentProfile,
  ApiConfig,
  ArenaThemeId,
  AudioMode,
  Side,
  SpeechLengthMode,
  TopicItem,
} from '../types/debate';

type LobbyStep = 1 | 2 | 3 | 4;
type TopicTab = DrawCategory | 'custom';

interface LobbyViewProps {
  theme: ArenaThemeId;
  onThemeChange: (theme: ArenaThemeId) => void;
  lengthMode: SpeechLengthMode;
  onLengthModeChange: (mode: SpeechLengthMode) => void;
  audioMode: AudioMode;
  onAudioModeChange: (mode: AudioMode) => void;
  apiConfig: ApiConfig;
  step: LobbyStep;
  onStepChange: (next: LobbyStep) => void;
  onStartMatch: (payload: {
    topic: TopicItem;
    playerSide: Side;
    teammateId: AgentId;
    opponentIds: [AgentId, AgentId];
  }) => void;
}

export function LobbyView({
  theme,
  onThemeChange,
  lengthMode,
  onLengthModeChange,
  audioMode,
  onAudioModeChange,
  apiConfig,
  step,
  onStepChange,
  onStartMatch,
}: LobbyViewProps) {
  const [tab, setTab] = useState<TopicTab>('all');
  const [currentCard, setCurrentCard] = useState<TopicItem | null>(null);
  const [nextCard, setNextCard] = useState<TopicItem | null>(null);
  const [poolTotal, setPoolTotal] = useState(100);
  const [loadingDeck, setLoadingDeck] = useState(true);
  const [selectedTopic, setSelectedTopic] = useState<TopicItem | null>(null);

  // Swipe / Drag gesture state
  const [dragX, setDragX] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const [isFlyingOut, setIsFlyingOut] = useState(false);
  const pointerStartRef = useRef<{ x: number; y: number; time: number } | null>(null);
  const seenIdsRef = useRef<Record<DrawCategory, string[]>>({
    all: [],
    philosophy: [],
    life: [],
  });

  // Step 2 & 3: Side & 10-Debater Roster with Pop-Out Voice Card
  const [playerSide, setPlayerSide] = useState<Side>('pro');
  const [teammateId, setTeammateId] = useState<AgentId>('zhan-qinglan');
  const [opponentIds, setOpponentIds] = useState<[AgentId, AgentId]>([
    'huang-zhiyan',
    'zhou-xuanyi',
  ]);
  const [focusedAgentId, setFocusedAgentId] = useState<AgentId>('zhan-qinglan');
  const [playingVoiceId, setPlayingVoiceId] = useState<AgentId | null>(null);

  // Custom topic court
  const [customRaw, setCustomRaw] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [customError, setCustomError] = useState<string | null>(null);

  // Stop voice preview whenever leaving Step 3 or unmounting
  useEffect(() => {
    if (step !== 3) {
      voicePreviewPlayer.stop();
      setPlayingVoiceId(null);
    }
    return () => {
      voicePreviewPlayer.stop();
    };
  }, [step]);

  const playAgentVoice = useCallback((agent: AgentProfile) => {
    voicePreviewPlayer.play(agent.voiceIntroUrl, {
      onStart: () => setPlayingVoiceId(agent.id),
      onEnd: () => setPlayingVoiceId((curr) => (curr === agent.id ? null : curr)),
      onError: () => setPlayingVoiceId((curr) => (curr === agent.id ? null : curr)),
    });
  }, []);

  const handleFocusAvatar = (agent: AgentProfile) => {
    setFocusedAgentId(agent.id);
    playAgentVoice(agent);
  };

  const handleTogglePlayFocused = (agent: AgentProfile) => {
    if (playingVoiceId === agent.id) {
      voicePreviewPlayer.stop();
      setPlayingVoiceId(null);
      return;
    }
    playAgentVoice(agent);
  };

  const loadDeckForCategory = useCallback(async (cat: DrawCategory) => {
    setLoadingDeck(true);
    try {
      const seen = seenIdsRef.current[cat];
      const first = await drawRandomTopic(cat, seen);
      const nextSeen = first.cycled ? [first.topic.id] : [...seen, first.topic.id];
      const second = await drawRandomTopic(cat, nextSeen);
      seenIdsRef.current[cat] = second.cycled
        ? [first.topic.id, second.topic.id]
        : [...nextSeen, second.topic.id];

      setCurrentCard(first.topic);
      setNextCard(second.topic);
      setPoolTotal(first.total);
    } finally {
      setLoadingDeck(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'custom') return;
    loadDeckForCategory(tab);
  }, [tab, loadDeckForCategory]);

  const triggerSkipLeft = useCallback(() => {
    if (isFlyingOut || !currentCard || tab === 'custom') return;
    soundEngine.playCard();
    setIsFlyingOut(true);
    setIsDragging(false);
    setDragX(-520);

    const activeCat = tab;
    const promoted = nextCard;

    setTimeout(async () => {
      setDragX(0);
      setIsFlyingOut(false);
      if (promoted) {
        setCurrentCard(promoted);
        const res = await drawRandomTopic(activeCat, seenIdsRef.current[activeCat]);
        seenIdsRef.current[activeCat] = res.cycled
          ? [promoted.id, res.topic.id]
          : [...seenIdsRef.current[activeCat], res.topic.id];
        setNextCard(res.topic);
        setPoolTotal(res.total);
      } else {
        await loadDeckForCategory(activeCat);
      }
    }, 220);
  }, [currentCard, isFlyingOut, loadDeckForCategory, nextCard, tab]);

  const handlePickCurrentCard = useCallback(() => {
    if (!currentCard || isFlyingOut) return;
    soundEngine.playGavel();
    setSelectedTopic(currentCard);
    onStepChange(2);
  }, [currentCard, isFlyingOut, onStepChange]);

  useEffect(() => {
    if (step !== 1 || tab === 'custom') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        triggerSkipLeft();
      } else if (e.key === 'Enter' && currentCard) {
        e.preventDefault();
        handlePickCurrentCard();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [step, tab, triggerSkipLeft, handlePickCurrentCard, currentCard]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isFlyingOut) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerStartRef.current = { x: e.clientX, y: e.clientY, time: Date.now() };
    setIsDragging(true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDragging || !pointerStartRef.current || isFlyingOut) return;
    const dx = e.clientX - pointerStartRef.current.x;
    setDragX(dx < 0 ? dx : dx * 0.22);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointerStartRef.current || isFlyingOut) return;
    const dx = e.clientX - pointerStartRef.current.x;
    const dy = e.clientY - pointerStartRef.current.y;
    const elapsed = Math.max(1, Date.now() - pointerStartRef.current.time);
    const velocity = dx / elapsed;

    pointerStartRef.current = null;
    setIsDragging(false);

    if (Math.hypot(dx, dy) < 10) {
      setDragX(0);
      handlePickCurrentCard();
      return;
    }

    if (dx < -80 || (dx < -36 && velocity < -0.42)) {
      triggerSkipLeft();
      return;
    }

    setDragX(0);
  };

  const handleExtractCustom = async () => {
    if (!customRaw.trim()) return;
    setExtracting(true);
    setCustomError(null);
    try {
      const topic = await extractCustomTopic(customRaw, apiConfig);
      setSelectedTopic(topic);
      onThemeChange(topic.recommendedTheme);
      soundEngine.playGavel();
      onStepChange(2);
    } catch (err) {
      setCustomError(err instanceof Error ? err.message : '提炼辩题失败');
    } finally {
      setExtracting(false);
    }
  };

  const handleChooseSide = (side: Side) => {
    soundEngine.playCard();
    setPlayerSide(side);
    onStepChange(3);
  };

  const handleSelectTeammate = (agentId: AgentId) => {
    if (agentId === teammateId) return;
    if (opponentIds.includes(agentId)) {
      const nextOpps = opponentIds.map((id) =>
        id === agentId ? teammateId : id
      ) as [AgentId, AgentId];
      setTeammateId(agentId);
      setOpponentIds(nextOpps);
      return;
    }
    setTeammateId(agentId);
  };

  const handleSelectOpponent = (agentId: AgentId) => {
    if (agentId === teammateId) return;
    if (opponentIds.includes(agentId)) {
      const bench = AI_AGENTS.find(
        (a) => a.id !== teammateId && !opponentIds.includes(a.id)
      );
      if (!bench) return;
      const next = opponentIds.map((id) =>
        id === agentId ? bench.id : id
      ) as [AgentId, AgentId];
      setOpponentIds(next);
    } else {
      setOpponentIds([opponentIds[1], agentId]);
    }
  };

  const handleRandomizeLineup = () => {
    const shuffled = [...AI_AGENTS]
      .sort(() => Math.random() - 0.5)
      .map((a) => a.id);
    setTeammateId(shuffled[0]);
    setOpponentIds([shuffled[1], shuffled[2]]);
    const lead = AGENT_MAP[shuffled[0]];
    setFocusedAgentId(lead.id);
    playAgentVoice(lead);
  };

  const activeTopic = selectedTopic ?? currentCard;
  const activeThemeMeta = ARENA_THEMES[theme];
  const isLight = theme === 'roundtable';
  const teammate = AGENT_MAP[teammateId];
  const opp1 = AGENT_MAP[opponentIds[0]];
  const opp2 = AGENT_MAP[opponentIds[1]];
  const focusedAgent = AGENT_MAP[focusedAgentId];

  const skipStampOpacity = Math.min(1, Math.max(0, (-dragX - 24) / 90));

  /* ==================================================================
     STEP 1: SINGLE RANDOM TOPIC CARD (Left-Swipe Skip / Click Pick)
     ================================================================== */
  if (step === 1) {
    return (
      <main className="mx-auto flex min-h-[calc(100vh-64px)] max-w-2xl flex-col items-center justify-center px-4 py-8">
        <div className="mb-8 flex flex-wrap items-center justify-center gap-2">
          {(
            [
              ['all', '全部辩题'],
              ['philosophy', '思辨烧脑'],
              ['life', '生活热搜'],
              ['custom', '⚡ 自由开庭'],
            ] as const
          ).map(([key, label]) => {
            const active = tab === key;
            return (
              <button
                key={key}
                onClick={() => setTab(key)}
                className="arena-btn px-4 py-1.5 text-xs font-bold sm:text-sm cursor-pointer"
                style={{
                  backgroundColor: active
                    ? isLight
                      ? '#1A1A1A'
                      : 'var(--bg-elevated)'
                    : 'var(--bg-surface)',
                  borderColor: active
                    ? isLight
                      ? '#1A1A1A'
                      : 'var(--accent-gold)'
                    : 'var(--border-color)',
                  color: active ? '#ffffff' : 'var(--text-secondary)',
                }}
              >
                {label}
              </button>
            );
          })}
        </div>

        {tab === 'custom' ? (
          <div className="arena-card w-full max-w-lg p-6 sm:p-8">
            <div
              className="mb-2 text-xs font-black tracking-wider"
              style={{ color: 'var(--accent-gold)' }}
            >
              ⚡ 自由开庭
            </div>
            <h1 className="font-display text-xl font-black sm:text-2xl">
              把你的脑洞或吵架现场丢进来
            </h1>
            <p className="mt-1.5 text-xs" style={{ color: 'var(--text-secondary)' }}>
              输入任意问题，或粘贴一段生活争执，系统自动拆成正反双方立刻开辩。
            </p>

            <textarea
              rows={4}
              value={customRaw}
              onChange={(e) => setCustomRaw(e.target.value)}
              placeholder="例如：我和室友为了空调开 24 度还是 27 度吵翻了，到底该听怕冷的还是怕热的？"
              className="mt-5 w-full resize-none p-4 text-sm outline-none"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                border: 'var(--border-width) solid var(--border-color)',
                borderRadius: 'var(--radius-card)',
                color: 'var(--text-primary)',
              }}
            />

            {customError && (
              <p className="mt-2 text-xs font-semibold text-red-500">{customError}</p>
            )}

            <button
              onClick={handleExtractCustom}
              disabled={extracting || !customRaw.trim()}
              className="arena-btn mt-5 flex w-full items-center justify-center gap-2 py-3.5 font-display text-sm font-black cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: 'var(--accent-gold)',
                color: '#111111',
              }}
            >
              <Wand2 className="h-4 w-4" />
              {extracting ? '正在拆解正反立场...' : '拆解辩题，选择立场 →'}
            </button>
          </div>
        ) : (
          <div className="flex w-full max-w-lg flex-col items-center">
            <div className="relative h-[360px] w-full sm:h-[380px]">
              <div
                className="arena-card pointer-events-none absolute inset-0"
                style={{
                  transform: 'translateY(18px) scale(0.92)',
                  opacity: 0.25,
                }}
              />

              {nextCard && (
                <div
                  className="arena-card pointer-events-none absolute inset-0 flex flex-col justify-between p-6 sm:p-8"
                  style={{
                    transform: isFlyingOut
                      ? 'translateY(0px) scale(1)'
                      : 'translateY(10px) scale(0.96)',
                    opacity: isFlyingOut ? 0.95 : 0.55,
                    transition: 'transform 0.22s ease, opacity 0.22s ease',
                  }}
                >
                  <div className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                    {nextCard.category === 'philosophy' ? '思辨烧脑' : '生活热搜'}
                    {nextCard.sourceTag ? ` · ${nextCard.sourceTag}` : ''}
                  </div>
                  <div className="font-display text-xl font-black leading-snug opacity-50 sm:text-2xl">
                    {nextCard.title}
                  </div>
                  <div className="h-10" />
                </div>
              )}

              {loadingDeck || !currentCard ? (
                <div className="arena-card absolute inset-0 flex items-center justify-center">
                  <span className="text-sm font-bold" style={{ color: 'var(--text-muted)' }}>
                    正在从 100 道题库抽卡...
                  </span>
                </div>
              ) : (
                <div
                  onPointerDown={handlePointerDown}
                  onPointerMove={handlePointerMove}
                  onPointerUp={handlePointerUp}
                  onPointerCancel={() => {
                    pointerStartRef.current = null;
                    setIsDragging(false);
                    setDragX(0);
                  }}
                  className="arena-card absolute inset-0 flex cursor-pointer select-none touch-none flex-col justify-between p-6 sm:p-8"
                  style={{
                    transform: `translateX(${dragX}px) rotate(${dragX * 0.042}deg)`,
                    opacity: isFlyingOut ? 0 : 1,
                    transition: isDragging
                      ? 'none'
                      : 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease, box-shadow 0.2s ease',
                  }}
                >
                  {skipStampOpacity > 0.05 && (
                    <div
                      className="pointer-events-none absolute right-6 top-6 rounded border-2 px-3 py-1 font-display text-sm font-black tracking-widest"
                      style={{
                        opacity: skipStampOpacity,
                        borderColor: 'var(--pro-color)',
                        color: 'var(--pro-color)',
                        transform: 'rotate(10deg)',
                      }}
                    >
                      跳过 · NEXT
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className="px-2.5 py-0.5 text-[11px] font-black"
                        style={{
                          backgroundColor: 'var(--pro-soft)',
                          color: 'var(--pro-color)',
                          borderRadius: 'var(--radius-pill)',
                        }}
                      >
                        {currentCard.category === 'philosophy' ? '思辨烧脑' : '生活热搜'}
                      </span>
                      {currentCard.sourceTag && (
                        <span
                          className="px-2 py-0.5 text-[11px] font-bold"
                          style={{
                            backgroundColor: 'var(--bg-surface-2)',
                            color: 'var(--text-secondary)',
                            borderRadius: 'var(--radius-pill)',
                          }}
                        >
                          {currentCard.sourceTag}
                        </span>
                      )}
                    </div>

                    <span className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                      题库 {poolTotal} 题
                    </span>
                  </div>

                  <div className="my-auto py-4">
                    <h1 className="font-display text-2xl font-black leading-snug tracking-tight sm:text-[28px]">
                      {currentCard.title}
                    </h1>
                    <p className="mt-2.5 text-xs" style={{ color: 'var(--text-muted)' }}>
                      {currentCard.hook}
                    </p>
                  </div>

                  <div
                    className="space-y-1.5 pt-4 text-xs"
                    style={{ borderTop: '1px solid var(--border-color)' }}
                  >
                    <div className="flex items-baseline gap-2">
                      <span className="shrink-0 font-black" style={{ color: 'var(--pro-color)' }}>
                        正
                      </span>
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {currentCard.proStance}
                      </span>
                    </div>
                    <div className="flex items-baseline gap-2">
                      <span className="shrink-0 font-black" style={{ color: 'var(--con-color)' }}>
                        反
                      </span>
                      <span className="truncate" style={{ color: 'var(--text-secondary)' }}>
                        {currentCard.conStance}
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            <div className="mt-9 flex items-center gap-4 text-xs" style={{ color: 'var(--text-muted)' }}>
              <button
                onClick={triggerSkipLeft}
                className="inline-flex items-center gap-1 font-bold transition hover:opacity-100 cursor-pointer"
                style={{ color: 'var(--text-secondary)' }}
              >
                <SkipForward className="h-3.5 w-3.5" />
                左滑跳过（←）
              </button>
              <span className="opacity-40">·</span>
              <button
                onClick={handlePickCurrentCard}
                className="font-black cursor-pointer"
                style={{ color: 'var(--pro-color)' }}
              >
                点击卡片，立刻选定
              </button>
            </div>
          </div>
        )}
      </main>
    );
  }

  /* ==================================================================
     STEP 2: PICK YOUR STANCE ONLY (Click Pro or Con -> Instant Advance)
     ================================================================== */
  if (step === 2 && activeTopic) {
    return (
      <main className="mx-auto flex min-h-[calc(100vh-64px)] max-w-3xl flex-col justify-center px-4 py-8">
        <div className="mb-8 flex items-center justify-between">
          <button
            onClick={() => onStepChange(1)}
            className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ArrowLeft className="h-4 w-4" />
            返回重新抽题
          </button>
          <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
            你站哪一边？
          </span>
        </div>

        <div className="mb-8 text-center">
          <h1 className="font-display text-2xl font-black leading-snug sm:text-3xl">
            {activeTopic.title}
          </h1>
          <p className="mt-2 text-xs" style={{ color: 'var(--text-muted)' }}>
            点击下方立场卡片，立刻站队并挑选队友
          </p>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-[1fr_auto_1fr] sm:gap-5">
          <button
            onClick={() => handleChooseSide('pro')}
            className="arena-card group flex min-h-[210px] flex-col justify-between p-6 text-left transition-all duration-200 hover:-translate-y-1 cursor-pointer"
            style={{ borderColor: 'var(--pro-border)' }}
          >
            <div>
              <span
                className="inline-block px-2.5 py-0.5 text-xs font-black text-white"
                style={{
                  backgroundColor: 'var(--pro-color)',
                  borderRadius: 'var(--radius-pill)',
                }}
              >
                正方立场
              </span>
              <p className="mt-4 font-display text-lg font-black leading-relaxed">
                {activeTopic.proStance}
              </p>
            </div>
            <div
              className="mt-6 flex items-center justify-between pt-3 text-xs font-black"
              style={{
                color: 'var(--pro-color)',
                borderTop: '1px solid var(--border-color)',
              }}
            >
              <span>我站正方</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </div>
          </button>

          <div className="hidden items-center justify-center sm:flex">
            <div
              className="flex h-11 w-11 items-center justify-center rounded-full font-display text-xs font-black tracking-widest"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                border: 'var(--border-width) solid var(--border-color)',
                color: 'var(--accent-gold)',
              }}
            >
              VS
            </div>
          </div>

          <button
            onClick={() => handleChooseSide('con')}
            className="arena-card group flex min-h-[210px] flex-col justify-between p-6 text-left transition-all duration-200 hover:-translate-y-1 cursor-pointer"
            style={{ borderColor: 'var(--con-border)' }}
          >
            <div>
              <span
                className="inline-block px-2.5 py-0.5 text-xs font-black text-white"
                style={{
                  backgroundColor: 'var(--con-color)',
                  borderRadius: 'var(--radius-pill)',
                }}
              >
                反方立场
              </span>
              <p className="mt-4 font-display text-lg font-black leading-relaxed">
                {activeTopic.conStance}
              </p>
            </div>
            <div
              className="mt-6 flex items-center justify-between pt-3 text-xs font-black"
              style={{
                color: 'var(--con-color)',
                borderTop: '1px solid var(--border-color)',
              }}
            >
              <span>我站反方</span>
              <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
            </div>
          </button>
        </div>
      </main>
    );
  }

  /* ==================================================================
     STEP 3: SKETCH-FAITHFUL AVATAR PICKER + POP-OUT VOICE SLOGAN CARD
     (Click any circular avatar -> pops tall pointer card + auto plays voice!)
     ================================================================== */
  if (step === 3 && activeTopic) {
    const myColor = playerSide === 'pro' ? 'var(--pro-color)' : 'var(--con-color)';
    const oppColor = playerSide === 'pro' ? 'var(--con-color)' : 'var(--pro-color)';
    const focusedIsTeammate = focusedAgent.id === teammateId;
    const focusedIsOpponent = opponentIds.includes(focusedAgent.id);
    const isPlayingFocused = playingVoiceId === focusedAgent.id;

    return (
      <main className="mx-auto flex min-h-[calc(100vh-64px)] max-w-4xl flex-col justify-between px-4 pb-8 pt-5">
        {/* Top Row: Back + Length Toggle + Randomize */}
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <button
            onClick={() => onStepChange(2)}
            className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
            style={{ color: 'var(--text-secondary)' }}
          >
            <ArrowLeft className="h-4 w-4" />
            返回重选立场
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <div
              className="inline-flex p-0.5 text-[11px] font-bold"
              style={{
                backgroundColor: 'var(--bg-surface)',
                border: '1px solid var(--border-color)',
                borderRadius: 'var(--radius-pill)',
              }}
            >
              <button
                onClick={() => onLengthModeChange('deep')}
                className="px-2.5 py-1 transition cursor-pointer"
                style={{
                  backgroundColor: lengthMode === 'deep' ? 'var(--accent-gold)' : 'transparent',
                  color: lengthMode === 'deep' ? '#111111' : 'var(--text-secondary)',
                  borderRadius: 'var(--radius-pill)',
                }}
              >
                🎙️ 深度长演说
              </button>
              <button
                onClick={() => onLengthModeChange('fast')}
                className="px-2.5 py-1 transition cursor-pointer"
                style={{
                  backgroundColor: lengthMode === 'fast' ? 'var(--accent-gold)' : 'transparent',
                  color: lengthMode === 'fast' ? '#111111' : 'var(--text-secondary)',
                  borderRadius: 'var(--radius-pill)',
                }}
              >
                ⚡ 快节奏
              </button>
            </div>

            <button
              onClick={handleRandomizeLineup}
              className="arena-btn flex items-center gap-1 px-3 py-1.5 text-xs font-bold cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface)',
                color: 'var(--text-secondary)',
              }}
            >
              <Shuffle className="h-3.5 w-3.5" />
              随机阵容
            </button>
          </div>
        </div>

        {/* 10 Circular Cartoon Avatars Roster (Clean, zero text wall!) */}
        <section className="mb-5">
          <div className="mb-3 text-center text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
            点击任意辩手头像，听他的金句并弹出介绍卡（选 1 位队友 + 2 位对手）
          </div>
          <div className="mx-auto grid max-w-2xl grid-cols-5 gap-3 sm:gap-4">
            {AI_AGENTS.map((agent) => {
              const isFocused = agent.id === focusedAgentId;
              const isTm = agent.id === teammateId;
              const isOpp = opponentIds.includes(agent.id);
              const ringColor = isTm
                ? myColor
                : isOpp
                  ? oppColor
                  : isFocused
                    ? agent.accentColor
                    : 'var(--border-color)';

              return (
                <button
                  key={agent.id}
                  type="button"
                  onClick={() => handleFocusAvatar(agent)}
                  className="group flex flex-col items-center gap-1.5 focus:outline-none cursor-pointer"
                >
                  <div
                    className={`relative h-14 w-14 overflow-hidden rounded-full transition-all duration-200 sm:h-16 sm:w-16 ${
                      isFocused
                        ? 'scale-110 shadow-xl'
                        : 'opacity-80 group-hover:scale-105 group-hover:opacity-100'
                    }`}
                    style={{
                      border: `${isFocused || isTm || isOpp ? '3px' : '2px'} solid ${ringColor}`,
                      boxShadow: isFocused ? `0 0 20px ${agent.accentColor}66` : undefined,
                      backgroundColor: 'var(--bg-surface-2)',
                    }}
                  >
                    <img
                      src={agent.avatarUrl}
                      alt={agent.name}
                      className="h-full w-full object-cover"
                    />
                    {isTm && (
                      <span
                        className="absolute inset-x-0 bottom-0 py-0.5 text-center text-[9px] font-black text-white"
                        style={{ backgroundColor: myColor }}
                      >
                        ★ 队友
                      </span>
                    )}
                    {isOpp && (
                      <span
                        className="absolute inset-x-0 bottom-0 py-0.5 text-center text-[9px] font-black text-white"
                        style={{ backgroundColor: oppColor }}
                      >
                        ⚔ 对手
                      </span>
                    )}
                  </div>
                  <span
                    className="font-display text-xs font-black"
                    style={{
                      color: isFocused ? 'var(--text-primary)' : 'var(--text-secondary)',
                    }}
                  >
                    {agent.name}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* SKETCH-FAITHFUL POP-OUT VOICE CARD:
            Circular Portrait on Top + Upward Pointer `^` + Vertical Slogan & Profile Card! */}
        <section className="mx-auto my-auto flex w-full max-w-md flex-col items-center py-2">
          {/* Enlarged Circular Avatar Floating Above Card (Matching Sketch `O`) */}
          <button
            type="button"
            onClick={() => handleTogglePlayFocused(focusedAgent)}
            className="relative z-10 h-24 w-24 overflow-hidden rounded-full shadow-2xl transition-transform hover:scale-105 cursor-pointer"
            style={{
              border: `3.5px solid ${focusedAgent.accentColor}`,
              boxShadow: isPlayingFocused
                ? `0 0 0 6px ${focusedAgent.accentColor}30, 0 12px 30px rgba(0,0,0,0.45)`
                : '0 10px 26px rgba(0,0,0,0.35)',
              backgroundColor: 'var(--bg-surface)',
            }}
            title="点击重播 / 停止语音"
          >
            <img
              src={focusedAgent.avatarUrl}
              alt={focusedAgent.name}
              className="h-full w-full object-cover"
            />
          </button>

          {/* Popped-Out Vertical Card with Upward Pointer Arrow (`^`) */}
          <div
            key={focusedAgent.id}
            className="arena-card animate-card-pop relative mt-4 w-full px-6 pb-6 pt-5"
            style={{ borderColor: focusedAgent.accentColor }}
          >
            {/* Upward Speech Pointer Triangle pointing straight to the circular avatar */}
            <div
              className="absolute -top-[9px] left-1/2 h-4 w-4 -translate-x-1/2 rotate-45"
              style={{
                backgroundColor: isLight ? '#ffffff' : 'var(--bg-page)',
                borderLeft: `1.5px solid ${focusedAgent.accentColor}`,
                borderTop: `1.5px solid ${focusedAgent.accentColor}`,
              }}
            />

            {/* Header: Name + Archetype + Voice Waveform Control */}
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2">
                <h2 className="font-display text-xl font-black">{focusedAgent.name}</h2>
                <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                  「{focusedAgent.codename}」
                </span>
                <span
                  className="px-2 py-0.5 text-[10px] font-black"
                  style={{
                    backgroundColor: `${focusedAgent.accentColor}22`,
                    color: focusedAgent.accentColor,
                    borderRadius: 'var(--radius-pill)',
                  }}
                >
                  {focusedAgent.archetype}
                </span>
              </div>

              <button
                type="button"
                onClick={() => handleTogglePlayFocused(focusedAgent)}
                className="arena-btn inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-black cursor-pointer"
                style={{
                  backgroundColor: isPlayingFocused
                    ? focusedAgent.accentColor
                    : 'var(--bg-surface-2)',
                  color: isPlayingFocused ? '#111111' : 'var(--text-primary)',
                  borderColor: focusedAgent.accentColor,
                }}
              >
                {isPlayingFocused ? (
                  <>
                    <span className="inline-flex h-3 items-end gap-[2px]">
                      <span className="mic-bar-1 h-full w-[2.5px] rounded-full bg-current" />
                      <span className="mic-bar-2 h-full w-[2.5px] rounded-full bg-current" />
                      <span className="mic-bar-3 h-full w-[2.5px] rounded-full bg-current" />
                    </span>
                    <Square className="h-2.5 w-2.5 fill-current" />
                  </>
                ) : (
                  <>
                    <Volume2 className="h-3.5 w-3.5" />
                    重播金句
                  </>
                )}
              </button>
            </div>

            {/* Iconic Slogan Spoken Aloud */}
            <div
              className="mb-4 px-4 py-3"
              style={{
                backgroundColor: `${focusedAgent.accentColor}14`,
                borderLeft: `3.5px solid ${focusedAgent.accentColor}`,
                borderRadius: 'var(--radius-card)',
              }}
            >
              <p className="font-display text-[15px] font-black leading-relaxed">
                “{focusedAgent.tagline}”
              </p>
            </div>

            {/* Signature Moves + Weakness */}
            <div className="mb-4 space-y-2 text-xs">
              <div
                className="flex items-center gap-1 font-black"
                style={{ color: 'var(--text-secondary)' }}
              >
                <Sparkles className="h-3.5 w-3.5" style={{ color: focusedAgent.accentColor }} />
                招牌打法
              </div>
              <ul className="space-y-1.5" style={{ color: 'var(--text-secondary)' }}>
                {focusedAgent.signatureMoves.map((m, i) => (
                  <li key={i} className="flex items-start gap-1.5 leading-snug">
                    <span style={{ color: focusedAgent.accentColor }}>•</span>
                    <span>{m}</span>
                  </li>
                ))}
              </ul>

              <div
                className="mt-2.5 flex items-start gap-1.5 pt-2.5 text-[11px]"
                style={{
                  borderTop: '1px dashed var(--border-color)',
                  color: 'var(--text-muted)',
                }}
              >
                <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                <span>破防死穴：{focusedAgent.weakness}</span>
              </div>
            </div>

            {/* Role Assignment Buttons Inside the Popped Card */}
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleSelectTeammate(focusedAgent.id)}
                className="arena-btn py-2.5 text-xs font-black cursor-pointer"
                style={{
                  backgroundColor: focusedIsTeammate ? myColor : 'var(--bg-surface-2)',
                  borderColor: myColor,
                  color: focusedIsTeammate ? '#ffffff' : 'var(--text-primary)',
                }}
              >
                {focusedIsTeammate ? '★ 已选为我的队友' : '★ 选为我的队友'}
              </button>

              <button
                type="button"
                disabled={focusedIsTeammate}
                onClick={() => handleSelectOpponent(focusedAgent.id)}
                className="arena-btn py-2.5 text-xs font-black cursor-pointer disabled:opacity-40"
                style={{
                  backgroundColor: focusedIsOpponent ? oppColor : 'var(--bg-surface-2)',
                  borderColor: oppColor,
                  color: focusedIsOpponent ? '#ffffff' : 'var(--text-primary)',
                }}
              >
                {focusedIsOpponent ? '⚔ 已是对面对手' : '⚔ 选为对面对手'}
              </button>
            </div>
          </div>
        </section>

        {/* Bottom Compact Lineup Confirmation Bar */}
        <div className="arena-card mt-5 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-black">
            <div className="flex items-center gap-1.5" style={{ color: myColor }}>
              <img
                src={teammate.avatarUrl}
                alt={teammate.name}
                className="h-7 w-7 rounded-full object-cover"
                style={{ border: `2px solid ${myColor}` }}
              />
              <span>你 + {teammate.name}</span>
            </div>
            <span style={{ color: 'var(--text-muted)' }}>VS</span>
            <div className="flex items-center gap-1.5" style={{ color: oppColor }}>
              <img
                src={opp1.avatarUrl}
                alt={opp1.name}
                className="h-7 w-7 rounded-full object-cover"
                style={{ border: `2px solid ${oppColor}` }}
              />
              <img
                src={opp2.avatarUrl}
                alt={opp2.name}
                className="-ml-2.5 h-7 w-7 rounded-full object-cover"
                style={{ border: `2px solid ${oppColor}` }}
              />
              <span>
                {opp1.name} + {opp2.name}
              </span>
            </div>
          </div>

          <button
            onClick={() => {
              voicePreviewPlayer.stop();
              onStepChange(4);
            }}
            className="arena-btn flex items-center gap-1.5 px-6 py-2.5 font-display text-sm font-black cursor-pointer"
            style={{
              backgroundColor: myColor,
              color: '#ffffff',
              boxShadow: 'var(--shadow-btn)',
            }}
          >
            选好了，挑赛场风格
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </main>
    );
  }

  /* ==================================================================
     STEP 4: PICK VENUE STYLE & LAUNCH
     ================================================================== */
  if (!activeTopic) return null;

  return (
    <main className="mx-auto flex min-h-[calc(100vh-64px)] max-w-4xl flex-col justify-center px-4 py-8">
      <div className="mb-6 flex items-center justify-between gap-3">
        <button
          onClick={() => onStepChange(3)}
          className="inline-flex items-center gap-1.5 text-xs font-bold cursor-pointer"
          style={{ color: 'var(--text-secondary)' }}
        >
          <ArrowLeft className="h-4 w-4" />
          返回调整阵容
        </button>
        <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
          最后一步 · 选赛场
        </span>
      </div>

      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-black sm:text-3xl">
            选一座你的辩论场馆
          </h1>
          <p className="mt-1 text-xs" style={{ color: 'var(--text-muted)' }}>
            {activeTopic.title} · {lengthMode === 'deep' ? '🎙️ 深度长演说模式' : '⚡ 快节奏模式'}
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs font-black">
          <span
            style={{
              color: playerSide === 'pro' ? 'var(--pro-color)' : 'var(--con-color)',
            }}
          >
            你 + {teammate.name}
          </span>
          <span style={{ color: 'var(--text-muted)' }}>VS</span>
          <span
            style={{
              color: playerSide === 'pro' ? 'var(--con-color)' : 'var(--pro-color)',
            }}
          >
            {opp1.name} + {opp2.name}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        {ARENA_THEME_LIST.map((t) => {
          const active = t.id === theme;
          const recommended = activeTopic.recommendedTheme === t.id;
          return (
            <button
              key={t.id}
              onClick={() => onThemeChange(t.id)}
              className="arena-card relative flex flex-col justify-between p-4 text-left transition cursor-pointer"
              style={{
                borderColor: active ? 'var(--pro-color)' : 'var(--border-color)',
                boxShadow: active ? '0 0 0 2px var(--pro-color)' : undefined,
                transform: active ? 'translateY(-3px)' : 'none',
              }}
            >
              <div>
                <VenueMiniPreview themeId={t.id} />

                <div className="mt-3 flex items-center justify-between gap-2">
                  <div className="font-display text-base font-black">{t.name}</div>
                  {recommended && (
                    <span
                      className="px-2 py-0.5 text-[10px] font-black"
                      style={{
                        backgroundColor: 'var(--accent-gold)',
                        color: '#111111',
                        borderRadius: '4px',
                      }}
                    >
                      本题推荐
                    </span>
                  )}
                </div>

                <div
                  className="mt-0.5 text-[11px] font-bold tracking-wider"
                  style={{ color: 'var(--text-muted)' }}
                >
                  {t.badge}
                </div>
                <p
                  className="mt-2 text-xs leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {t.description}
                </p>
              </div>

              <div
                className="mt-3 flex items-center justify-between pt-2.5 text-[11px] font-bold"
                style={{
                  borderTop: '1px dashed var(--border-color)',
                  color: active ? 'var(--pro-color)' : 'var(--text-muted)',
                }}
              >
                <span>适合：{t.bestFor}</span>
                {active && <Check className="h-4 w-4" />}
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-7 flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
        <div
          className="inline-flex self-start p-1 text-xs font-bold"
          style={{
            backgroundColor: 'var(--bg-surface)',
            border: '1px solid var(--border-color)',
            borderRadius: 'var(--radius-pill)',
          }}
        >
          <button
            onClick={() => onAudioModeChange('silent')}
            className="px-3.5 py-1.5 transition cursor-pointer"
            style={{
              backgroundColor: audioMode === 'silent' ? 'var(--accent-gold)' : 'transparent',
              color: audioMode === 'silent' ? '#111111' : 'var(--text-secondary)',
              borderRadius: 'var(--radius-pill)',
            }}
          >
            🔇 静音纯文字（手动翻页）
          </button>
          <button
            onClick={() => onAudioModeChange('mic')}
            className="px-3.5 py-1.5 transition cursor-pointer"
            style={{
              backgroundColor: audioMode === 'mic' ? 'var(--pro-color)' : 'transparent',
              color: audioMode === 'mic' ? '#ffffff' : 'var(--text-secondary)',
              borderRadius: 'var(--radius-pill)',
            }}
          >
            🎙️ 激情开麦（10 人实时语音）
          </button>
        </div>

        <button
          onClick={() =>
            onStartMatch({
              topic: activeTopic,
              playerSide,
              teammateId,
              opponentIds,
            })
          }
          className="arena-btn flex items-center justify-center gap-2 px-8 py-3.5 font-display text-base font-black cursor-pointer"
          style={{
            background:
              theme === 'parliament'
                ? 'linear-gradient(135deg, #D5B06C, #9A7230)'
                : 'linear-gradient(135deg, var(--pro-color), var(--con-color))',
            color: theme === 'parliament' ? '#120D0A' : '#ffffff',
            boxShadow: 'var(--shadow-btn)',
          }}
        >
          <Swords className="h-5 w-5" />
          {activeThemeMeta.startActionText}
        </button>
      </div>
    </main>
  );
}
