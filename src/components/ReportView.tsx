import { useRef, useState } from 'react';
import { toPng } from 'html-to-image';
import { Crown, Download, RotateCcw, Swords, Quote, Sparkles, TrendingUp } from 'lucide-react';
import { ARENA_THEMES } from '../data/themes';
import type {
  ArenaThemeId,
  FinalReport,
  MatchParticipant,
  Side,
  TopicItem,
} from '../types/debate';

interface ReportViewProps {
  theme: ArenaThemeId;
  topic: TopicItem;
  playerSide: Side;
  participants: MatchParticipant[];
  report: FinalReport;
  onRematch: () => void;
  onOpenCareer: () => void;
  onBackToLobby: () => void;
}

export function ReportView({
  theme,
  topic,
  playerSide,
  participants,
  report,
  onRematch,
  onOpenCareer,
  onBackToLobby,
}: ReportViewProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);

  const playerWon = report.winnerSide === playerSide;
  const isDraw = report.winnerSide === 'draw';
  const themeMeta = ARENA_THEMES[theme];

  const handleDownloadPng = async () => {
    if (!cardRef.current) return;
    setDownloading(true);
    try {
      const dataUrl = await toPng(cardRef.current, {
        cacheBust: true,
        pixelRatio: 2,
      });
      const link = document.createElement('a');
      link.download = `开辩DebateOn-战报-${Date.now()}.png`;
      link.href = dataUrl;
      link.click();
    } catch {
      // Fallback gracefully if canvas export fails
      window.print();
    } finally {
      setDownloading(false);
    }
  };

  // Build SVG Vote Timeline coordinates (70 live audience votes scale)
  const svgW = 540;
  const svgH = 140;
  const padX = 28;
  const padY = 16;
  const points = report.voteTimeline;
  const coords = points.map((pt, idx) => {
    const x =
      points.length <= 1
        ? padX
        : padX + (idx / (points.length - 1)) * (svgW - padX * 2);
    const y = padY + ((70 - pt.proVotes) / 70) * (svgH - padY * 2);
    return { ...pt, x, y };
  });
  const polylineStr = coords.map((c) => `${c.x},${c.y}`).join(' ');
  const baselineY = padY + ((70 - report.initialProAudience) / 70) * (svgH - padY * 2);

  return (
    <main className="mx-auto max-w-4xl px-4 pb-16 pt-6">
      {/* Capturable Battle Report Card */}
      <div
        ref={cardRef}
        className="arena-card overflow-hidden p-6 sm:p-8"
        style={{
          backgroundColor: 'var(--bg-surface)',
        }}
      >
        {/* Top Stamp Header */}
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <span
              className="px-2.5 py-0.5 font-display text-xs font-black"
              style={{
                backgroundColor: 'var(--accent-gold)',
                color: '#111111',
                borderRadius: 'var(--radius-pill)',
              }}
            >
              开辩！DEBATE ON! · 战报
            </span>
            <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
              {themeMeta.name} ({themeMeta.enName})
            </span>
          </div>
          <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
            一开口，全场跑票
          </span>
        </div>

        {/* Verdict Hero */}
        <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="mb-1 flex items-center gap-2">
              <span
                className="font-display text-3xl font-black sm:text-4xl"
                style={{
                  color: isDraw
                    ? 'var(--accent-gold)'
                    : playerWon
                      ? 'var(--pro-color)'
                      : 'var(--con-color)',
                }}
              >
                {isDraw ? '平局收场！' : playerWon ? '翻盘胜出！' : '惜败一筹'}
              </span>
              {report.playerIsMvp && (
                <span
                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-black"
                  style={{
                    backgroundColor: 'var(--accent-gold)',
                    color: '#111111',
                    borderRadius: 'var(--radius-pill)',
                  }}
                >
                  <Crown className="h-3.5 w-3.5" />
                  {playerWon ? '全场 MVP' : '败方 MVP！'}
                </span>
              )}
            </div>
            <h1 className="font-display text-base font-bold sm:text-lg">
              辩题：{topic.title}
            </h1>
          </div>

          <div
            className="flex items-center gap-4 px-5 py-3"
            style={{
              backgroundColor: 'var(--bg-surface-2)',
              border: 'var(--border-width) solid var(--border-color)',
              borderRadius: 'var(--radius-card)',
            }}
          >
            <div className="text-center">
              <div className="text-[10px] font-bold" style={{ color: 'var(--pro-color)' }}>
                正方
              </div>
              <div
                className="font-display text-3xl font-black"
                style={{ color: 'var(--pro-color)' }}
              >
                {report.finalProVotes}
              </div>
            </div>
            <div className="font-display text-lg font-black" style={{ color: 'var(--text-muted)' }}>
              :
            </div>
            <div className="text-center">
              <div className="text-[10px] font-bold" style={{ color: 'var(--con-color)' }}>
                反方
              </div>
              <div
                className="font-display text-3xl font-black"
                style={{ color: 'var(--con-color)' }}
              >
                {report.finalConVotes}
              </div>
            </div>
          </div>
        </div>

        {/* Player Title + Best Quote */}
        <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-12">
          <div
            className="flex flex-col justify-between p-4 md:col-span-5"
            style={{
              backgroundColor: 'var(--accent-gold-soft)',
              border: 'var(--border-width) solid var(--accent-gold)',
              borderRadius: 'var(--radius-card)',
            }}
          >
            <div>
              <div className="text-[11px] font-bold" style={{ color: 'var(--text-secondary)' }}>
                你的本场辩风称号
              </div>
              <div
                className="mt-1 font-display text-2xl font-black"
                style={{ color: theme === 'roundtable' ? '#8A5B0B' : 'var(--accent-gold)' }}
              >
                「{report.playerStyleTitle}」
              </div>
            </div>
            <div className="mt-4 text-xs" style={{ color: 'var(--text-primary)' }}>
              全场最佳辩手（MVP）：
              <strong className="ml-1">
                {report.mvpName}（{report.mvpSide === 'pro' ? '正方' : '反方'}）
              </strong>
            </div>
          </div>

          <div
            className="flex flex-col justify-between p-4 md:col-span-7"
            style={{
              backgroundColor: 'var(--bg-surface-2)',
              border: 'var(--border-width) solid var(--border-color)',
              borderRadius: 'var(--radius-card)',
            }}
          >
            <div>
              <div
                className="mb-1 flex items-center gap-1 text-[11px] font-bold"
                style={{ color: 'var(--text-muted)' }}
              >
                <Quote className="h-3.5 w-3.5" />
                本场最高光金句
              </div>
              <p className="font-display text-base font-black leading-relaxed">
                “{report.playerBestQuote}”
              </p>
            </div>
            <p className="mt-3 text-xs" style={{ color: 'var(--text-secondary)' }}>
              <Sparkles className="mr-1 inline h-3.5 w-3.5" style={{ color: 'var(--accent-gold)' }} />
              复盘锦囊：{report.tacticalTakeaway}
            </p>
          </div>
        </div>

        {/* Vote Swing Curve Chart */}
        <div
          className="mb-6 p-4"
          style={{
            backgroundColor: 'var(--bg-surface-2)',
            border: 'var(--border-width) solid var(--border-color)',
            borderRadius: 'var(--radius-card)',
          }}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
            <span>
              70 观众跑票走势（开场基准 {report.initialProAudience}:{70 - report.initialProAudience} ｜ 净跑票{' '}
              {report.netSwingPro >= 0 ? `正 +${report.netSwingPro}` : `反 +${Math.abs(report.netSwingPro)}`}）
            </span>
            <span style={{ color: 'var(--text-muted)' }}>
              观众 {report.finalProAudience}:{report.finalConAudience} + 评委 {report.judgeProVotes}:{report.judgeConVotes}
            </span>
          </div>
          <svg viewBox={`0 0 ${svgW} ${svgH}`} className="h-32 w-full overflow-visible">
            {/* Initial Pre-Debate Baseline */}
            <line
              x1={padX}
              y1={baselineY}
              x2={svgW - padX}
              y2={baselineY}
              stroke="var(--text-muted)"
              strokeDasharray="4 4"
              strokeOpacity="0.55"
            />
            <text x={2} y={baselineY + 4} fill="var(--text-muted)" fontSize="9.5" fontWeight="bold">
              基准
            </text>

            {/* Swing Line */}
            <polyline
              fill="none"
              stroke="var(--accent-gold)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={polylineStr}
            />

            {/* Turn dots */}
            {coords.map((c, idx) => (
              <g key={idx}>
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={idx === coords.length - 1 ? 5.5 : 3.5}
                  fill={c.proVotes >= report.initialProAudience ? 'var(--pro-color)' : 'var(--con-color)'}
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              </g>
            ))}
          </svg>

          {/* 4-Round Stage Win Badges (新国辩环节票) */}
          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-[11px]">
            <span className="font-bold" style={{ color: 'var(--text-muted)' }}>
              环节胜负：
            </span>
            {report.roundWinners.map((w, idx) => (
              <span
                key={idx}
                className="px-2 py-0.5 font-black"
                style={{
                  backgroundColor:
                    w === 'pro'
                      ? 'var(--pro-soft)'
                      : w === 'con'
                        ? 'var(--con-soft)'
                        : 'var(--bg-surface)',
                  color:
                    w === 'pro'
                      ? 'var(--pro-color)'
                      : w === 'con'
                        ? 'var(--con-color)'
                        : 'var(--text-muted)',
                  borderRadius: '4px',
                }}
              >
                R{idx + 1} {w === 'pro' ? '正胜' : w === 'con' ? '反胜' : '平'}
              </span>
            ))}
          </div>

          {/* Individual MVP leaderboard */}
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[...participants]
              .sort((a, b) => b.mvpVotes - a.mvpVotes)
              .map((p, idx) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between px-2.5 py-1.5 text-xs"
                  style={{
                    backgroundColor: 'var(--bg-surface)',
                    border: 'var(--border-width) solid var(--border-color)',
                    borderRadius: 'var(--radius-card)',
                  }}
                >
                  <span className="truncate font-bold">
                    {idx === 0 ? '👑 ' : ''}
                    {p.name}
                    {p.isHuman ? '(你)' : ''}
                  </span>
                  <span
                    className="font-display font-black"
                    style={{
                      color: p.side === 'pro' ? 'var(--pro-color)' : 'var(--con-color)',
                    }}
                  >
                    +{p.mvpVotes}
                  </span>
                </div>
              ))}
          </div>
        </div>

        {/* 3 Judges' Verdicts */}
        <div>
          <div className="mb-2.5 text-xs font-black" style={{ color: 'var(--text-secondary)' }}>
            3 位现场评委亮票复盘
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {report.judges.map((j) => (
              <div
                key={j.judgeName}
                className="p-3.5"
                style={{
                  backgroundColor: 'var(--bg-surface-2)',
                  border: 'var(--border-width) solid var(--border-color)',
                  borderRadius: 'var(--radius-card)',
                }}
              >
                <div className="mb-2 flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="text-base">{j.judgeIcon}</span>
                    <div>
                      <div className="text-xs font-black">{j.judgeName}</div>
                      <div className="text-[10px]" style={{ color: 'var(--text-muted)' }}>
                        {j.judgeTitle}
                      </div>
                    </div>
                  </div>
                  <span
                    className="px-2 py-0.5 text-[10px] font-black text-white"
                    style={{
                      backgroundColor:
                        j.votedSide === 'pro' ? 'var(--pro-color)' : 'var(--con-color)',
                      borderRadius: '4px',
                    }}
                  >
                    投给{j.votedSide === 'pro' ? '正方' : '反方'}
                  </span>
                </div>
                <p className="text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
                  “{j.comment}”
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Action Footer */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs" style={{ color: 'var(--text-muted)' }}>
          小贴士：点右上角切换不同赛场皮肤，战报海报样式也会实时跟着变！
        </p>

        <div className="flex flex-wrap gap-2.5">
          <button
            onClick={onOpenCareer}
            className="arena-btn flex items-center gap-1.5 px-4 py-2 text-xs font-bold cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-gold-soft)',
              borderColor: 'var(--accent-gold)',
              color: theme === 'roundtable' ? '#8A5B0B' : 'var(--accent-gold)',
            }}
          >
            <TrendingUp className="h-3.5 w-3.5" />
            战绩与成长走势
          </button>

          <button
            onClick={handleDownloadPng}
            disabled={downloading}
            className="arena-btn flex items-center gap-1.5 px-4 py-2.5 text-xs font-black cursor-pointer"
            style={{
              backgroundColor: 'var(--accent-gold)',
              color: '#111111',
            }}
          >
            <Download className="h-4 w-4" />
            {downloading ? '导出战报中...' : '保存战报 PNG'}
          </button>

          <button
            onClick={onRematch}
            className="arena-btn flex items-center gap-1.5 px-4 py-2.5 text-xs font-black cursor-pointer"
            style={{
              backgroundColor: 'var(--pro-color)',
              color: '#ffffff',
            }}
          >
            <Swords className="h-4 w-4" />
            原班复仇再来一局
          </button>

          <button
            onClick={onBackToLobby}
            className="arena-btn flex items-center gap-1.5 px-4 py-2.5 text-xs font-bold cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface-2)',
              color: 'var(--text-primary)',
            }}
          >
            <RotateCcw className="h-4 w-4" />
            换题换阵容
          </button>
        </div>
      </div>
    </main>
  );
}
