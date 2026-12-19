import { useState, type FormEvent } from 'react';
import { loginAccount, registerAccount } from '../services/auth';
import type { ArenaThemeId, AuthUser } from '../types/debate';

interface AuthGateProps {
  theme: ArenaThemeId;
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthGate({ theme, onAuthenticated }: AuthGateProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isLight = theme === 'roundtable';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);
    setSubmitting(true);
    try {
      const cleanName = username.trim();
      const user =
        mode === 'login'
          ? await loginAccount({ username: cleanName, password })
          : await registerAccount({
              username: cleanName,
              password,
              displayName: cleanName,
            });
      onAuthenticated(user);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : '操作失败，请重试');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="arena-backdrop relative flex min-h-screen items-center justify-center overflow-hidden px-5 py-12">
      {/* Soft subtle ambient glow */}
      <div
        className="pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 rounded-full blur-3xl"
        style={{
          background:
            'radial-gradient(circle, var(--pro-soft) 0%, transparent 70%)',
          opacity: isLight ? 0.55 : 0.35,
        }}
      />

      <div className="relative z-10 w-full max-w-[340px]">
        {/* Minimal Brand Mark */}
        <div className="mb-9 text-center">
          <div
            className="mx-auto mb-4 flex h-11 w-11 items-center justify-center font-display text-lg font-black"
            style={{
              background:
                theme === 'parliament'
                  ? 'linear-gradient(135deg, #D5B06C, #8E6930)'
                  : 'var(--pro-color)',
              color: theme === 'parliament' ? '#120D0A' : '#ffffff',
              borderRadius: '13px',
            }}
          >
            辩
          </div>
          <h1 className="font-display text-2xl font-black tracking-tight">
            开辩！
          </h1>
          <p
            className="mt-1 text-[11px] font-semibold tracking-[0.26em] uppercase"
            style={{ color: 'var(--text-muted)' }}
          >
            DEBATE ON
          </p>
        </div>

        {/* Ultra-Clean Form Surface */}
        <form onSubmit={handleSubmit} className="space-y-3">
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="辩手昵称 / 用户名"
            autoComplete="username"
            required
            className="w-full px-4 py-3 text-sm outline-none transition-colors"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: '12px',
              color: 'var(--text-primary)',
            }}
          />

          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={mode === 'register' ? '设置密码（至少 4 位）' : '密码'}
            autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
            required
            className="w-full px-4 py-3 text-sm outline-none transition-colors"
            style={{
              backgroundColor: 'var(--bg-surface)',
              border: '1px solid var(--border-color)',
              borderRadius: '12px',
              color: 'var(--text-primary)',
            }}
          />

          {errorMsg && (
            <p className="px-1 pt-0.5 text-center text-xs font-medium text-red-500">
              {errorMsg}
            </p>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="mt-1 w-full py-3 font-display text-sm font-black tracking-wide transition-opacity hover:opacity-90 disabled:opacity-50 cursor-pointer"
            style={{
              backgroundColor:
                theme === 'parliament'
                  ? 'var(--accent-gold)'
                  : isLight
                    ? '#18181B'
                    : 'var(--pro-color)',
              color: theme === 'parliament' ? '#120D0A' : '#ffffff',
              borderRadius: '12px',
            }}
          >
            {submitting
              ? '请稍候…'
              : mode === 'login'
                ? '登录'
                : '注册并入场'}
          </button>
        </form>

        {/* Quiet Single-Line Mode Switch */}
        <div className="mt-6 text-center text-xs" style={{ color: 'var(--text-muted)' }}>
          {mode === 'login' ? (
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setErrorMsg(null);
              }}
              className="transition-colors hover:underline cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              还没有账号？<span className="font-bold">立即注册</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
              }}
              className="transition-colors hover:underline cursor-pointer"
              style={{ color: 'var(--text-secondary)' }}
            >
              已有账号？<span className="font-bold">直接登录</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
