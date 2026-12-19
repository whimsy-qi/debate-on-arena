import { Volume2, VolumeX, RotateCcw, Trophy, LogOut } from 'lucide-react';
import { ARENA_THEME_LIST } from '../data/themes';
import type { ArenaThemeId, AuthUser, ScreenMode } from '../types/debate';

interface TopBarProps {
  theme: ArenaThemeId;
  onThemeChange: (theme: ArenaThemeId) => void;
  soundOn: boolean;
  onToggleSound: () => void;
  screen: ScreenMode;
  showVenueSwitcher: boolean;
  user: AuthUser;
  matchCount: number;
  onOpenCareer: () => void;
  onLogout: () => void;
  onBackToLobby: () => void;
}

export function TopBar({
  theme,
  onThemeChange,
  soundOn,
  onToggleSound,
  screen,
  showVenueSwitcher,
  user,
  matchCount,
  onOpenCareer,
  onLogout,
  onBackToLobby,
}: TopBarProps) {
  const isLight = theme === 'roundtable';

  return (
    <header
      className="sticky top-0 z-40 backdrop-blur-md"
      style={{
        backgroundColor: isLight
          ? 'rgba(246, 245, 242, 0.9)'
          : theme === 'parliament'
            ? 'rgba(15, 10, 8, 0.88)'
            : 'rgba(24, 28, 34, 0.88)',
        borderBottom: 'var(--border-width) solid var(--border-color)',
      }}
    >
      {theme === 'studio' && (
        <div className="studio-color-bars h-0.5 w-full opacity-80" />
      )}
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <button
            onClick={onBackToLobby}
            className="group flex items-center gap-2.5 text-left focus:outline-none cursor-pointer"
            title="返回抽题页"
          >
            <div
              className="flex h-8 w-8 items-center justify-center font-display text-base font-black"
              style={{
                background:
                  theme === 'studio'
                    ? 'linear-gradient(135deg, var(--pro-color), #27874D)'
                    : theme === 'roundtable'
                      ? 'var(--pro-color)'
                      : 'linear-gradient(135deg, #D5B06C, #8E6930)',
                color: theme === 'parliament' ? '#120D0A' : '#ffffff',
                borderRadius: 'var(--radius-pill)',
              }}
            >
              辩
            </div>
            <div className="flex items-center gap-1.5">
              <span className="font-display text-base font-black tracking-tight sm:text-lg">
                开辩！
              </span>
              <span
                className="text-[11px] font-bold tracking-widest uppercase"
                style={{ color: 'var(--text-muted)' }}
              >
                DEBATE ON!
              </span>
              {theme === 'studio' && screen === 'arena' && (
                <span className="ml-1 inline-flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[9px] font-black tracking-wider text-white">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />
                  ON AIR
                </span>
              )}
            </div>
          </button>

          {screen !== 'lobby' && (
            <button
              onClick={onBackToLobby}
              className="arena-btn ml-1 flex items-center gap-1 px-2.5 py-1 text-xs font-semibold cursor-pointer"
              style={{
                backgroundColor: 'var(--bg-surface-2)',
                color: 'var(--text-secondary)',
              }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              重抽辩题
            </button>
          )}
        </div>

        {/* Arena Theme Switcher: Hidden on clean Step 1/2 so first screen stays ultra-minimal */}
        {showVenueSwitcher && (
          <div className="flex items-center gap-1.5">
            <span
              className="mr-1 hidden text-xs font-semibold md:inline"
              style={{ color: 'var(--text-muted)' }}
            >
              赛场:
            </span>
            {ARENA_THEME_LIST.map((t) => {
              const active = t.id === theme;
              return (
                <button
                  key={t.id}
                  onClick={() => onThemeChange(t.id)}
                  className="arena-btn flex items-center gap-1.5 px-2.5 py-1 text-xs font-bold cursor-pointer"
                  style={{
                    backgroundColor: active
                      ? isLight
                        ? '#1A1A1A'
                        : 'var(--bg-elevated)'
                      : 'transparent',
                    borderColor: active
                      ? isLight
                        ? '#1A1A1A'
                        : 'var(--accent-gold)'
                      : 'var(--border-color)',
                    color: active ? '#ffffff' : 'var(--text-secondary)',
                  }}
                  title={t.description}
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: t.previewSwatches[1] }}
                  />
                  {t.name}
                </button>
              );
            })}
          </div>
        )}

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          <button
            onClick={onOpenCareer}
            className="arena-btn flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold cursor-pointer"
            style={{
              backgroundColor:
                screen === 'career'
                  ? isLight
                    ? '#1A1A1A'
                    : 'var(--bg-elevated)'
                  : 'var(--bg-surface-2)',
              borderColor:
                screen === 'career' ? 'var(--accent-gold)' : 'var(--border-color)',
              color:
                screen === 'career'
                  ? '#ffffff'
                  : 'var(--text-primary)',
            }}
            title="查看历史场次回顾与整体成长走势复盘"
          >
            <Trophy className="h-3.5 w-3.5" style={{ color: 'var(--accent-gold)' }} />
            <span>战绩档案</span>
            {matchCount > 0 && (
              <span
                className="rounded-full px-1.5 py-0.2 text-[10px] font-black"
                style={{
                  backgroundColor: 'var(--accent-gold)',
                  color: '#111111',
                }}
              >
                {matchCount}
              </span>
            )}
          </button>

          <button
            onClick={onToggleSound}
            className="arena-btn flex h-8 w-8 items-center justify-center cursor-pointer"
            style={{
              backgroundColor: 'var(--bg-surface-2)',
              color: soundOn ? 'var(--text-primary)' : 'var(--text-muted)',
            }}
            title={soundOn ? '关闭音效' : '开启音效'}
          >
            {soundOn ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
          </button>

          {/* Current User Identity + Switch/Logout */}
          <div
            className="flex items-center gap-1.5 rounded-full py-1 pl-2.5 pr-1.5 text-xs"
            style={{
              backgroundColor: 'var(--bg-surface-2)',
              border: 'var(--border-width) solid var(--border-color)',
            }}
          >
            <span
              className="max-w-[84px] truncate font-bold"
              style={{ color: 'var(--text-primary)' }}
              title={`当前辩手：${user.displayName} (@${user.username})`}
            >
              {user.displayName}
            </span>
            <button
              onClick={onLogout}
              className="flex h-6 w-6 items-center justify-center rounded-full transition-colors hover:bg-red-500/15 hover:text-red-500 cursor-pointer"
              style={{ color: 'var(--text-muted)' }}
              title="退出 / 切换辩手账号"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
