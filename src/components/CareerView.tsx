import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  BarChart3,
  ChevronRight,
  Flame,
  History,
  RefreshCw,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Trophy,
} from 'lucide-react';
import { generateCareerReview } from '../services/llm';
import { fetchCareerReview, saveCareerReview } from '../services/history';
import type {
  ApiConfig,
  ArenaThemeId,
  AuthUser,
  CareerAiReview,
  SavedMatchRecord,
} from '../types/debate';

interface CareerViewProps {
  theme: ArenaThemeId;
  user: AuthUser;
  records: SavedMatchRecord[];
  apiConfig: ApiConfig;
  onDeleteRecord: (id: string) => void;
  onBack: () => void;
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${hh}:${mm}`;
}

export function CareerView({
  theme,
  user,
  records,
  apiConfig,
  onDeleteRecord,
  onBack,
}: CareerViewProps) {
  const [tab, setTab] = useState<'growth' | 'matches'>('growth');
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const [aiReview, setAiReview] = useState<CareerAiReview | null>(null);
  const [loadingReview, setLoadingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setAiReview(null);
    fetchCareerReview(user.id)
      .then((rev) => {
        if (active) setAiReview(rev);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user.id]);

  const isLight = theme === 'roundtable';

  // Chronological oldest -> newest for trend charts
  const chronological = useMemo(
    () => [...records].sort((a, b) => a.createdAt - b.createdAt),
    [records]
  );

  const selectedMatch = useMemo(
    () => records.find((r) => r.id === selectedMatchId) ?? null,
    [records, selectedMatchId]
  );

  // Career aggregate metrics
  const stats = useMemo(() => {
    const total = chronological.length;
    if (total === 0) {
      return {
        total: 0,
        wins: 0,
        winRate: 0,
        mvps: 0,
        avgSwing: 0,
        totalCracks: 0,
        avgClash: 0,
        avgLogic: 0,
        avgImpact: 0,
        clashDelta: 0,
        logicDelta: 0,
        impactDelta: 0,
        avgComposite: 0,
      };
    }

    const wins = chronological.filter((r) => r.metrics.won).length;
    const mvps = chronological.filter((r) => r.metrics.isMvp).length;
    const avgSwing =
      chronological.reduce((a, r) => a + r.metrics.playerTotalSwing, 0) / total;
    const totalCracks = chronological.reduce(
      (a, r) => a + r.metrics.cracksInflicted,
      0
    );
    const avgClash =
      chronological.reduce((a, r) => a + r.metrics.avgClash, 0) / total;
    const avgLogic =
      chronological.reduce((a, r) => a + r.metrics.avgLogic, 0) / total;
    const avgImpact =
      chronological.reduce((a, r) => a + r.metrics.avgImpact, 0) / total;
    const avgComposite = Math.round(
      chronological.reduce((a, r) => a + r.metrics.compositeScore, 0) / total
    );

    // Trend comparison: second half vs first half when >= 2 matches
    let clashDelta = 0;
    let logicDelta = 0;
    let impactDelta = 0;
    if (total >= 2) {
      const split = Math.floor(total / 2);
      const early = chronological.slice(0, split);
      const recent = chronological.slice(split);
      const mean = (arr: SavedMatchRecord[], fn: (r: SavedMatchRecord) => number) =>
        arr.reduce((a, r) => a + fn(r), 0) / arr.length;
      clashDelta = mean(recent, (r) => r.metrics.avgClash) - mean(early, (r) => r.metrics.avgClash);
      logicDelta = mean(recent, (r) => r.metrics.avgLogic) - mean(early, (r) => r.metrics.avgLogic);
      impactDelta =
        mean(recent, (r) => r.metrics.avgImpact) - mean(early, (r) => r.metrics.avgImpact);
    }

    return {
      total,
      wins,
      winRate: Math.round((wins / total) * 100),
      mvps,
      avgSwing: Number(avgSwing.toFixed(1)),
      totalCracks,
      avgClash: Number(avgClash.toFixed(2)),
      avgLogic: Number(avgLogic.toFixed(2)),
      avgImpact: Number(avgImpact.toFixed(2)),
      clashDelta: Number(clashDelta.toFixed(2)),
      logicDelta: Number(logicDelta.toFixed(2)),
      impactDelta: Number(impactDelta.toFixed(2)),
      avgComposite,
    };
  }, [chronological]);

  const handleGenerateReview = async () => {
    if (records.length === 0 || loadingReview) return;
    setLoadingReview(true);
    setReviewError(null);
    try {
      const review = await generateCareerReview(records, apiConfig);
      setAiReview(review);
      await saveCareerReview(user.id, review);
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'AI 复盘生成失败，请稍后重试');
    } finally {
      setLoadingReview(false);
    }
  };

  // =========================================================================
  // SUB-VIEW: FULL SINGLE-MATCH REPLAY DETAIL
  // =========================================================================
  if (selectedMatch) {
    const r = selectedMatch;
    const isWin = r.metrics.won;
    const isDraw = r.metrics.draw;
    const rounds = [1, 2, 3, 4].map((roundNum) => ({
      roundNum,
      turns: r.history.filter((h) => h.round === roundNum),
    }));

    // SVG Vote Timeline for this match
    const tl = r.report.voteTimeline || [];
    const svgW = 560;
    const svgH = 120;
    const padX = 20;
    const padY = 16;
    const tlPoints = tl
      .map((pt, i) => {
        const x =
          tl.length <= 1
            ? svgW / 2
            : padX + (i / (tl.length - 1)) * (svgW - padX * 2);
        const y = padY + ((70 - pt.proVotes) / 70) * (svgH - padY * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

    return (
      <main className="mx-auto max-w-5xl px-4 py-6 pb-16">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <button
            onClick={() => setSelectedMatchId(null)}
            className="arena-btn flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold cursor-pointer"
            style={{ backgroundColor: 'var(--bg-surface-2)', color: 'var(--text-primary)' }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回历史场次列表
          </button>

          <button
            onClick={() => {
              if (window.confirm('确定删除这场对战记录吗？')) {
                onDeleteRecord(r.id);
                setSelectedMatchId(null);
              }
            }}
            className="arena-btn flex items-center gap-1 px-3 py-1.5 text-xs font-semibold cursor-pointer"
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              borderColor: 'rgba(239, 68, 68, 0.35)',
              color: '#EF4444',
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
            删除记录
          </button>
        </div>

        {/* Match Header Summary */}
        <section className="arena-card mb-5 p-6">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span
              className="px-2.5 py-0.5 text-xs font-black text-white"
              style={{
                backgroundColor: isWin ? '#10B981' : isDraw ? '#6B7280' : '#EF4444',
                borderRadius: 'var(--radius-pill)',
              }}
            >
              {isWin ? '🏆 胜场' : isDraw ? '🤝 平局' : '💥 惜败'}
            </span>
            {r.metrics.isMvp && (
              <span
                className="px-2.5 py-0.5 text-xs font-black"
                style={{
                  backgroundColor: 'var(--accent-gold)',
                  color: '#111111',
                  borderRadius: 'var(--radius-pill)',
                }}
              >
                ★ 全场 MVP
              </span>
            )}
            <span className="text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
              {formatDateTime(r.createdAt)} · 你执{r.playerSide === 'pro' ? '正方' : '反方'} ·{' '}
              {r.topic.category === 'philosophy' ? '思辨烧脑' : '生活热搜'}
            </span>
          </div>

          <h1 className="mb-4 font-display text-xl font-black leading-snug sm:text-2xl">
            {r.topic.title}
          </h1>

          {/* Scoreboard + Personal Stats */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div
              className="p-3"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                borderRadius: 'var(--radius-card)',
              }}
            >
              <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                最终总票（100票）
              </div>
              <div className="mt-1 font-display text-lg font-black">
                <span style={{ color: 'var(--pro-color)' }}>正 {r.report.finalProVotes}</span>
                <span className="mx-1.5 opacity-40">:</span>
                <span style={{ color: 'var(--con-color)' }}>反 {r.report.finalConVotes}</span>
              </div>
            </div>

            <div
              className="p-3"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                borderRadius: 'var(--radius-card)',
              }}
            >
              <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                你的个人净拉票
              </div>
              <div
                className="mt-1 font-display text-lg font-black"
                style={{
                  color:
                    r.metrics.playerTotalSwing >= 0 ? '#10B981' : '#EF4444',
                }}
              >
                {r.metrics.playerTotalSwing >= 0
                  ? `+${r.metrics.playerTotalSwing}`
                  : r.metrics.playerTotalSwing}{' '}
                票
              </div>
            </div>

            <div
              className="p-3"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                borderRadius: 'var(--radius-card)',
              }}
            >
              <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                三维均分（攻/逻/感）
              </div>
              <div className="mt-1 font-display text-base font-black">
                {r.metrics.avgClash.toFixed(1)} / {r.metrics.avgLogic.toFixed(1)} /{' '}
                {r.metrics.avgImpact.toFixed(1)}
              </div>
            </div>

            <div
              className="p-3"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                borderRadius: 'var(--radius-card)',
              }}
            >
              <div className="text-[11px] font-semibold" style={{ color: 'var(--text-muted)' }}>
                综合战力指数
              </div>
              <div
                className="mt-1 font-display text-lg font-black"
                style={{ color: 'var(--accent-gold)' }}
              >
                {r.metrics.compositeScore} / 100
              </div>
            </div>
          </div>

          {/* Highlight & Coach Takeaway */}
          <div
            className="mt-4 grid grid-cols-1 gap-3 pt-4 sm:grid-cols-2"
            style={{ borderTop: '1px dashed var(--border-color)' }}
          >
            <div
              className="p-3.5"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                borderRadius: 'var(--radius-card)',
              }}
            >
              <div
                className="mb-1 text-[11px] font-black"
                style={{ color: isLight ? '#9A6B10' : 'var(--accent-gold)' }}
              >
                ✨ 本场你的高光金句（{r.report.playerStyleTitle}）
              </div>
              <p className="text-sm font-semibold leading-relaxed">
                「{r.report.playerBestQuote}」
              </p>
            </div>
            <div
              className="p-3.5"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                borderRadius: 'var(--radius-card)',
              }}
            >
              <div
                className="mb-1 text-[11px] font-black"
                style={{ color: 'var(--pro-color)' }}
              >
                🎯 本场复盘建议
              </div>
              <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                {r.report.tacticalTakeaway}
              </p>
            </div>
          </div>

          {/* Vote Swing Curve */}
          {tl.length >= 2 && (
            <div className="mt-4 pt-3" style={{ borderTop: '1px dashed var(--border-color)' }}>
              <div
                className="mb-1.5 text-[11px] font-bold"
                style={{ color: 'var(--text-muted)' }}
              >
                70 席观众实时跑票走势（红线越高代表正方越占优，中线 35:35）
              </div>
              <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-28 w-full overflow-visible">
                <line
                  x1={padX}
                  y1={svgH / 2}
                  x2={svgW - padX}
                  y2={svgH / 2}
                  stroke="var(--border-color)"
                  strokeDasharray="4 4"
                />
                <polyline
                  fill="none"
                  stroke="var(--pro-color)"
                  strokeWidth="2.5"
                  points={tlPoints}
                />
                {tl.map((pt, i) => {
                  const x = padX + (i / (tl.length - 1)) * (svgW - padX * 2);
                  const y = padY + ((70 - pt.proVotes) / 70) * (svgH - padY * 2);
                  return (
                    <circle
                      key={i}
                      cx={x}
                      cy={y}
                      r={pt.speakerName === '你' ? 4.5 : 3}
                      fill={pt.speakerName === '你' ? 'var(--accent-gold)' : 'var(--pro-color)'}
                    />
                  );
                })}
              </svg>
            </div>
          )}

          {/* 3 Judges */}
          {r.report.judges?.length > 0 && (
            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
              {r.report.judges.map((j, idx) => (
                <div
                  key={idx}
                  className="p-3 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface-2)',
                    borderRadius: 'var(--radius-card)',
                  }}
                >
                  <div className="mb-1 flex items-center justify-between font-bold">
                    <span>
                      {j.judgeIcon} {j.judgeName}
                    </span>
                    <span
                      style={{
                        color: j.votedSide === 'pro' ? 'var(--pro-color)' : 'var(--con-color)',
                      }}
                    >
                      投{j.votedSide === 'pro' ? '正方' : '反方'} +10
                    </span>
                  </div>
                  <p className="leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                    {j.comment}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Full 4-Round Transcript */}
        <section className="arena-card p-6">
          <h2 className="mb-4 flex items-center gap-2 font-display text-base font-black">
            <History className="h-4 w-4" />
            全场 4 轮完整逐字实录（共 {r.history.length} 次发言）
          </h2>

          <div className="space-y-6">
            {rounds
              .filter((g) => g.turns.length > 0)
              .map(({ roundNum, turns }) => (
                <div key={roundNum}>
                  <div
                    className="mb-3 inline-block px-3 py-1 text-xs font-black"
                    style={{
                      backgroundColor: 'var(--bg-surface-2)',
                      borderRadius: 'var(--radius-pill)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    第 {roundNum} 轮 · {turns[0]?.roundName || `R${roundNum}`}
                  </div>

                  <div className="space-y-3">
                    {turns.map((t) => {
                      const isPlayer = t.speakerId === 'player';
                      const sideColor =
                        t.speakerSide === 'pro' ? 'var(--pro-color)' : 'var(--con-color)';
                      const speakerDelta =
                        t.speakerSide === 'pro' ? t.voteDeltaPro : -t.voteDeltaPro;

                      return (
                        <div
                          key={t.id}
                          className="p-4"
                          style={{
                            backgroundColor: isPlayer
                              ? isLight
                                ? 'rgba(217, 119, 6, 0.08)'
                                : 'rgba(245, 158, 11, 0.08)'
                              : 'var(--bg-surface-2)',
                            borderLeft: `4px solid ${sideColor}`,
                            borderRadius: 'var(--radius-card)',
                          }}
                        >
                          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className="px-2 py-0.5 font-black text-white"
                                style={{
                                  backgroundColor: sideColor,
                                  borderRadius: '4px',
                                }}
                              >
                                {t.seatLabel} · {t.speakerName}
                                {isPlayer && '（你）'}
                              </span>
                              {t.critTag && (
                                <span
                                  className="px-2 py-0.5 text-[11px] font-bold"
                                  style={{
                                    backgroundColor: 'var(--accent-gold-soft)',
                                    color: isLight ? '#8A5B0B' : 'var(--accent-gold)',
                                    borderRadius: '4px',
                                  }}
                                >
                                  {t.critTag}
                                </span>
                              )}
                              {t.crackedTargetName && (
                                <span className="rounded bg-red-600 px-1.5 py-0.5 text-[10px] font-black text-white">
                                  💥 击穿 {t.crackedTargetName}
                                </span>
                              )}
                            </div>

                            <span
                              className="font-display font-black"
                              style={{
                                color: speakerDelta >= 0 ? '#10B981' : '#EF4444',
                              }}
                            >
                              {speakerDelta >= 0 ? `+${speakerDelta}` : speakerDelta} 票
                            </span>
                          </div>

                          <p className="whitespace-pre-line text-sm leading-relaxed">
                            {t.content}
                          </p>

                          {(t.breakdown?.length || t.critReason) && (
                            <div
                              className="mt-2.5 flex flex-wrap items-center gap-2 pt-2 text-[11px]"
                              style={{
                                borderTop: '1px dashed var(--border-color)',
                                color: 'var(--text-muted)',
                              }}
                            >
                              {t.breakdown?.map((b, i) => (
                                <span
                                  key={i}
                                  className="rounded px-1.5 py-0.5 font-bold"
                                  style={{ backgroundColor: 'var(--bg-surface)' }}
                                >
                                  {b}
                                </span>
                              ))}
                              {t.critReason && <span>⚖️ {t.critReason}</span>}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
          </div>
        </section>
      </main>
    );
  }

  // =========================================================================
  // MAIN CAREER ARCHIVE VIEW (Growth Trend + Match List)
  // =========================================================================
  const chartW = 620;
  const chartH = 195;
  const padL = 36;
  const padR = 24;
  const padT = 22;
  const padB = 34;

  const compositePolyline = chronological
    .map((r, i) => {
      const x =
        chronological.length <= 1
          ? (chartW + padL - padR) / 2
          : padL + (i / (chronological.length - 1)) * (chartW - padL - padR);
      const y =
        padT + ((100 - r.metrics.compositeScore) / 100) * (chartH - padT - padB);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');

  const renderTrendBadge = (delta: number) => {
    if (stats.total < 2) return null;
    if (delta > 0.15) {
      return (
        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-black text-emerald-500">
          ↑ +{delta.toFixed(1)} 进步
        </span>
      );
    }
    if (delta < -0.15) {
      return (
        <span className="rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] font-black text-red-400">
          ↓ {delta.toFixed(1)} 波动
        </span>
      );
    }
    return (
      <span
        className="rounded px-1.5 py-0.5 text-[10px] font-bold"
        style={{ backgroundColor: 'var(--bg-surface)', color: 'var(--text-muted)' }}
      >
        → 稳定
      </span>
    );
  };

  return (
    <main className="mx-auto max-w-5xl px-4 py-6 pb-16">
      {/* Top Row */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            onClick={onBack}
            className="arena-btn flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold cursor-pointer"
            style={{ backgroundColor: 'var(--bg-surface-2)', color: 'var(--text-primary)' }}
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            返回
          </button>
          <div>
            <h1 className="font-display text-xl font-black">
              {user.displayName} 的辩论战绩档案
            </h1>
            <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
              账号 @{user.username} 专属隔离数据 · 永久记录每场交锋实录与攻防逻辑成长曲线
            </p>
          </div>
        </div>

        {/* 2-Tab Switcher */}
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setTab('growth')}
            className="arena-btn flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-black cursor-pointer"
            style={{
              backgroundColor:
                tab === 'growth'
                  ? isLight
                    ? '#1A1A1A'
                    : 'var(--bg-elevated)'
                  : 'var(--bg-surface-2)',
              borderColor: tab === 'growth' ? 'var(--accent-gold)' : 'var(--border-color)',
              color: tab === 'growth' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            成长走势复盘
          </button>
          <button
            onClick={() => setTab('matches')}
            className="arena-btn flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-black cursor-pointer"
            style={{
              backgroundColor:
                tab === 'matches'
                  ? isLight
                    ? '#1A1A1A'
                    : 'var(--bg-elevated)'
                  : 'var(--bg-surface-2)',
              borderColor: tab === 'matches' ? 'var(--accent-gold)' : 'var(--border-color)',
              color: tab === 'matches' ? '#ffffff' : 'var(--text-secondary)',
            }}
          >
            <History className="h-3.5 w-3.5" />
            历史场次回顾 ({records.length})
          </button>
        </div>
      </div>

      {/* Empty State */}
      {records.length === 0 ? (
        <section className="arena-card flex flex-col items-center justify-center px-6 py-16 text-center">
          <Trophy className="mb-3 h-10 w-10 opacity-40" />
          <h2 className="mb-1 font-display text-lg font-black">还没有已完赛的辩论记录</h2>
          <p className="mb-5 max-w-md text-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
            打完一整场 4 轮辩论并亮票结算后，系统会自动把整场逐字实录、评委点评、跑票走势和三维能力分永久存进这里。
          </p>
          <button
            onClick={onBack}
            className="arena-btn px-6 py-2.5 font-display text-sm font-black cursor-pointer"
            style={{
              backgroundColor: 'var(--pro-color)',
              color: '#ffffff',
            }}
          >
            去打第一场跑票战 →
          </button>
        </section>
      ) : tab === 'growth' ? (
        <div className="space-y-5">
          {/* 4 Career KPI Cards */}
          <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="arena-card p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                <BarChart3 className="h-3.5 w-3.5" />
                总参赛场次
              </div>
              <div className="mt-1.5 font-display text-2xl font-black">{stats.total} 场</div>
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                综合战力均分 {stats.avgComposite}
              </div>
            </div>

            <div className="arena-card p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                <Trophy className="h-3.5 w-3.5" />
                胜率 / MVP
              </div>
              <div className="mt-1.5 font-display text-2xl font-black" style={{ color: '#10B981' }}>
                {stats.winRate}%
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                {stats.wins} 胜 · {stats.mvps} 次全场 MVP
              </div>
            </div>

            <div className="arena-card p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                <Flame className="h-3.5 w-3.5" />
                场均个人净拉票
              </div>
              <div
                className="mt-1.5 font-display text-2xl font-black"
                style={{ color: stats.avgSwing >= 0 ? 'var(--pro-color)' : '#EF4444' }}
              >
                {stats.avgSwing >= 0 ? `+${stats.avgSwing}` : stats.avgSwing} 票
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                每场你亲手拉动的观众票
              </div>
            </div>

            <div className="arena-card p-4">
              <div className="flex items-center gap-1.5 text-xs font-semibold" style={{ color: 'var(--text-muted)' }}>
                <Target className="h-3.5 w-3.5" />
                累计击穿破防
              </div>
              <div className="mt-1.5 font-display text-2xl font-black" style={{ color: 'var(--accent-gold)' }}>
                {stats.totalCracks} 次
              </div>
              <div className="mt-0.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
                直击 AI 辩手死穴破防次数
              </div>
            </div>
          </section>

          {/* Growth Trajectory SVG Chart */}
          <section className="arena-card p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-black">📈 综合战力成长走势</h2>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  按时间从第 1 场到第 {chronological.length} 场绘制（绿点=胜、红点=负、金圈=MVP，点击任意圆点直达该场复盘）
                </p>
              </div>
            </div>

            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="h-52 w-full overflow-visible">
              {/* Horizontal Reference Lines */}
              {[25, 50, 75, 100].map((v) => {
                const y = padT + ((100 - v) / 100) * (chartH - padT - padB);
                return (
                  <g key={v}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="var(--border-color)"
                      strokeDasharray={v === 50 ? '4 4' : '2 4'}
                      opacity={0.7}
                    />
                    <text
                      x={padL - 8}
                      y={y + 4}
                      textAnchor="end"
                      fontSize="10"
                      fill="var(--text-muted)"
                    >
                      {v}
                    </text>
                  </g>
                );
              })}

              {chronological.length >= 2 && (
                <polyline
                  fill="none"
                  stroke="var(--accent-gold)"
                  strokeWidth="3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={compositePolyline}
                />
              )}

              {chronological.map((r, i) => {
                const x =
                  chronological.length <= 1
                    ? (chartW + padL - padR) / 2
                    : padL + (i / (chronological.length - 1)) * (chartW - padL - padR);
                const y =
                  padT +
                  ((100 - r.metrics.compositeScore) / 100) * (chartH - padT - padB);
                const dotColor = r.metrics.won
                  ? '#10B981'
                  : r.metrics.draw
                    ? '#9CA3AF'
                    : '#EF4444';

                return (
                  <g
                    key={r.id}
                    className="cursor-pointer"
                    onClick={() => {
                      setSelectedMatchId(r.id);
                    }}
                  >
                    {r.metrics.isMvp && (
                      <circle
                        cx={x}
                        cy={y}
                        r={10}
                        fill="none"
                        stroke="var(--accent-gold)"
                        strokeWidth="2"
                        opacity={0.85}
                      />
                    )}
                    <circle
                      cx={x}
                      cy={y}
                      r={6}
                      fill={dotColor}
                      stroke="var(--bg-surface)"
                      strokeWidth="2"
                    />
                    <text
                      x={x}
                      y={y - 12}
                      textAnchor="middle"
                      fontSize="10"
                      fontWeight="700"
                      fill="var(--text-primary)"
                    >
                      {r.metrics.compositeScore}
                    </text>
                    <text
                      x={x}
                      y={chartH - 10}
                      textAnchor="middle"
                      fontSize="10"
                      fill="var(--text-muted)"
                    >
                      #{i + 1}
                    </text>
                    <title>
                      {`第${i + 1}场：${r.topic.title}\n综合分：${r.metrics.compositeScore} | 净拉票：${
                        r.metrics.playerTotalSwing >= 0 ? '+' : ''
                      }${r.metrics.playerTotalSwing}`}
                    </title>
                  </g>
                );
              })}
            </svg>
          </section>

          {/* 3-Dimension Skill Breakdown */}
          <section className="arena-card p-5">
            <h2 className="mb-4 font-display text-base font-black">⚖️ 三维辩论能力拆解（对比早期 vs 近期）</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              {[
                {
                  name: '攻防回应力 (Clash)',
                  val: stats.avgClash,
                  min: -3,
                  max: 4,
                  delta: stats.clashDelta,
                  desc: '接招拆解、反击对方推理断环与应对质询',
                  color: 'var(--pro-color)',
                },
                {
                  name: '逻辑锐度 (Logic)',
                  val: stats.avgLogic,
                  min: -2,
                  max: 4,
                  delta: stats.logicDelta,
                  desc: '比较基线、具体场景机制与归谬反例密度',
                  color: 'var(--con-color)',
                },
                {
                  name: '现场感染力 (Impact)',
                  val: stats.avgImpact,
                  min: 0,
                  max: 3,
                  delta: stats.impactDelta,
                  desc: '视角翻转、画面共情与一锤定音的金句爆发',
                  color: 'var(--accent-gold)',
                },
              ].map((dim) => {
                const pct = Math.max(
                  6,
                  Math.min(100, Math.round(((dim.val - dim.min) / (dim.max - dim.min)) * 100))
                );
                return (
                  <div
                    key={dim.name}
                    className="p-3.5"
                    style={{
                      backgroundColor: 'var(--bg-surface-2)',
                      borderRadius: 'var(--radius-card)',
                    }}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-xs font-black">{dim.name}</span>
                      {renderTrendBadge(dim.delta)}
                    </div>
                    <div className="mb-2 flex items-baseline justify-between">
                      <span className="font-display text-xl font-black" style={{ color: dim.color }}>
                        {dim.val.toFixed(1)}
                      </span>
                      <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        满分 {dim.max}.0
                      </span>
                    </div>
                    <div
                      className="mb-2 h-2 w-full overflow-hidden rounded-full"
                      style={{ backgroundColor: 'var(--bg-surface)' }}
                    >
                      <div
                        className="h-full rounded-full transition-all"
                        style={{ width: `${pct}%`, backgroundColor: dim.color }}
                      />
                    </div>
                    <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-muted)' }}>
                      {dim.desc}
                    </p>
                  </div>
                );
              })}
            </div>
          </section>

          {/* AI Coach Cross-Match Deep Growth Review */}
          <section className="arena-card p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-1.5 font-display text-base font-black">
                  <Sparkles className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
                  DeepSeek 主教练 · 整体成长深度复盘
                </h2>
                <p className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                  综合读取你全部 {records.length} 场的历史发言、三维得分走势与胜负记录，诊断进步与顽固短板
                </p>
              </div>

              <button
                onClick={handleGenerateReview}
                disabled={loadingReview}
                className="arena-btn flex items-center gap-1.5 px-4 py-2 text-xs font-black cursor-pointer disabled:opacity-50"
                style={{
                  backgroundColor: 'var(--accent-gold)',
                  color: '#111111',
                }}
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingReview ? 'animate-spin' : ''}`} />
                {loadingReview
                  ? 'DeepSeek 深度复盘中...'
                  : aiReview
                    ? aiReview.matchCountAtGeneration < records.length
                      ? `有新场次，更新复盘 (${records.length}场)`
                      : '重新生成复盘'
                    : '生成整体成长复盘'}
              </button>
            </div>

            {reviewError && (
              <div className="mb-3 rounded bg-red-500/15 px-3 py-2 text-xs text-red-400">
                {reviewError}
              </div>
            )}

            {aiReview ? (
              <div className="space-y-4">
                <div
                  className="p-4"
                  style={{
                    backgroundColor: 'var(--bg-surface-2)',
                    borderRadius: 'var(--radius-card)',
                    borderLeft: '4px solid var(--accent-gold)',
                  }}
                >
                  <div className="mb-1 flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 font-display text-base font-black">
                      <Award className="h-4 w-4" style={{ color: 'var(--accent-gold)' }} />
                      {aiReview.archetypeTitle}
                    </span>
                    <span className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                      基于 {aiReview.matchCountAtGeneration} 场战绩 ·{' '}
                      {formatDateTime(aiReview.generatedAt)}
                    </span>
                  </div>
                  <p className="text-sm leading-relaxed" style={{ color: 'var(--text-primary)' }}>
                    {aiReview.overallSummary}
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div
                    className="p-3.5"
                    style={{
                      backgroundColor: 'var(--bg-surface-2)',
                      borderRadius: 'var(--radius-card)',
                    }}
                  >
                    <div className="mb-2 text-xs font-black text-emerald-500">✅ 明显进步点</div>
                    <ul className="space-y-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {aiReview.growthHighlights.map((item, i) => (
                        <li key={i}>• {item}</li>
                      ))}
                    </ul>
                  </div>

                  <div
                    className="p-3.5"
                    style={{
                      backgroundColor: 'var(--bg-surface-2)',
                      borderRadius: 'var(--radius-card)',
                    }}
                  >
                    <div className="mb-2 text-xs font-black text-amber-500">⚠️ 顽固短板诊断</div>
                    <ul className="space-y-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {aiReview.recurringWeaknesses.map((item, i) => (
                        <li key={i}>• {item}</li>
                      ))}
                    </ul>
                  </div>

                  <div
                    className="p-3.5"
                    style={{
                      backgroundColor: 'var(--bg-surface-2)',
                      borderRadius: 'var(--radius-card)',
                    }}
                  >
                    <div className="mb-2 text-xs font-black" style={{ color: 'var(--pro-color)' }}>
                      🎯 下阶段刻意练习
                    </div>
                    <ul className="space-y-1.5 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                      {aiReview.nextTrainingPlan.map((item, i) => (
                        <li key={i}>• {item}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            ) : (
              <div
                className="p-5 text-center text-xs"
                style={{
                  backgroundColor: 'var(--bg-surface-2)',
                  borderRadius: 'var(--radius-card)',
                  color: 'var(--text-muted)',
                }}
              >
                点击上方「生成整体成长复盘」，让 DeepSeek 主教练通读你的全部历史场次，给出专属风格画像与实战提分路线。
              </div>
            )}
          </section>
        </div>
      ) : (
        /* TAB 2: MATCH HISTORY LIST */
        <section className="space-y-3">
          {records.map((r, idx) => {
            const matchNo = records.length - idx;
            const isWin = r.metrics.won;
            const isDraw = r.metrics.draw;
            const teammate = r.participants.find(
              (p) => p.side === r.playerSide && !p.isHuman
            );
            const opps = r.participants.filter((p) => p.side !== r.playerSide);

            return (
              <button
                key={r.id}
                onClick={() => setSelectedMatchId(r.id)}
                className="arena-card group flex w-full flex-col gap-3 p-4 text-left transition-transform hover:-translate-y-0.5 cursor-pointer sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 flex-1">
                  <div className="mb-1.5 flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-mono font-bold" style={{ color: 'var(--text-muted)' }}>
                      #{matchNo}
                    </span>
                    <span
                      className="px-2 py-0.5 font-black text-white"
                      style={{
                        backgroundColor: isWin ? '#10B981' : isDraw ? '#6B7280' : '#EF4444',
                        borderRadius: '4px',
                      }}
                    >
                      {isWin ? '胜' : isDraw ? '平' : '负'}
                    </span>
                    {r.metrics.isMvp && (
                      <span
                        className="px-1.5 py-0.5 font-black"
                        style={{
                          backgroundColor: 'var(--accent-gold)',
                          color: '#111111',
                          borderRadius: '4px',
                        }}
                      >
                        MVP
                      </span>
                    )}
                    <span style={{ color: 'var(--text-muted)' }}>
                      {formatDateTime(r.createdAt)} · 执{r.playerSide === 'pro' ? '正方' : '反方'} ·
                      队友 {teammate?.name || 'AI'} vs {opps.map((o) => o.name).join(' / ')}
                    </span>
                  </div>

                  <div className="truncate font-display text-base font-black">
                    {r.topic.title}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
                    <span>
                      总票{' '}
                      <strong style={{ color: 'var(--pro-color)' }}>正 {r.report.finalProVotes}</strong>
                      {' : '}
                      <strong style={{ color: 'var(--con-color)' }}>反 {r.report.finalConVotes}</strong>
                    </span>
                    <span>
                      个人拉票{' '}
                      <strong
                        style={{
                          color: r.metrics.playerTotalSwing >= 0 ? '#10B981' : '#EF4444',
                        }}
                      >
                        {r.metrics.playerTotalSwing >= 0
                          ? `+${r.metrics.playerTotalSwing}`
                          : r.metrics.playerTotalSwing}
                      </strong>
                    </span>
                    <span>
                      战力分 <strong style={{ color: 'var(--accent-gold)' }}>{r.metrics.compositeScore}</strong>
                    </span>
                  </div>
                </div>

                <div
                  className="flex shrink-0 items-center gap-1 text-xs font-bold"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <span>查看全场实录</span>
                  <ChevronRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" />
                </div>
              </button>
            );
          })}
        </section>
      )}
    </main>
  );
}
