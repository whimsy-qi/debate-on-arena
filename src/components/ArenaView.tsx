import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronRight,
  Crosshair,
  Crown,
  Flag,
  History,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ARENA_THEMES } from '../data/themes';
import {
  AUDIENCE_POOL_TOTAL,
  estimateInitialProAudience,
  evaluateSpeechTurn,
  generateAgentSpeech,
  generateFinalReport,
  generateTacticalHint,
} from '../services/llm';
import { soundEngine } from '../utils/sound';
import {
  extractCompletedSentences,
  StreamingTtsPlayer,
  type TtsPlaybackPhase,
} from '../utils/ttsPlayer';
import { DebateHallScene } from './VenueIllustrations';
import type {
  ApiConfig,
  ArenaThemeId,
  AudioMode,
  FinalReport,
  ImpactBanner,
  MatchParticipant,
  Side,
  SpeechLengthMode,
  SpeechTurn,
  TacticalCardId,
  TopicItem,
} from '../types/debate';

const ROUND_NAMES: Record<number, { short: string; name: string }> = {
  1: { short: 'R1 立论', name: '第 1/4 轮 · 亮剑立论' },
  2: { short: 'R2 交锋', name: '第 2/4 轮 · 自由交锋' },
  3: { short: 'R3 拉锯', name: '第 3/4 轮 · 极限拉锯' },
  4: { short: 'R4 结辩 1.5x', name: '第 4/4 轮 · 终局结辩（1.5x）' },
};

interface ArenaViewProps {
  theme: ArenaThemeId;
  lengthMode: SpeechLengthMode;
  onLengthModeChange: (mode: SpeechLengthMode) => void;
  audioMode: AudioMode;
  onAudioModeChange: (mode: AudioMode) => void;
  topic: TopicItem;
  initialParticipants: MatchParticipant[];
  apiConfig: ApiConfig;
  onFinishReport: (
    report: FinalReport,
    participants: MatchParticipant[],
    history: SpeechTurn[]
  ) => void;
}

export function ArenaView({
  theme,
  lengthMode,
  onLengthModeChange,
  audioMode,
  onAudioModeChange,
  topic,
  initialParticipants,
  apiConfig,
  onFinishReport,
}: ArenaViewProps) {
  const initialProAudience = useMemo(() => estimateInitialProAudience(topic), [topic]);

  const [participants, setParticipants] = useState<MatchParticipant[]>(initialParticipants);
  const [proVotes, setProVotes] = useState(initialProAudience);
  const [prevProVotes, setPrevProVotes] = useState(initialProAudience);
  const [clashLedger, setClashLedger] = useState<string[]>([]);
  const [round, setRound] = useState(1);
  const [turnIndexInRound, setTurnIndexInRound] = useState(0);
  const [history, setHistory] = useState<SpeechTurn[]>([]);

  const [streamingSpeakerId, setStreamingSpeakerId] = useState<string | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [evaluatingSpeakerId, setEvaluatingSpeakerId] = useState<string | null>(null);
  const [awaitingManualNext, setAwaitingManualNext] = useState(false);
  const [isFinishing, setIsFinishing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Player controls
  const [playerInput, setPlayerInput] = useState('');
  const [selectedTargetId, setSelectedTargetId] = useState<string>('');
  const [usedCards, setUsedCards] = useState<Record<TacticalCardId, boolean>>({
    insight: false,
    interrogate: false,
    elevate: false,
  });
  const [activeCardThisTurn, setActiveCardThisTurn] = useState<TacticalCardId | null>(null);
  const [cardHint, setCardHint] = useState<{ title: string; tip: string; opener: string } | null>(
    null
  );
  const [loadingCard, setLoadingCard] = useState<TacticalCardId | null>(null);
  const [forcedInterrogation, setForcedInterrogation] = useState<{
    targetId: string;
    question: string;
  } | null>(null);

  // Visual effects
  const [impactBanner, setImpactBanner] = useState<ImpactBanner | null>(null);
  const [shakingSeatId, setShakingSeatId] = useState<string | null>(null);
  const [showTranscript, setShowTranscript] = useState(false);

  // Voice input & TTS playback
  const [listening, setListening] = useState(false);
  const [ttsPhase, setTtsPhase] = useState<TtsPlaybackPhase>('idle');
  const [ttsElapsedSec, setTtsElapsedSec] = useState(0);
  const [ttsWarning, setTtsWarning] = useState<string | null>(null);
  const ttsSpeaking = ttsPhase !== 'idle';
  const recognitionRef = useRef<unknown>(null);
  const ttsPlayerRef = useRef<StreamingTtsPlayer | null>(null);

  useEffect(() => {
    if (ttsPhase !== 'synthesizing') {
      setTtsElapsedSec(0);
      return;
    }
    setTtsElapsedSec(1);
    const id = window.setInterval(() => {
      setTtsElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [ttsPhase]);

  // Fresh refs for async flow
  const participantsRef = useRef(participants);
  participantsRef.current = participants;
  const historyRef = useRef(history);
  historyRef.current = history;
  const proVotesRef = useRef(proVotes);
  proVotesRef.current = proVotes;
  const clashLedgerRef = useRef(clashLedger);
  clashLedgerRef.current = clashLedger;
  const forcedRef = useRef(forcedInterrogation);
  forcedRef.current = forcedInterrogation;
  const lengthModeRef = useRef(lengthMode);
  lengthModeRef.current = lengthMode;
  const audioModeRef = useRef(audioMode);
  audioModeRef.current = audioMode;
  const pendingAdvanceRef = useRef<{
    nextTurns: SpeechTurn[];
    nextParticipants: MatchParticipant[];
    nextProVotes: number;
  } | null>(null);
  const matchEndedRef = useRef(false);
  const speechScrollRef = useRef<HTMLDivElement>(null);

  const player = useMemo(() => participants.find((p) => p.isHuman)!, [participants]);
  const opponents = useMemo(
    () => participants.filter((p) => p.side !== player.side),
    [participants, player.side]
  );

  // Speaking order per round: Pro1 -> Con1 -> Pro2 -> Con2
  const turnOrder = useMemo(() => {
    const proTeam = participants.filter((p) => p.side === 'pro');
    const conTeam = participants.filter((p) => p.side === 'con');
    return [proTeam[0], conTeam[0], proTeam[1], conTeam[1]].filter(Boolean);
  }, [participants]);

  const currentSpeaker = turnOrder[turnIndexInRound];
  const mostRecentTurn = history[history.length - 1];

  const isPlayerTurn =
    Boolean(currentSpeaker?.isHuman) &&
    !streamingSpeakerId &&
    !evaluatingSpeakerId &&
    !awaitingManualNext &&
    !isFinishing;

  // Who currently holds the camera zoom & center spotlight
  const focusedParticipant: MatchParticipant | undefined = streamingSpeakerId
    ? participants.find((p) => p.id === streamingSpeakerId)
    : evaluatingSpeakerId
      ? participants.find((p) => p.id === evaluatingSpeakerId)
      : awaitingManualNext && mostRecentTurn
        ? participants.find((p) => p.id === mostRecentTurn.speakerId)
        : currentSpeaker;

  const activeSide: Side | null = focusedParticipant?.side ?? null;

  // Smooth auto-scroll during streaming
  useEffect(() => {
    if (streamingSpeakerId && speechScrollRef.current) {
      speechScrollRef.current.scrollTop = speechScrollRef.current.scrollHeight;
    }
  }, [streamingText, streamingSpeakerId]);

  useEffect(() => {
    if (!selectedTargetId && opponents[0]) {
      setSelectedTargetId(opponents[0].id);
    }
  }, [opponents, selectedTargetId]);

  useEffect(() => {
    if (audioMode === 'mic') {
      soundEngine.playGavel();
    }
  }, []);

  const triggerBanner = (banner: Omit<ImpactBanner, 'id'>) => {
    const id = `${Date.now()}-${Math.random()}`;
    setImpactBanner({ ...banner, id });
    setTimeout(() => {
      setImpactBanner((curr) => (curr?.id === id ? null : curr));
    }, 2000);
  };

  const finishMatchNow = useCallback(
    async (
      finalTurns: SpeechTurn[],
      finalParticipants: MatchParticipant[],
      finalPro: number
    ) => {
      if (matchEndedRef.current) return;
      matchEndedRef.current = true;
      setIsFinishing(true);
      if (audioModeRef.current === 'mic') soundEngine.playVictory();
      try {
        const report = await generateFinalReport({
          topic,
          participants: finalParticipants,
          history: finalTurns,
          initialProAudience,
          finalProAudience: finalPro,
          config: apiConfig,
        });
        onFinishReport(report, finalParticipants, finalTurns);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : '生成战报失败');
        setIsFinishing(false);
        matchEndedRef.current = false;
      }
    },
    [apiConfig, onFinishReport, topic]
  );

  // Stop TTS immediately when leaving arena or switching back to silent mode
  useEffect(() => {
    if (audioMode === 'silent' && ttsPlayerRef.current) {
      ttsPlayerRef.current.stop();
      ttsPlayerRef.current = null;
      setTtsPhase('idle');
    }
  }, [audioMode]);

  useEffect(() => {
    return () => {
      ttsPlayerRef.current?.stop();
    };
  }, []);

  const commitAdvanceTurn = useCallback(async () => {
    ttsPlayerRef.current?.stop();
    ttsPlayerRef.current = null;
    setTtsPhase('idle');
    const pending = pendingAdvanceRef.current;
    if (!pending) return;
    pendingAdvanceRef.current = null;
    setAwaitingManualNext(false);

    if (turnIndexInRound < 3) {
      setTurnIndexInRound((i) => i + 1);
      return;
    }
    if (round < 4) {
      setRound((r) => r + 1);
      setTurnIndexInRound(0);
      return;
    }
    await finishMatchNow(
      pending.nextTurns,
      pending.nextParticipants,
      pending.nextProVotes
    );
  }, [finishMatchNow, round, turnIndexInRound]);

  const handleReplayCurrentSpeech = useCallback(() => {
    if (!mostRecentTurn) return;
    const speakerObj = participantsRef.current.find((p) => p.id === mostRecentTurn.speakerId);
    const voiceId = speakerObj?.agentProfile?.voiceId;
    if (!voiceId) return;

    if (ttsSpeaking) {
      ttsPlayerRef.current?.stop();
      ttsPlayerRef.current = null;
      setTtsPhase('idle');
      return;
    }

    ttsPlayerRef.current?.stop();
    setTtsWarning(null);
    const playerInstance = new StreamingTtsPlayer((phase, err) => {
      setTtsPhase(phase);
      if (err) setTtsWarning(err);
      else if (phase !== 'idle') setTtsWarning(null);
    });
    ttsPlayerRef.current = playerInstance;

    const { sentences, newSentLength } = extractCompletedSentences(mostRecentTurn.content, 0);
    for (const s of sentences) {
      playerInstance.enqueueSentence(s, voiceId, apiConfig);
    }
    const tail = mostRecentTurn.content.slice(newSentLength).trim();
    if (tail) {
      playerInstance.enqueueSentence(tail, voiceId, apiConfig);
    }
  }, [apiConfig, mostRecentTurn, ttsSpeaking]);

  // Spacebar shortcut to advance when user finishes reading!
  useEffect(() => {
    if (!awaitingManualNext) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'TEXTAREA' || tag === 'INPUT') return;
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        commitAdvanceTurn();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [awaitingManualNext, commitAdvanceTurn]);

  const applyTurnEvaluation = async (
    speaker: MatchParticipant,
    content: string,
    opts?: {
      target?: MatchParticipant;
      cardUsed?: TacticalCardId;
      wasForcedInterrogation?: boolean;
    }
  ) => {
    setEvaluatingSpeakerId(speaker.id);
    const evalRes = await evaluateSpeechTurn({
      topic,
      speaker,
      content,
      targetParticipant: opts?.target,
      participants: participantsRef.current,
      history: historyRef.current,
      clashLedger: clashLedgerRef.current,
      proAudienceVotes: proVotesRef.current,
      round,
      cardUsed: opts?.cardUsed,
      wasForcedInterrogation: opts?.wasForcedInterrogation,
      config: apiConfig,
    });

    const signedProDelta =
      speaker.side === 'pro'
        ? evalRes.voteDeltaForSpeakerSide
        : -evalRes.voteDeltaForSpeakerSide;

    const oldPro = proVotesRef.current;
    const newPro = Math.max(6, Math.min(AUDIENCE_POOL_TOTAL - 6, oldPro + signedProDelta));
    const actualAbsSwing = Math.abs(newPro - oldPro);
    const speakerContribution =
      speaker.side === 'pro' ? newPro - oldPro : oldPro - newPro;

    const crackedTarget = evalRes.crackedTargetId
      ? participantsRef.current.find((p) => p.id === evalRes.crackedTargetId)
      : undefined;

    const nextParticipants: MatchParticipant[] = participantsRef.current.map((p) => {
      let crackedLeft =
        p.id === speaker.id ? Math.max(0, p.crackedRoundsLeft - 1) : p.crackedRoundsLeft;
      let mood = p.mood;

      if (crackedTarget && p.id === crackedTarget.id) {
        crackedLeft = 1;
        mood = 'cracked';
      } else if (crackedLeft === 0) {
        mood = p.id === speaker.id && speakerContribution >= 7 ? 'confident' : 'calm';
      }

      return {
        ...p,
        crackedRoundsLeft: crackedLeft,
        mood,
        mvpVotes:
          p.id === speaker.id
            ? Math.max(0, p.mvpVotes + Math.max(0, speakerContribution))
            : p.mvpVotes,
      };
    });

    const newTurn: SpeechTurn = {
      id: `turn-${Date.now()}-${Math.random()}`,
      round,
      roundName: ROUND_NAMES[round].name,
      speakerId: speaker.id,
      speakerName: speaker.name,
      speakerSide: speaker.side,
      seatLabel: speaker.seatLabel,
      content,
      targetId: opts?.target?.id,
      targetName: opts?.target?.name,
      cardUsed: opts?.cardUsed,
      voteDeltaPro: newPro - oldPro,
      proScoreAfter: newPro,
      scores: evalRes.scores,
      breakdown: evalRes.breakdown,
      critTag: evalRes.critTag,
      critReason: evalRes.critReason,
      crackedTargetId: crackedTarget?.id,
      crackedTargetName: crackedTarget?.name,
      highlightQuote: evalRes.highlightQuote,
      danmaku: evalRes.danmaku,
    };

    const nextHistory = [...historyRef.current, newTurn];

    setPrevProVotes(oldPro);
    setProVotes(newPro);
    setClashLedger(evalRes.nextClashLedger);
    setParticipants(nextParticipants);
    setHistory(nextHistory);
    setEvaluatingSpeakerId(null);

    const themeMeta = ARENA_THEMES[theme];
    const playFx = audioModeRef.current === 'mic';
    if (crackedTarget) {
      if (playFx) soundEngine.playCrack();
      setShakingSeatId(crackedTarget.id);
      setTimeout(() => setShakingSeatId(null), 650);
      triggerBanner({
        label: `💥 ${crackedTarget.name} · ${themeMeta.crackVerb}`,
        sublabel: `${evalRes.critTag} · ${speaker.side === 'pro' ? '正方' : '反方'}暴涨 ${actualAbsSwing} 票`,
        tone: 'crack',
      });
    } else if (actualAbsSwing >= 7) {
      if (playFx) soundEngine.playVoteSwing(speaker.side === player.side);
      triggerBanner({
        label: `${evalRes.critTag} +${actualAbsSwing} 票`,
        sublabel: evalRes.critReason,
        tone: speaker.side,
      });
    } else if (playFx) {
      soundEngine.playVoteSwing(speaker.side === player.side);
    }

    // Store next state & WAIT for user to finish reading (never steal the text!)
    pendingAdvanceRef.current = {
      nextTurns: nextHistory,
      nextParticipants,
      nextProVotes: newPro,
    };
    setAwaitingManualNext(true);
  };

  // Auto-run AI speaker turns when turn index advances
  useEffect(() => {
    if (!currentSpeaker || currentSpeaker.isHuman || isFinishing || matchEndedRef.current) {
      return;
    }

    let cancelled = false;

    const runAiTurn = async () => {
      setErrorMsg(null);
      setTtsWarning(null);
      setStreamingSpeakerId(currentSpeaker.id);
      setStreamingText('');

      ttsPlayerRef.current?.stop();
      const useTts = audioModeRef.current === 'mic' && Boolean(currentSpeaker.agentProfile?.voiceId);
      const playerInstance = useTts
        ? new StreamingTtsPlayer((phase, err) => {
            if (!cancelled) {
              setTtsPhase(phase);
              if (err) setTtsWarning(err);
              else if (phase !== 'idle') setTtsWarning(null);
            }
          })
        : null;
      ttsPlayerRef.current = playerInstance;
      let sentLength = 0;

      const activeForced =
        forcedRef.current?.targetId === currentSpeaker.id
          ? forcedRef.current.question
          : undefined;
      if (activeForced) {
        setForcedInterrogation(null);
      }

      try {
        const fullText = await generateAgentSpeech(
          {
            topic,
            speaker: currentSpeaker,
            participants: participantsRef.current,
            history: historyRef.current,
            clashLedger: clashLedgerRef.current,
            proAudienceVotes: proVotesRef.current,
            round,
            roundName: ROUND_NAMES[round].name,
            lengthMode: lengthModeRef.current,
            forcedQuestion: activeForced,
            config: apiConfig,
          },
          (partial) => {
            if (cancelled) return;
            setStreamingText(partial);
            if (playerInstance && currentSpeaker.agentProfile?.voiceId) {
              const { sentences, newSentLength } = extractCompletedSentences(partial, sentLength);
              sentLength = newSentLength;
              for (const sentence of sentences) {
                playerInstance.enqueueSentence(
                  sentence,
                  currentSpeaker.agentProfile.voiceId,
                  apiConfig
                );
              }
            }
          }
        );

        if (cancelled) return;
        if (playerInstance && currentSpeaker.agentProfile?.voiceId) {
          const tail = fullText.slice(sentLength).trim();
          if (tail) {
            playerInstance.enqueueSentence(
              tail,
              currentSpeaker.agentProfile.voiceId,
              apiConfig
            );
          }
        }

        setStreamingSpeakerId(null);
        await applyTurnEvaluation(currentSpeaker, fullText, {
          wasForcedInterrogation: Boolean(activeForced),
        });
      } catch (err) {
        if (cancelled) return;
        playerInstance?.stop();
        setStreamingSpeakerId(null);
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'AI 发言请求暂时超时或网络波动，点击重试即可'
        );
      }
    };

    runAiTurn();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [round, turnIndexInRound]);

  const handlePlayerSubmit = async () => {
    const text = playerInput.trim();
    if (!text || !isPlayerTurn) return;

    const target = participants.find((p) => p.id === selectedTargetId);
    const usedCard = activeCardThisTurn ?? undefined;

    if (usedCard === 'interrogate' && target) {
      setForcedInterrogation({ targetId: target.id, question: text });
    }

    setPlayerInput('');
    setCardHint(null);
    setActiveCardThisTurn(null);
    setErrorMsg(null);

    try {
      await applyTurnEvaluation(player, text, { target, cardUsed: usedCard });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '裁判评定失败');
    }
  };

  const handleUseCard = async (cardId: TacticalCardId) => {
    if (!isPlayerTurn || usedCards[cardId] || loadingCard) return;
    if (audioMode === 'mic') soundEngine.playCard();
    setLoadingCard(cardId);
    setUsedCards((prev) => ({ ...prev, [cardId]: true }));
    setActiveCardThisTurn(cardId);

    const target = participants.find((p) => p.id === selectedTargetId);
    try {
      const hint = await generateTacticalHint({
        cardId,
        topic,
        playerSide: player.side,
        target,
        history,
        config: apiConfig,
      });
      setCardHint(hint);
    } finally {
      setLoadingCard(null);
    }
  };

  const handleToggleVoice = () => {
    const SpeechRec =
      (
        window as unknown as {
          SpeechRecognition?: new () => unknown;
          webkitSpeechRecognition?: new () => unknown;
        }
      ).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown })
        .webkitSpeechRecognition;

    if (!SpeechRec) {
      setErrorMsg('当前浏览器不支持原生语音转文字，请直接打字（推荐使用 Chrome/Edge）');
      return;
    }

    if (listening && recognitionRef.current) {
      (recognitionRef.current as { stop: () => void }).stop();
      setListening(false);
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const rec: any = new SpeechRec();
    rec.lang = 'zh-CN';
    rec.interimResults = false;
    rec.continuous = false;
    rec.onresult = (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => {
      const spoken = event.results?.[0]?.[0]?.transcript ?? '';
      if (spoken) {
        setPlayerInput((prev) => (prev ? `${prev}${spoken}` : spoken));
      }
    };
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recognitionRef.current = rec;
    setListening(true);
    rec.start();
  };

  const retryAiTurn = () => {
    setErrorMsg(null);
    if (!currentSpeaker || currentSpeaker.isHuman) return;
    setStreamingSpeakerId(currentSpeaker.id);
    setStreamingText('');
    generateAgentSpeech(
      {
        topic,
        speaker: currentSpeaker,
        participants: participantsRef.current,
        history: historyRef.current,
        clashLedger: clashLedgerRef.current,
        proAudienceVotes: proVotesRef.current,
        round,
        roundName: ROUND_NAMES[round].name,
        lengthMode: lengthModeRef.current,
        config: apiConfig,
      },
      (partial) => setStreamingText(partial)
    )
      .then((text) => {
        setStreamingSpeakerId(null);
        return applyTurnEvaluation(currentSpeaker, text);
      })
      .catch((err) => {
        setStreamingSpeakerId(null);
        setErrorMsg(err instanceof Error ? err.message : '重试失败');
      });
  };

  const conVotes = AUDIENCE_POOL_TOTAL - proVotes;
  const netSwingPro = proVotes - initialProAudience;
  const baselinePct = (initialProAudience / AUDIENCE_POOL_TOTAL) * 100;
  const proPct = (proVotes / AUDIENCE_POOL_TOTAL) * 100;
  const flippedMin = Math.min(prevProVotes, proVotes);
  const flippedMax = Math.max(prevProVotes, proVotes);
  const proSeats = participants.filter((p) => p.side === 'pro');
  const conSeats = participants.filter((p) => p.side === 'con');
  const isLight = theme === 'roundtable';

  const nextSpeakerPreview = useMemo(() => {
    if (turnIndexInRound < 3) return turnOrder[turnIndexInRound + 1];
    if (round < 4) return turnOrder[0];
    return null;
  }, [round, turnIndexInRound, turnOrder]);

  /** Renders one diagonal flank matching the user's hand-drawn sketch:
   *  Left:  two avatars along outer-left slope of `/` desk labeled 正
   *  Right: two avatars along outer-right slope of `\` desk labeled 反
   *  Active speaker smoothly zooms up to scale(1.25)!
   */
  const renderDiagonalFlank = (side: Side, seats: MatchParticipant[]) => {
    const isPro = side === 'pro';
    const sideColor = isPro ? 'var(--pro-color)' : 'var(--con-color)';
    const gradId = `deskGrad-${theme}-${side}`;

    const deskTopStart =
      theme === 'studio'
        ? isPro
          ? '#3D2A22'
          : '#1E2D3B'
        : theme === 'roundtable'
          ? '#FFFFFF'
          : '#3B2519';

    const deskTopEnd =
      theme === 'studio'
        ? isPro
          ? '#241813'
          : '#141D26'
        : theme === 'roundtable'
          ? '#F1EFEA'
          : '#1D110B';

    const deskRim =
      theme === 'parliament'
        ? '#D6B16C'
        : sideColor;

    return (
      <div className="relative mx-auto flex h-[300px] w-[210px] shrink-0 select-none items-center justify-center sm:h-[330px] sm:w-[230px]">
        {/* Architectural Beveled Diagonal Desk (`/` for Pro, `\` for Con) */}
        <svg
          viewBox="0 0 220 320"
          className="pointer-events-none absolute inset-0 h-full w-full drop-shadow-xl"
        >
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor={deskTopStart} />
              <stop offset="100%" stopColor={deskTopEnd} />
            </linearGradient>
          </defs>

          {isPro ? (
            <>
              {/* Soft cast shadow */}
              <polygon
                points="154,54 192,68 112,264 72,250"
                fill="#000000"
                fillOpacity={theme === 'roundtable' ? '0.1' : '0.35'}
              />
              {/* `/` Desk tabletop */}
              <polygon
                points="148,44 184,57 104,254 68,241"
                fill={`url(#${gradId})`}
                fillOpacity={theme === 'roundtable' ? '0.94' : '0.92'}
                stroke={deskRim}
                strokeOpacity="0.65"
                strokeWidth="1.5"
              />
              {/* Specular inner rim facing center */}
              <line
                x1="184"
                y1="57"
                x2="104"
                y2="254"
                stroke={sideColor}
                strokeWidth="3"
                strokeLinecap="round"
              />
              {/* Front thickness bevel */}
              <polygon
                points="68,241 104,254 104,264 68,251"
                fill={sideColor}
                fillOpacity="0.92"
              />
            </>
          ) : (
            <>
              <polygon
                points="66,54 28,68 108,264 148,250"
                fill="#000000"
                fillOpacity={theme === 'roundtable' ? '0.1' : '0.35'}
              />
              {/* `\` Desk tabletop */}
              <polygon
                points="72,44 36,57 116,254 152,241"
                fill={`url(#${gradId})`}
                fillOpacity={theme === 'roundtable' ? '0.94' : '0.92'}
                stroke={deskRim}
                strokeOpacity="0.65"
                strokeWidth="1.5"
              />
              {/* Specular inner rim facing center */}
              <line
                x1="36"
                y1="57"
                x2="116"
                y2="254"
                stroke={sideColor}
                strokeWidth="3"
                strokeLinecap="round"
              />
              {/* Front thickness bevel */}
              <polygon
                points="152,241 116,254 116,264 152,251"
                fill={sideColor}
                fillOpacity="0.92"
              />
            </>
          )}
        </svg>

        {/* Crisp Architectural Side Badge at Desk Foot */}
        <div
          className="pointer-events-none absolute bottom-1 rounded-full px-3 py-0.5 font-display text-[11px] font-black tracking-widest shadow-sm"
          style={{
            left: isPro ? '48px' : undefined,
            right: isPro ? undefined : '48px',
            backgroundColor: theme === 'roundtable' ? '#FFFFFF' : 'var(--bg-surface)',
            color: sideColor,
            border: `1px solid ${sideColor}`,
          }}
        >
          {isPro ? '正方 · PRO' : 'CON · 反方'}
        </div>

        {/* Two Debater Avatars placed along the outer diagonal edge of the desk */}
        {seats.map((p, idx) => {
          const isZoomed = focusedParticipant?.id === p.id;
          const isTarget =
            isPlayerTurn && p.side !== player.side && selectedTargetId === p.id;
          const isSelectableTarget = isPlayerTurn && p.side !== player.side;
          const isLocked = forcedInterrogation?.targetId === p.id;
          const isShaking = shakingSeatId === p.id;

          // Match exact diagonal stagger from user's hand-drawn sketch:
          // Pro (left): Seat 0 upper-inner, Seat 1 lower-outer
          // Con (right): Seat 0 upper-inner, Seat 1 lower-outer
          const posStyle = isPro
            ? idx === 0
              ? { top: '34px', left: '54px' }
              : { top: '148px', left: '10px' }
            : idx === 0
              ? { top: '34px', right: '54px' }
              : { top: '148px', right: '10px' };

          return (
            <div
              key={p.id}
              onClick={() => {
                if (isSelectableTarget) setSelectedTargetId(p.id);
              }}
              style={posStyle}
              className={`absolute flex flex-col items-center transition-all duration-300 ease-out ${
                isZoomed
                  ? 'z-30 scale-[1.26] opacity-100'
                  : 'z-10 scale-95 opacity-65 hover:opacity-95'
              } ${isShaking ? 'animate-crack' : ''} ${
                isSelectableTarget ? 'cursor-pointer' : ''
              }`}
            >
              {/* Avatar Circle */}
              <div
                className="relative h-14 w-14 overflow-hidden rounded-full transition-shadow duration-300"
                style={{
                  backgroundColor:
                    theme === 'roundtable' ? '#FFFFFF' : 'var(--bg-surface)',
                  border: `2.5px solid ${
                    isTarget
                      ? 'var(--accent-gold)'
                      : p.mood === 'cracked'
                        ? '#EF4444'
                        : isZoomed
                          ? sideColor
                          : 'var(--border-color)'
                  }`,
                  boxShadow: isZoomed
                    ? `0 0 0 4px ${isPro ? 'var(--pro-soft)' : 'var(--con-soft)'}, 0 12px 26px rgba(0,0,0,0.45)`
                    : '0 6px 14px rgba(0,0,0,0.28)',
                }}
              >
                {p.isHuman ? (
                  <div
                    className="flex h-full w-full items-center justify-center font-display text-base font-black text-white"
                    style={{
                      background: `linear-gradient(135deg, ${sideColor}, #111827)`,
                    }}
                  >
                    你
                  </div>
                ) : (
                  <img
                    src={p.agentProfile?.avatarUrl}
                    alt={p.name}
                    className={`h-full w-full object-cover ${
                      p.mood === 'cracked' ? 'brightness-75 saturate-150' : ''
                    }`}
                  />
                )}

                {p.mood === 'cracked' && (
                  <div className="absolute inset-0 flex items-center justify-center bg-red-600/40 text-lg">
                    🥵
                  </div>
                )}
              </div>

              {/* Compact Crisp Nameplate */}
              <div
                className="mt-1.5 flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-black shadow"
                style={{
                  backgroundColor: isZoomed
                    ? sideColor
                    : theme === 'roundtable'
                      ? '#FFFFFF'
                      : 'var(--bg-surface)',
                  color: isZoomed ? '#ffffff' : 'var(--text-primary)',
                  border: `1px solid ${isZoomed ? sideColor : 'var(--border-color)'}`,
                }}
              >
                <span>
                  {p.name}
                  {p.isHuman && '(你)'}
                </span>
                <span className="opacity-80">+{p.mvpVotes}</span>
              </div>

              {/* Minimal floating tag only when needed */}
              {(p.mood === 'cracked' || isLocked || isTarget) && (
                <div className="mt-1 flex gap-1">
                  {p.mood === 'cracked' && (
                    <span className="rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black text-white">
                      破防
                    </span>
                  )}
                  {isLocked && (
                    <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-black">
                      质询
                    </span>
                  )}
                  {isTarget && (
                    <span
                      className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-black"
                      style={{ backgroundColor: 'var(--accent-gold)', color: '#111111' }}
                    >
                      <Crosshair className="h-2.5 w-2.5" />
                      狙击
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  /* Determine single-focus speech content for center open stage */
  const centerSideColor =
    activeSide === 'pro' ? 'var(--pro-color)' : 'var(--con-color)';
  const showingStream = Boolean(streamingSpeakerId);
  const showingPlayerPrompt = isPlayerTurn;
  const showingEvaluatedTurn = !showingStream && !showingPlayerPrompt && Boolean(mostRecentTurn);

  return (
    <main className="relative mx-auto flex min-h-[calc(100vh-58px)] max-w-6xl flex-col justify-between gap-3 px-4 py-3">
      {/* Impact Slam Overlay (only on 破防 or huge swing) */}
      {impactBanner && (
        <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex justify-center px-4">
          <div
            key={impactBanner.id}
            className="animate-impact-slam px-6 py-2.5 text-center shadow-2xl"
            style={{
              backgroundColor:
                impactBanner.tone === 'crack'
                  ? '#DC2626'
                  : impactBanner.tone === 'pro'
                    ? 'var(--pro-color)'
                    : 'var(--con-color)',
              color: '#ffffff',
              borderRadius: 'var(--radius-card)',
            }}
          >
            <div className="font-display text-lg font-black sm:text-xl">
              {impactBanner.label}
            </div>
            <div className="text-xs font-bold opacity-90">{impactBanner.sublabel}</div>
          </div>
        </div>
      )}

      {/* ============================================================
          ZONE 1: TOP COMPACT [ 票型 ] BAR
         ============================================================ */}
      <section className="arena-card px-4 py-3">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <span
              className="shrink-0 px-2 py-0.5 text-[11px] font-black"
              style={{
                backgroundColor:
                  round === 4 ? 'var(--accent-gold)' : 'var(--bg-surface-2)',
                color: round === 4 ? '#111111' : 'var(--text-primary)',
                borderRadius: 'var(--radius-pill)',
              }}
            >
              {ROUND_NAMES[round].short}
            </span>
            <h1 className="truncate font-display text-sm font-black sm:text-base">
              {topic.title}
            </h1>
          </div>

          {/* Ultra-compact utility pills */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              onClick={() =>
                onAudioModeChange(audioMode === 'silent' ? 'mic' : 'silent')
              }
              className="arena-btn flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold cursor-pointer"
              style={{
                backgroundColor:
                  audioMode === 'mic' ? 'var(--pro-soft)' : 'var(--bg-surface-2)',
                borderColor:
                  audioMode === 'mic' ? 'var(--pro-color)' : 'var(--border-color)',
                color:
                  audioMode === 'mic' ? 'var(--pro-color)' : 'var(--text-primary)',
              }}
              title="切换静音纯文字 / 激情开麦语音模式"
            >
              {audioMode === 'mic' ? (
                <>
                  <Volume2 className="h-3.5 w-3.5" />
                  激情开麦
                </>
              ) : (
                <>
                  <VolumeX className="h-3.5 w-3.5" />
                  静音模式
                </>
              )}
            </button>

            <button
              onClick={() =>
                onLengthModeChange(lengthMode === 'deep' ? 'fast' : 'deep')
              }
              className="arena-btn px-2 py-1 text-[11px] font-bold cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                color: 'var(--text-secondary)',
              }}
            >
              {lengthMode === 'deep' ? '长演说' : '快节奏'}
            </button>

            {round >= 3 && !isFinishing && (
              <button
                onClick={() => finishMatchNow(history, participants, proVotes)}
                className="arena-btn flex items-center gap-1 px-2 py-1 text-[11px] font-bold cursor-pointer"
                style={{
                  backgroundColor: 'var(--bg-surface-2)',
                  color: 'var(--text-secondary)',
                }}
              >
                <Flag className="h-3 w-3" />
                亮票
              </button>
            )}

            <button
              onClick={() => setShowTranscript((v) => !v)}
              className="arena-btn flex items-center gap-1 px-2 py-1 text-[11px] font-bold cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                color: 'var(--text-primary)',
              }}
            >
              <History className="h-3.5 w-3.5" />
              实录({history.length})
            </button>
          </div>
        </div>

        {/* Clean 70-Audience Vote Bar with Initial Baseline Marker + Net Swing */}
        <div className="flex items-center gap-3">
          <div className="flex items-baseline gap-1">
            <span className="text-[11px] font-bold" style={{ color: 'var(--pro-color)' }}>
              正
            </span>
            <span
              className="font-display text-2xl font-black leading-none"
              style={{ color: 'var(--pro-color)' }}
            >
              {proVotes}
            </span>
          </div>

          <div className="flex-1">
            <div className="mb-1 flex items-center justify-between text-[10px] font-bold">
              <span style={{ color: 'var(--text-muted)' }}>
                70 观众实时票（开场基准 {initialProAudience}:{AUDIENCE_POOL_TOTAL - initialProAudience}）
              </span>
              <span
                style={{
                  color:
                    netSwingPro > 0
                      ? 'var(--pro-color)'
                      : netSwingPro < 0
                        ? 'var(--con-color)'
                        : 'var(--text-muted)',
                }}
              >
                {netSwingPro === 0
                  ? '尚未跑票 · 终局另有 30 评委票'
                  : netSwingPro > 0
                    ? `正方净跑票 +${netSwingPro}`
                    : `反方净跑票 +${Math.abs(netSwingPro)}`}
              </span>
            </div>

            <div
              className="relative h-2.5 w-full overflow-hidden rounded-full"
              style={{ backgroundColor: 'var(--con-color)' }}
            >
              <div
                className="h-full transition-all duration-700 ease-out"
                style={{ width: `${proPct}%`, backgroundColor: 'var(--pro-color)' }}
              />
              {/* Initial Pre-Debate Baseline Marker */}
              <div
                className="absolute inset-y-0 w-[2.5px] -translate-x-1/2 bg-white shadow"
                style={{ left: `${baselinePct}%` }}
                title={`开场初始基准线（正 ${initialProAudience} : 反 ${AUDIENCE_POOL_TOTAL - initialProAudience}）`}
              />
            </div>

            <div className="mt-1 grid grid-cols-[repeat(35,minmax(0,1fr))] gap-[2px]">
              {Array.from({ length: AUDIENCE_POOL_TOTAL }).map((_, idx) => {
                const seatNum = idx + 1;
                const isPro = seatNum <= proVotes;
                const justFlipped = seatNum > flippedMin && seatNum <= flippedMax;
                return (
                  <span
                    key={idx}
                    className={`block h-1 w-full rounded-full transition-colors duration-500 ${
                      justFlipped ? 'seat-flipped' : ''
                    }`}
                    style={{
                      backgroundColor: isPro ? 'var(--pro-color)' : 'var(--con-color)',
                      opacity: justFlipped ? 1 : 0.55,
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div className="flex items-baseline gap-1">
            <span
              className="font-display text-2xl font-black leading-none"
              style={{ color: 'var(--con-color)' }}
            >
              {conVotes}
            </span>
            <span className="text-[11px] font-bold" style={{ color: 'var(--con-color)' }}>
              反
            </span>
          </div>
        </div>
      </section>

      {/* ============================================================
          ZONE 2: CLEAN STAGE MATCHING HAND-DRAWN SKETCH
          Left `/` Desk (正)  |  Single Active-Speaker Focus  |  Right `\` Desk (反)
         ============================================================ */}
      <section className="arena-card relative flex flex-1 flex-col justify-center overflow-hidden px-3 py-5 sm:px-6">
        <DebateHallScene themeId={theme} activeSide={activeSide} />

        <div className="relative z-10 grid grid-cols-1 items-center gap-4 lg:grid-cols-[225px_1fr_225px] lg:gap-4">
          {/* LEFT FLANK: `/` Pro Diagonal Table */}
          <div className="order-2 lg:order-1">
            {renderDiagonalFlank('pro', proSeats)}
          </div>

          {/* CENTER STAGE: Single Active-Speaker Editorial Focus (NO clutter, NO bubbles!) */}
          <div className="order-1 mx-auto flex w-full max-w-2xl flex-col justify-center px-2 py-2 lg:order-2">
            {/* Active Speaker Identity Line */}
            {focusedParticipant && (
              <div
                className={`mb-3 flex flex-wrap items-center gap-2 ${
                  activeSide === 'con' ? 'justify-end' : 'justify-start'
                }`}
              >
                <span
                  className="px-2.5 py-0.5 font-display text-xs font-black text-white"
                  style={{
                    backgroundColor: centerSideColor,
                    borderRadius: 'var(--radius-pill)',
                  }}
                >
                  {focusedParticipant.seatLabel} · {focusedParticipant.name}
                  {focusedParticipant.isHuman && ' (你)'}
                </span>
                <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                  {focusedParticipant.archetype}
                </span>

                {showingStream && (
                  <span className="inline-flex h-3.5 items-end gap-[2px]">
                    <span
                      className="mic-bar-1 h-full w-[3px] rounded-full"
                      style={{ backgroundColor: centerSideColor }}
                    />
                    <span
                      className="mic-bar-2 h-full w-[3px] rounded-full"
                      style={{ backgroundColor: centerSideColor }}
                    />
                    <span
                      className="mic-bar-3 h-full w-[3px] rounded-full"
                      style={{ backgroundColor: centerSideColor }}
                    />
                  </span>
                )}

                {evaluatingSpeakerId && (
                  <span
                    className="animate-pulse text-xs font-black"
                    style={{ color: 'var(--accent-gold)' }}
                  >
                    ⚖️ 观众投票中...
                  </span>
                )}

                {showingEvaluatedTurn && mostRecentTurn?.critTag && (
                  <span
                    className="px-2 py-0.5 text-[11px] font-black"
                    style={{
                      backgroundColor: 'var(--accent-gold-soft)',
                      color: isLight ? '#8A5B0B' : 'var(--accent-gold)',
                      borderRadius: '4px',
                    }}
                  >
                    {mostRecentTurn.critTag} ·{' '}
                    {mostRecentTurn.voteDeltaPro >= 0
                      ? `正 +${mostRecentTurn.voteDeltaPro}`
                      : `反 +${Math.abs(mostRecentTurn.voteDeltaPro)}`}
                    票
                  </span>
                )}
              </div>
            )}

            {/* Single Clean Speech Reading Column (Directional Accent Bar, Zero Bubble Box) */}
            <div
              ref={speechScrollRef}
              className="max-h-[275px] min-h-[150px] overflow-y-auto py-1"
              style={
                activeSide === 'con'
                  ? {
                      borderRight: `3.5px solid ${centerSideColor}`,
                      paddingRight: '18px',
                      textAlign: 'left',
                    }
                  : {
                      borderLeft: `3.5px solid ${centerSideColor}`,
                      paddingLeft: '18px',
                      textAlign: 'left',
                    }
              }
            >
              {showingStream ? (
                <p className="whitespace-pre-line font-display text-[15.5px] font-semibold leading-[1.85] sm:text-[17px]">
                  {streamingText || '正在接麦组织论点...'}
                  <span
                    className="ml-1 inline-block h-4 w-1.5 animate-pulse align-middle"
                    style={{ backgroundColor: centerSideColor }}
                  />
                </p>
              ) : showingPlayerPrompt ? (
                <div className="space-y-3 py-4">
                  <p
                    className="font-display text-lg font-black sm:text-xl"
                    style={{ color: centerSideColor }}
                  >
                    {audioMode === 'mic'
                      ? `🎙️ 轮到你（${player.seatLabel}）开麦了！`
                      : `轮到你（${player.seatLabel}）发言了`}
                  </p>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    在下方操作台直接输入或开麦反击，也可以点击右侧/左侧对手头像切换狙击目标。
                  </p>
                </div>
              ) : showingEvaluatedTurn && mostRecentTurn ? (
                <div>
                  <p className="whitespace-pre-line font-display text-[15.5px] font-semibold leading-[1.85] sm:text-[17px]">
                    {mostRecentTurn.content}
                  </p>

                  {/* Transparent 4-Dim Score Breakdown + Judge Micro-Critique */}
                  {(mostRecentTurn.breakdown?.length || mostRecentTurn.critReason) && (
                    <div
                      className="mt-4 space-y-1.5 pt-3 text-xs"
                      style={{
                        borderTop: '1px dashed var(--border-color)',
                        color: 'var(--text-muted)',
                      }}
                    >
                      {mostRecentTurn.breakdown && mostRecentTurn.breakdown.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold">
                          {mostRecentTurn.breakdown.map((b, i) => (
                            <span
                              key={i}
                              className="px-2 py-0.5"
                              style={{
                                backgroundColor: 'var(--bg-surface-2)',
                                color: b.includes('-')
                                  ? '#EF4444'
                                  : isLight
                                    ? '#8A5B0B'
                                    : 'var(--accent-gold)',
                                borderRadius: '4px',
                              }}
                            >
                              {b}
                            </span>
                          ))}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        {mostRecentTurn.critReason && (
                          <span>⚖️ {mostRecentTurn.critReason}</span>
                        )}
                        {mostRecentTurn.danmaku[0] && (
                          <span className="opacity-80">「{mostRecentTurn.danmaku[0]}」</span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <p className="py-6 text-sm" style={{ color: 'var(--text-muted)' }}>
                  辩论场灯光已就位，正方一辩即将发言……
                </p>
              )}
            </div>

            {/* MANUAL READING PACE / VOICE PLAYBACK CONTROL */}
            {(awaitingManualNext || ttsSpeaking || ttsWarning) && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2">
                <span className="text-[11px]" style={{ color: ttsWarning ? '#F59E0B' : 'var(--text-muted)' }}>
                  {ttsWarning
                    ? `⚠️ ${ttsWarning}`
                    : ttsPhase === 'synthesizing'
                      ? `⚡ 正在极速生成 豆包 3.0 流式原声…${ttsElapsedSec > 1 ? ` ${ttsElapsedSec}s` : ''}`
                      : ttsPhase === 'playing'
                        ? '🔊 正在播放豆包 3.0 复刻原声（点击右侧可随时打断进下一位）'
                        : audioMode === 'mic'
                          ? '🎙️ 激情开麦模式 · 本轮语音播报完毕'
                          : '🔇 静音阅读模式 · 画面已为你停住，读完随时翻页'}
                </span>

                <div className="flex flex-wrap items-center gap-2">
                  {showingEvaluatedTurn &&
                    mostRecentTurn &&
                    participants.find((p) => p.id === mostRecentTurn.speakerId)?.agentProfile
                      ?.voiceId && (
                      <button
                        type="button"
                        onClick={handleReplayCurrentSpeech}
                        className="arena-btn flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold cursor-pointer"
                        style={{
                          backgroundColor: ttsSpeaking
                            ? 'var(--pro-soft)'
                            : 'var(--bg-surface-2)',
                          borderColor: ttsSpeaking ? 'var(--pro-color)' : 'var(--border-color)',
                          color: ttsSpeaking ? 'var(--pro-color)' : 'var(--text-primary)',
                        }}
                      >
                        {ttsSpeaking ? (
                          <>
                            <VolumeX className="h-3.5 w-3.5" />
                            停止语音
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3.5 w-3.5" />
                            朗读本段
                          </>
                        )}
                      </button>
                    )}

                  {awaitingManualNext && (
                    <button
                      onClick={commitAdvanceTurn}
                      className="arena-btn flex items-center gap-1.5 px-5 py-2 font-display text-xs font-black cursor-pointer"
                      style={{
                        backgroundColor: 'var(--accent-gold)',
                        color: '#111111',
                      }}
                    >
                      {ttsSpeaking
                        ? '打断语音，请下一位'
                        : nextSpeakerPreview
                          ? `读完了，请 ${nextSpeakerPreview.name} 发言`
                          : '读完了，进入评委亮票'}
                      <ChevronRight className="h-4 w-4" />
                      <span className="ml-1 rounded bg-black/15 px-1.5 py-0.5 text-[10px]">
                        Space
                      </span>
                    </button>
                  )}
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-lg bg-red-500/15 px-3 py-2 text-xs font-semibold text-red-400">
                <span>{errorMsg}</span>
                {currentSpeaker && !currentSpeaker.isHuman && (
                  <button
                    onClick={retryAiTurn}
                    className="rounded bg-red-600 px-3 py-1 font-bold text-white cursor-pointer"
                  >
                    重试
                  </button>
                )}
              </div>
            )}
          </div>

          {/* RIGHT FLANK: `\` Con Diagonal Table */}
          <div className="order-3">
            {renderDiagonalFlank('con', conSeats)}
          </div>
        </div>
      </section>

      {/* ============================================================
          ZONE 3: BOTTOM CLEAN [ 输入 ] CONSOLE
         ============================================================ */}
      <section
        className="arena-card p-3.5"
        style={{
          borderColor: isPlayerTurn
            ? player.side === 'pro'
              ? 'var(--pro-color)'
              : 'var(--con-color)'
            : 'var(--border-color)',
        }}
      >
        {isFinishing ? (
          <div className="flex items-center justify-center gap-2 py-4">
            <Sparkles className="h-5 w-5 animate-spin" style={{ color: 'var(--accent-gold)' }} />
            <span className="font-display text-sm font-black">
              3 位评委正在亮票，生成战报中...
            </span>
          </div>
        ) : (
          <>
            {/* Compact Tactical Bar */}
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { id: 'insight' as TacticalCardId, label: '🎯 弱点透视' },
                    { id: 'interrogate' as TacticalCardId, label: '⚡ 强行质询' },
                    { id: 'elevate' as TacticalCardId, label: '🔥 价值升维' },
                  ] as const
                ).map((card) => {
                  const used = usedCards[card.id];
                  const active = activeCardThisTurn === card.id;
                  return (
                    <button
                      key={card.id}
                      onClick={() => handleUseCard(card.id)}
                      disabled={!isPlayerTurn || used || Boolean(loadingCard)}
                      className="arena-btn px-2.5 py-1 text-[11px] font-black cursor-pointer disabled:cursor-not-allowed disabled:opacity-40"
                      style={{
                        backgroundColor: active
                          ? 'var(--accent-gold)'
                          : 'var(--bg-surface-2)',
                        color: active ? '#111111' : 'var(--text-primary)',
                        borderColor: active ? 'var(--accent-gold)' : 'var(--border-color)',
                      }}
                    >
                      {loadingCard === card.id ? '生成中...' : card.label}
                      {used && !active ? ' (已用)' : ''}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <span style={{ color: 'var(--text-muted)' }}>狙击：</span>
                {opponents.map((opp) => {
                  const active = selectedTargetId === opp.id;
                  return (
                    <button
                      key={opp.id}
                      onClick={() => setSelectedTargetId(opp.id)}
                      className="arena-btn px-2 py-0.5 text-[11px] font-bold cursor-pointer"
                      style={{
                        backgroundColor: active ? 'var(--accent-gold)' : 'var(--bg-surface-2)',
                        color: active ? '#111111' : 'var(--text-secondary)',
                      }}
                    >
                      {opp.name}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Optional Tactical Hint Strip */}
            {cardHint && (
              <div
                className="mb-2.5 flex flex-col justify-between gap-2 px-3 py-2 sm:flex-row sm:items-center"
                style={{
                  backgroundColor: 'var(--accent-gold-soft)',
                  border: '1px solid var(--accent-gold)',
                  borderRadius: 'var(--radius-card)',
                }}
              >
                <div className="text-xs">
                  <span
                    className="mr-2 font-black"
                    style={{ color: isLight ? '#8A5B0B' : 'var(--accent-gold)' }}
                  >
                    {cardHint.title}
                  </span>
                  <span style={{ color: 'var(--text-primary)' }}>{cardHint.tip}</span>
                </div>
                <button
                  onClick={() => setPlayerInput(cardHint.opener)}
                  className="arena-btn shrink-0 px-2.5 py-1 text-[11px] font-black cursor-pointer"
                  style={{ backgroundColor: 'var(--accent-gold)', color: '#111111' }}
                >
                  填入开头
                </button>
              </div>
            )}

            {/* Input Row (adapts to Silent vs Open-Mic mode) */}
            <div className="flex flex-col gap-2 sm:flex-row">
              {audioMode === 'mic' && (
                <button
                  type="button"
                  disabled={!isPlayerTurn}
                  onClick={handleToggleVoice}
                  className={`arena-btn flex items-center justify-center gap-1.5 px-4 py-2.5 font-display text-xs font-black cursor-pointer disabled:opacity-40 sm:w-36 ${
                    listening ? 'animate-pulse' : ''
                  }`}
                  style={{
                    backgroundColor: listening ? '#DC2626' : 'var(--accent-gold)',
                    color: listening ? '#ffffff' : '#111111',
                  }}
                >
                  {listening ? (
                    <>
                      <MicOff className="h-4 w-4" />
                      停止收音
                    </>
                  ) : (
                    <>
                      <Mic className="h-4 w-4" />
                      点击开麦说话
                    </>
                  )}
                </button>
              )}

              <textarea
                rows={2}
                disabled={!isPlayerTurn}
                value={playerInput}
                onChange={(e) => setPlayerInput(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                    e.preventDefault();
                    handlePlayerSubmit();
                  }
                }}
                placeholder={
                  isPlayerTurn
                    ? audioMode === 'mic'
                      ? '点左侧“点击开麦说话”语音输入，或直接打字微调（Ctrl + Enter 发送）'
                      : `轮到你（${player.seatLabel}）发言，直接输入论点反击（Ctrl + Enter 发送）`
                    : awaitingManualNext
                      ? '先读完台上发言，点上方「下一位」或按空格键继续...'
                      : `正在听 ${currentSpeaker?.name ?? '辩手'} 发言...`
                }
                className="flex-1 resize-y px-3.5 py-2.5 text-sm outline-none disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--bg-surface-2)',
                  border: 'var(--border-width) solid var(--border-color)',
                  borderRadius: 'var(--radius-card)',
                  color: 'var(--text-primary)',
                }}
              />

              <button
                onClick={handlePlayerSubmit}
                disabled={!isPlayerTurn || !playerInput.trim()}
                className="arena-btn flex items-center justify-center gap-1.5 px-5 py-2.5 font-display text-sm font-black cursor-pointer disabled:cursor-not-allowed disabled:opacity-40 sm:w-36"
                style={{
                  backgroundColor:
                    player.side === 'pro' ? 'var(--pro-color)' : 'var(--con-color)',
                  color: '#ffffff',
                  boxShadow: 'var(--shadow-btn)',
                }}
              >
                <Send className="h-4 w-4" />
                {round === 4 ? '终局绝杀' : '发送发言'}
              </button>
            </div>
          </>
        )}
      </section>

      {/* FULL TRANSCRIPT DRAWER */}
      {showTranscript && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs">
          <div className="arena-card flex h-full w-full max-w-md flex-col rounded-none p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-black">
                  本场交锋实录 ({history.length})
                </h2>
                <span className="inline-flex items-center gap-1 text-xs font-bold" style={{ color: 'var(--accent-gold)' }}>
                  <Crown className="h-3.5 w-3.5" />
                  {participants.find((p) => p.isHuman)?.mvpVotes ?? 0}
                </span>
              </div>
              <button
                onClick={() => setShowTranscript(false)}
                className="arena-btn flex h-8 w-8 items-center justify-center cursor-pointer"
                style={{ backgroundColor: 'var(--bg-surface-2)' }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
              {history.length === 0 ? (
                <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
                  暂无发言记录，开场后所有交锋会按时间顺序归档在这里。
                </p>
              ) : (
                history.map((h) => (
                  <div
                    key={h.id}
                    className="p-3 text-xs"
                    style={{
                      backgroundColor: 'var(--bg-surface-2)',
                      borderLeft: `3px solid ${
                        h.speakerSide === 'pro' ? 'var(--pro-color)' : 'var(--con-color)'
                      }`,
                      borderRadius: 'var(--radius-card)',
                    }}
                  >
                    <div className="mb-1 flex items-center justify-between font-bold">
                      <span
                        style={{
                          color:
                            h.speakerSide === 'pro'
                              ? 'var(--pro-color)'
                              : 'var(--con-color)',
                        }}
                      >
                        R{h.round} · {h.seatLabel} {h.speakerName}
                      </span>
                      <span style={{ color: 'var(--text-muted)' }}>
                        {h.voteDeltaPro >= 0
                          ? `正 +${h.voteDeltaPro}`
                          : `反 +${Math.abs(h.voteDeltaPro)}`}
                      </span>
                    </div>
                    <p
                      className="whitespace-pre-line leading-relaxed"
                      style={{ color: 'var(--text-primary)' }}
                    >
                      {h.content}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
