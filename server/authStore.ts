import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

export interface AuthUserPublic {
  id: string;
  username: string;
  displayName: string;
  createdAt: number;
}

interface StoredUser extends AuthUserPublic {
  passwordHash: string;
  salt: string;
}

interface StoredSession {
  token: string;
  userId: string;
  createdAt: number;
  expiresAt: number;
}

export const SESSION_COOKIE_NAME = 'debate_on_session';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const USER_ID_PATTERN = /^u_[a-f0-9]{16}$/;

function dataRoot(): string {
  return path.resolve(process.cwd(), 'server', 'data');
}

function usersFile(): string {
  return path.join(dataRoot(), 'users.json');
}

function sessionsFile(): string {
  return path.join(dataRoot(), 'sessions.json');
}

function userDir(userId: string): string {
  if (!USER_ID_PATTERN.test(userId)) {
    throw new Error('Invalid userId');
  }
  return path.join(dataRoot(), 'users', userId);
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, value: unknown): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(value, null, 2), 'utf-8');
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHex: string): boolean {
  const actual = Buffer.from(hashPassword(password, salt), 'hex');
  const expected = Buffer.from(expectedHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function toPublicUser(u: StoredUser): AuthUserPublic {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName,
    createdAt: u.createdAt,
  };
}

function parseCookies(cookieHeader: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}

export function setSessionCookie(res: ServerResponse, token: string): void {
  const maxAgeSec = Math.floor(SESSION_TTL_MS / 1000);
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAgeSec}`
  );
}

export function clearSessionCookie(res: ServerResponse): void {
  res.setHeader(
    'Set-Cookie',
    `${SESSION_COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
  );
}

export function getSessionToken(req: IncomingMessage): string | null {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[SESSION_COOKIE_NAME];
  return token && token.length >= 32 ? token : null;
}

function createSession(userId: string): string {
  const now = Date.now();
  const sessions = readJsonFile<StoredSession[]>(sessionsFile(), []).filter(
    (s) => s.expiresAt > now
  );
  const token = crypto.randomBytes(32).toString('hex');
  sessions.push({
    token,
    userId,
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
  });
  writeJsonFile(sessionsFile(), sessions);
  return token;
}

export function deleteSession(token: string | null): void {
  if (!token) return;
  const sessions = readJsonFile<StoredSession[]>(sessionsFile(), []);
  const next = sessions.filter((s) => s.token !== token);
  writeJsonFile(sessionsFile(), next);
}

export function resolveAuthenticatedUser(req: IncomingMessage): AuthUserPublic | null {
  const token = getSessionToken(req);
  if (!token) return null;
  const now = Date.now();
  const sessions = readJsonFile<StoredSession[]>(sessionsFile(), []);
  const session = sessions.find((s) => s.token === token && s.expiresAt > now);
  if (!session) return null;
  const users = readJsonFile<StoredUser[]>(usersFile(), []);
  const user = users.find((u) => u.id === session.userId);
  return user ? toPublicUser(user) : null;
}

export function registerUser(params: {
  username: string;
  password: string;
  displayName?: string;
}): { ok: true; user: AuthUserPublic; token: string } | { ok: false; error: string } {
  const usernameRaw = (params.username || '').trim();
  const usernameKey = usernameRaw.toLowerCase();
  const password = params.password || '';
  const displayName = (params.displayName || usernameRaw).trim().slice(0, 16);

  if (usernameRaw.length < 2 || usernameRaw.length > 20) {
    return { ok: false, error: '用户名长度需在 2~20 个字符之间' };
  }
  if (!/^[\u4e00-\u9fa5a-zA-Z0-9_-]+$/.test(usernameRaw)) {
    return { ok: false, error: '用户名仅支持中英文、数字、下划线或短横线' };
  }
  if (password.length < 4 || password.length > 64) {
    return { ok: false, error: '密码长度需在 4~64 位之间' };
  }

  const users = readJsonFile<StoredUser[]>(usersFile(), []);
  if (users.some((u) => u.username.toLowerCase() === usernameKey)) {
    return { ok: false, error: '该用户名已被注册，请换一个或直接登录' };
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const newUser: StoredUser = {
    id: `u_${crypto.randomBytes(8).toString('hex')}`,
    username: usernameRaw,
    displayName: displayName || usernameRaw,
    passwordHash: hashPassword(password, salt),
    salt,
    createdAt: Date.now(),
  };

  users.push(newUser);
  writeJsonFile(usersFile(), users);

  // Initialize isolated user data directory
  fs.mkdirSync(userDir(newUser.id), { recursive: true });
  const token = createSession(newUser.id);
  return { ok: true, user: toPublicUser(newUser), token };
}

export function loginUser(params: {
  username: string;
  password: string;
}): { ok: true; user: AuthUserPublic; token: string } | { ok: false; error: string } {
  const usernameKey = (params.username || '').trim().toLowerCase();
  const password = params.password || '';
  if (!usernameKey || !password) {
    return { ok: false, error: '请输入用户名和密码' };
  }

  const users = readJsonFile<StoredUser[]>(usersFile(), []);
  const user = users.find((u) => u.username.toLowerCase() === usernameKey);
  if (!user || !verifyPassword(password, user.salt, user.passwordHash)) {
    return { ok: false, error: '用户名或密码错误' };
  }

  const token = createSession(user.id);
  return { ok: true, user: toPublicUser(user), token };
}

/** Strictly isolated per-user match records */
export function readUserMatches(userId: string): unknown[] {
  const file = path.join(userDir(userId), 'matches.json');
  const data = readJsonFile<unknown[]>(file, []);
  return Array.isArray(data) ? data : [];
}

export function upsertUserMatch(userId: string, record: { id: string }): unknown[] {
  const existing = readUserMatches(userId) as { id?: string }[];
  const next = [record, ...existing.filter((r) => r.id !== record.id)].slice(0, 150);
  writeJsonFile(path.join(userDir(userId), 'matches.json'), next);
  return next;
}

export function deleteUserMatch(userId: string, matchId: string): unknown[] {
  const existing = readUserMatches(userId) as { id?: string }[];
  const next = existing.filter((r) => r.id !== matchId);
  writeJsonFile(path.join(userDir(userId), 'matches.json'), next);
  return next;
}

/** Strictly isolated per-user AI career review cache */
export function readUserCareerReview(userId: string): unknown | null {
  const file = path.join(userDir(userId), 'career_review.json');
  return readJsonFile<unknown | null>(file, null);
}

export function writeUserCareerReview(userId: string, review: unknown): void {
  writeJsonFile(path.join(userDir(userId), 'career_review.json'), review);
}

/** Per-user / per-key sliding-window rate limiter to protect LLM & TTS quotas */
const rateBuckets = new Map<string, number[]>();

export function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs = 60_000
): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const timestamps = (rateBuckets.get(key) || []).filter((t) => t > cutoff);
  if (timestamps.length >= maxRequests) {
    const oldest = timestamps[0];
    const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
    rateBuckets.set(key, timestamps);
    return { allowed: false, retryAfterSec };
  }
  timestamps.push(now);
  rateBuckets.set(key, timestamps);
  return { allowed: true, retryAfterSec: 0 };
}
