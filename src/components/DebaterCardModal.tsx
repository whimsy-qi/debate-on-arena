import { useEffect, useRef, useState } from 'react';
import { ShieldAlert, Sparkles, Square, Volume2, X } from 'lucide-react';
import type { AgentProfile } from '../types/debate';

interface DebaterCardModalProps {
  agent: AgentProfile | null;
  isTeammate: boolean;
  isOpponent: boolean;
  myColor: string;
  oppColor: string;
  onClose: () => void;
  onSelectTeammate: (id: AgentProfile['id']) => void;
  onSelectOpponent: (id: AgentProfile['id']) => void;
}

export function DebaterCardModal({
  agent,
  isTeammate,
  isOpponent,
  myColor,
  oppColor,
  onClose,
  onSelectTeammate,
  onSelectOpponent,
}: DebaterCardModalProps) {
  const [playing, setPlaying] = useState(false);
  const [audioTip, setAudioTip] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    setPlaying(false);
    setAudioTip(null);
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
    };
  }, [agent?.id]);

  if (!agent) return null;

  const handleToggleVoiceIntro = () => {
    setAudioTip(null);
    if (playing && audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setPlaying(false);
      return;
    }

    const audio = new Audio(agent.voiceIntroUrl);
    audioRef.current = audio;
    audio.onended = () => setPlaying(false);
    audio.onerror = () => {
      setPlaying(false);
      setAudioTip(`语音文件待放入：public${agent.voiceIntroUrl}`);
    };
    setPlaying(true);
    audio.play().catch(() => {
      setPlaying(false);
      setAudioTip(`语音文件待放入：public${agent.voiceIntroUrl}`);
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="arena-card relative w-full max-w-md overflow-hidden"
        onClick={(e) => e.stopPropagation()}
        style={{ borderColor: agent.accentColor }}
      >
        <div
          className="relative px-6 pb-5 pt-6"
          style={{
            background: `linear-gradient(135deg, ${agent.accentColor}26 0%, transparent 72%)`,
            borderBottom: '1px solid var(--border-color)',
          }}
        >
          <button
            onClick={onClose}
            className="arena-btn absolute right-4 top-4 flex h-8 w-8 items-center justify-center cursor-pointer"
            style={{ backgroundColor: 'var(--bg-surface)' }}
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-4">
            <div
              className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl shadow-lg"
              style={{
                border: `2.5px solid ${agent.accentColor}`,
                backgroundColor: 'var(--bg-surface-2)',
              }}
            >
              <img
                src={agent.avatarUrl}
                alt={agent.name}
                className="h-full w-full object-cover"
              />
            </div>

            <div className="min-w-0">
              <div
                className="text-[10px] font-black tracking-widest uppercase"
                style={{ color: agent.accentColor }}
              >
                SWING DEBATER CARD · 辩手名片
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <h2 className="font-display text-2xl font-black">{agent.name}</h2>
                <span className="text-xs font-bold" style={{ color: 'var(--text-muted)' }}>
                  「{agent.codename}」
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                <span
                  className="inline-block px-2.5 py-0.5 text-[11px] font-black"
                  style={{
                    backgroundColor: `${agent.accentColor}22`,
                    color: agent.accentColor,
                    borderRadius: 'var(--radius-pill)',
                  }}
                >
                  {agent.archetype}
                </span>

                <button
                  type="button"
                  onClick={handleToggleVoiceIntro}
                  className="arena-btn inline-flex items-center gap-1 px-2.5 py-0.5 text-[11px] font-black cursor-pointer"
                  style={{
                    backgroundColor: playing ? agent.accentColor : 'var(--bg-surface)',
                    color: playing ? '#111111' : 'var(--text-primary)',
                    borderColor: agent.accentColor,
                  }}
                >
                  {playing ? (
                    <>
                      <Square className="h-2.5 w-2.5 fill-current" />
                      停止试听
                    </>
                  ) : (
                    <>
                      <Volume2 className="h-3 w-3" />
                      语音名片
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          <p
            className="mt-4 font-display text-sm font-bold italic leading-relaxed"
            style={{ color: 'var(--text-primary)' }}
          >
            “{agent.tagline}”
          </p>
          {audioTip && (
            <p className="mt-1.5 text-[11px]" style={{ color: 'var(--text-muted)' }}>
              {audioTip}
            </p>
          )}
        </div>

        <div className="space-y-4 p-6">
          <div>
            <div
              className="mb-2 flex items-center gap-1.5 text-xs font-black"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Sparkles className="h-3.5 w-3.5" style={{ color: agent.accentColor }} />
              招牌打法（新国辩方法论）
            </div>
            <ul className="space-y-2">
              {agent.signatureMoves.map((move, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2 text-xs leading-relaxed"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span
                    className="mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[10px] font-black"
                    style={{
                      backgroundColor: `${agent.accentColor}28`,
                      color: agent.accentColor,
                    }}
                  >
                    {idx + 1}
                  </span>
                  <span>{move}</span>
                </li>
              ))}
            </ul>
          </div>

          <div
            className="p-3"
            style={{
              backgroundColor: 'rgba(239, 68, 68, 0.1)',
              border: '1px solid rgba(239, 68, 68, 0.35)',
              borderRadius: 'var(--radius-card)',
            }}
          >
            <div className="flex items-center gap-1.5 text-xs font-black text-red-400">
              <ShieldAlert className="h-3.5 w-3.5" />
              破防死穴
            </div>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--text-secondary)' }}>
              {agent.weakness}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              onClick={() => {
                onSelectTeammate(agent.id);
                onClose();
              }}
              className="arena-btn py-2.5 text-xs font-black cursor-pointer"
              style={{
                backgroundColor: isTeammate ? myColor : 'var(--bg-surface-2)',
                borderColor: myColor,
                color: isTeammate ? '#ffffff' : 'var(--text-primary)',
              }}
            >
              {isTeammate ? '★ 已是我的队友' : '★ 选为我的队友'}
            </button>
            <button
              onClick={() => {
                onSelectOpponent(agent.id);
                onClose();
              }}
              disabled={isTeammate}
              className="arena-btn py-2.5 text-xs font-black cursor-pointer disabled:opacity-40"
              style={{
                backgroundColor: isOpponent ? oppColor : 'var(--bg-surface-2)',
                borderColor: oppColor,
                color: isOpponent ? '#ffffff' : 'var(--text-primary)',
              }}
            >
              {isOpponent ? '⚔ 已是对面对手' : '⚔ 派去对面当对手'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
