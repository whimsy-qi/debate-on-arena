import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import fs from 'node:fs';
import path from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  checkRateLimit,
  clearSessionCookie,
  deleteSession,
  deleteUserMatch,
  getSessionToken,
  loginUser,
  readUserCareerReview,
  readUserMatches,
  registerUser,
  resolveAuthenticatedUser,
  setSessionCookie,
  upsertUserMatch,
  writeUserCareerReview,
} from './server/authStore';

interface RawTopic {
  id: string;
  title: string;
  proStance: string;
  conStance: string;
  category: 'philosophy' | 'life';
  sourceTag?: string;
  hook: string;
  recommendedTheme: 'studio' | 'roundtable' | 'parliament';
}

function loadServerTopics(): RawTopic[] {
  const filePath = path.resolve(process.cwd(), 'server', 'topics.json');
  const content = fs.readFileSync(filePath, 'utf-8');
  return JSON.parse(content) as RawTopic[];
}

function loadLocalEnv(): Record<string, string> {
  const envMap: Record<string, string> = {};
  const envPath = path.resolve(process.cwd(), '.env.local');
  if (!fs.existsSync(envPath)) return envMap;
  const lines = fs.readFileSync(envPath, 'utf-8').replace(/^\uFEFF/, '').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      envMap[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
    }
  }
  return envMap;
}

async function readJsonBody<T>(req: IncomingMessage): Promise<T> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf-8')) as T;
}

function backendApiPlugin(): Plugin {
  const handleTopicsApi = (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'GET') {
      res.statusCode = 405;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }

    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const allTopics = loadServerTopics();
      const category = url.searchParams.get('category') || 'all';
      const excludeRaw = url.searchParams.get('exclude') || '';
      const excludeSet = new Set(
        excludeRaw
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      );

      const filtered =
        category === 'philosophy' || category === 'life'
          ? allTopics.filter((t) => t.category === category)
          : allTopics;

      if (url.pathname === '/stats') {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            total: allTopics.length,
            philosophy: allTopics.filter((t) => t.category === 'philosophy').length,
            life: allTopics.filter((t) => t.category === 'life').length,
          })
        );
        return;
      }

      let candidates = filtered.filter((t) => !excludeSet.has(t.id));
      let cycled = false;
      if (candidates.length === 0) {
        candidates = filtered;
        cycled = true;
      }

      const picked = candidates[Math.floor(Math.random() * candidates.length)];
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          topic: picked,
          remaining: Math.max(0, candidates.length - 1),
          total: filtered.length,
          cycled,
        })
      );
    } catch (err) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Failed to load topics',
        })
      );
    }
  };

  // Global concurrency=1 FIFO lock for Seed-TTS 3.0 (personal keys allow 1 concurrent request)
  let ttsQueueTail: Promise<void> = Promise.resolve();
  const enqueueSerialTts = <T,>(task: () => Promise<T>): Promise<T> => {
    const result = ttsQueueTail.then(task, task);
    ttsQueueTail = result.then(
      () => new Promise<void>((r) => setTimeout(r, 140)),
      () => new Promise<void>((r) => setTimeout(r, 140))
    );
    return result;
  };

  /** Volcengine Doubao Speech V3 TTS Proxy:
   *  1) Primary: New Seed-TTS 3.0 real-time HTTP streaming (voice.cn-beijing.volces.com) -> sub-second TTFA!
   *  2) Auto-fallback: Legacy openspeech /api/v3/tts/create (serialized concurrency=1) if streaming 3.0 not yet activated.
   */
  const handleTtsProxy = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST' && req.method !== 'GET') {
      res.statusCode = 405;
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }

    const authedUser = resolveAuthenticatedUser(req);
    if (!authedUser) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: '请先登录后再使用语音播报' }));
      return;
    }

    const rate = checkRateLimit(`tts:${authedUser.id}`, 60, 60_000);
    if (!rate.allowed) {
      res.statusCode = 429;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: `语音请求过于频繁，请 ${rate.retryAfterSec} 秒后再试` }));
      return;
    }

    let clientAborted = false;
    const upstreamAbort = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded) {
        clientAborted = true;
        upstreamAbort.abort();
      }
    });

    try {
      const localEnv = loadLocalEnv();
      let body: {
        text?: string;
        speaker?: string;
        ttsApiKey?: string;
        ttsAppId?: string;
        ttsAccessToken?: string;
        ttsResourceId?: string;
      } = {};

      if (req.method === 'GET') {
        const parsedUrl = new URL(req.url || '/', 'http://localhost');
        body = {
          text: parsedUrl.searchParams.get('text') || '',
          speaker: parsedUrl.searchParams.get('speaker') || '',
        };
      } else {
        body = await readJsonBody(req);
      }

      const text = (body.text || '')
        .replace(/[*_~`#>|]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const speaker = (body.speaker || '').trim();
      if (!text || !speaker) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Missing text or speaker' }));
        return;
      }

      const speechApiKey = (body.ttsApiKey || localEnv.VOLC_SPEECH_API_KEY || '').trim();
      const appId = (body.ttsAppId || localEnv.VOLC_TTS_APP_ID || '').trim();
      const accessToken = (body.ttsAccessToken || localEnv.VOLC_TTS_ACCESS_TOKEN || '').trim();

      if (!speechApiKey && (!appId || !accessToken)) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            error: '尚未配置豆包语音控制台 API Key（请在设置 → 火山语音 TTS 填写）',
          })
        );
        return;
      }

      if (speechApiKey) {
        // 1) Try new Seed-TTS 3.0 low-latency JSONL streaming endpoint first!
        try {
          const streamUrl = `https://voice.cn-beijing.volces.com/api/v3/text-to-speech/${encodeURIComponent(
            speaker
          )}/streaming`;
          const streamRes = await fetch(streamUrl, {
            method: 'POST',
            signal: upstreamAbort.signal,
            headers: {
              'Content-Type': 'application/json',
              'X-Api-Key': speechApiKey,
            },
            body: JSON.stringify({
              text,
              model_id: 'doubao-seed-tts-3.0',
              output_format: { format: 'mp3', sample_rate: 24000 },
              voice_settings: { fidelity_boost: false, similarity_boost: true },
            }),
          });

          if (streamRes.ok && streamRes.body) {
            res.statusCode = 200;
            res.setHeader('Content-Type', 'audio/mpeg');
            res.setHeader('Transfer-Encoding', 'chunked');
            res.setHeader('Cache-Control', 'no-store');
            res.setHeader('X-Tts-Mode', 'seed-tts-3.0-streaming');

            const reader = streamRes.body.getReader();
            const decoder = new TextDecoder();
            let lineBuf = '';

            while (true) {
              if (clientAborted || res.writableEnded) {
                reader.cancel().catch(() => {});
                return;
              }
              const { value, done } = await reader.read();
              if (done) break;
              lineBuf += decoder.decode(value, { stream: true });

              let nl: number;
              while ((nl = lineBuf.indexOf('\n')) !== -1) {
                const line = lineBuf.slice(0, nl).trim();
                lineBuf = lineBuf.slice(nl + 1);
                if (!line) continue;
                try {
                  const obj = JSON.parse(line) as {
                    event?: string;
                    audio?: string;
                    chunk?: string;
                    data?: string | { audio?: string };
                  };
                  const b64 =
                    obj.audio ||
                    obj.chunk ||
                    (typeof obj.data === 'string' ? obj.data : obj.data?.audio);
                  if (b64 && !clientAborted && !res.writableEnded) {
                    res.write(Buffer.from(b64, 'base64'));
                  }
                } catch {
                  // skip malformed partial line
                }
              }
            }

            if (lineBuf.trim()) {
              try {
                const obj = JSON.parse(lineBuf.trim()) as {
                  audio?: string;
                  chunk?: string;
                  data?: string | { audio?: string };
                };
                const b64 =
                  obj.audio ||
                  obj.chunk ||
                  (typeof obj.data === 'string' ? obj.data : obj.data?.audio);
                if (b64 && !clientAborted && !res.writableEnded) {
                  res.write(Buffer.from(b64, 'base64'));
                }
              } catch {
                // ignore
              }
            }

            if (!res.writableEnded) {
              res.end();
            }
            return;
          }
          // If 403 (not activated yet on console), seamlessly fall through to openspeech /api/v3/tts/create
        } catch (err) {
          if (clientAborted || upstreamAbort.signal.aborted) return;
          // Fall through to legacy openspeech endpoint
        }

        // 2) Fallback: openspeech /api/v3/tts/create (strictly serialized concurrency = 1)
        await enqueueSerialTts(async () => {
          if (clientAborted || res.writableEnded) return;

          let lastStatus = 502;
          let lastRaw = 'TTS 3.0 合成失败';

          for (let attempt = 1; attempt <= 3; attempt++) {
            if (clientAborted || res.writableEnded) return;

            let upstream: Response;
            try {
              upstream = await fetch(
                'https://openspeech.bytedance.com/api/v3/tts/create',
                {
                  method: 'POST',
                  signal: upstreamAbort.signal,
                  headers: {
                    'Content-Type': 'application/json',
                    'X-Api-Key': speechApiKey,
                  },
                  body: JSON.stringify({
                    model: body.ttsResourceId?.trim() || 'seed-tts-3.0',
                    text_prompt: text,
                    references: [{ speaker }],
                    audio_config: {
                      format: 'mp3',
                      sample_rate: 24000,
                    },
                  }),
                }
              );
            } catch (err) {
              if (clientAborted || upstreamAbort.signal.aborted) return;
              throw err;
            }

            lastStatus = upstream.status || 502;
            lastRaw = await upstream.text();

            if (upstream.ok) {
              const parsed = JSON.parse(lastRaw) as {
                audio?: string;
                url?: string;
                message?: string;
              };
              if (parsed.audio) {
                const mp3 = Buffer.from(parsed.audio, 'base64');
                if (!clientAborted && !res.writableEnded) {
                  res.statusCode = 200;
                  res.setHeader('Content-Type', 'audio/mpeg');
                  res.end(mp3);
                }
                return;
              }
              if (parsed.url) {
                const audioRes = await fetch(parsed.url);
                const mp3 = Buffer.from(await audioRes.arrayBuffer());
                if (!clientAborted && !res.writableEnded) {
                  res.statusCode = 200;
                  res.setHeader('Content-Type', 'audio/mpeg');
                  res.end(mp3);
                }
                return;
              }
            }

            if (lastStatus === 429 && attempt < 3) {
              await new Promise((r) => setTimeout(r, 900 * attempt));
              continue;
            }
            break;
          }

          if (!clientAborted && !res.writableEnded) {
            res.statusCode = lastStatus;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                error: `TTS 3.0 (${lastStatus}): ${lastRaw.slice(0, 180)}`,
              })
            );
          }
        });
        return;
      }

      // Fallback path if user supplies AppID + Access Token for unidirectional v3
      const resourceCandidates = body.ttsResourceId?.trim()
        ? [body.ttsResourceId.trim()]
        : ['seed-icl-2.0', 'seed-icl-1.0', 'volc.megatts.default', 'seed-tts-2.0'];

      let lastError = 'TTS 合成失败';

      for (const resourceId of resourceCandidates) {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          'X-Api-Resource-Id': resourceId,
          'X-Api-App-Key': appId,
          'X-Api-Access-Key': accessToken,
        };

        const upstream = await fetch(
          'https://openspeech.bytedance.com/api/v3/tts/unidirectional',
          {
            method: 'POST',
            headers,
            body: JSON.stringify({
              user: { uid: 'swing-debate-user' },
              req_params: {
                text,
                speaker,
                audio_params: {
                  format: 'mp3',
                  sample_rate: 24000,
                },
              },
            }),
          }
        );

        const rawText = await upstream.text();
        if (!upstream.ok) {
          lastError = `(${upstream.status} / ${resourceId}) ${rawText.slice(0, 180)}`;
          if (upstream.status === 401) break;
          continue;
        }

        const audioBuffers: Buffer[] = [];
        const lines = rawText.split(/\r?\n/).filter((l) => l.trim().length > 0);
        for (const line of lines) {
          try {
            const cleaned = line.startsWith('data:') ? line.slice(5).trim() : line;
            if (!cleaned || cleaned === '[DONE]') continue;
            const frame = JSON.parse(cleaned) as {
              code?: number;
              message?: string;
              data?: string;
            };
            if (frame.data) {
              audioBuffers.push(Buffer.from(frame.data, 'base64'));
            } else if (frame.code && frame.code !== 0 && frame.code !== 20000000) {
              lastError = `(${frame.code} / ${resourceId}) ${frame.message || '合成错误'}`;
            }
          } catch {
            // Skip non-JSON framing lines
          }
        }

        if (audioBuffers.length > 0) {
          const mp3 = Buffer.concat(audioBuffers);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'audio/mpeg');
          res.end(mp3);
          return;
        }
      }

      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: lastError }));
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'TTS proxy error',
        })
      );
    }
  };

  const handleLlmProxy = async (req: IncomingMessage, res: ServerResponse) => {
    if (req.method !== 'POST') {
      res.statusCode = 405;
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
      return;
    }

    const authedUser = resolveAuthenticatedUser(req);
    if (!authedUser) {
      res.statusCode = 401;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: '请先登录后再开启 AI 辩论' }));
      return;
    }

    const rate = checkRateLimit(`llm:${authedUser.id}`, 40, 60_000);
    if (!rate.allowed) {
      res.statusCode = 429;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({ error: `请求过于频繁，请 ${rate.retryAfterSec} 秒后再试` }));
      return;
    }

    try {
      const localEnv = loadLocalEnv();
      const { baseUrl, apiKey, payload } = await readJsonBody<{
        baseUrl: string;
        apiKey?: string;
        payload: Record<string, unknown>;
      }>(req);

      if (!baseUrl || !/^https?:\/\//i.test(baseUrl)) {
        res.statusCode = 400;
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ error: 'Invalid baseUrl' }));
        return;
      }

      const resolvedApiKey = (apiKey || localEnv.DEEPSEEK_API_KEY || '').trim();
      const normalized = baseUrl.replace(/\/+$/, '');
      const targetUrl = normalized.endsWith('/chat/completions')
        ? normalized
        : `${normalized}/chat/completions`;

      const upstream = await fetch(targetUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(resolvedApiKey ? { Authorization: `Bearer ${resolvedApiKey}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      res.statusCode = upstream.status;
      const contentType = upstream.headers.get('content-type');
      if (contentType) {
        res.setHeader('Content-Type', contentType);
      }

      if (!upstream.body) {
        const text = await upstream.text();
        res.end(text);
        return;
      }

      const reader = upstream.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        res.write(Buffer.from(value));
      }
      res.end();
    } catch (err) {
      res.statusCode = 502;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Upstream LLM proxy error',
        })
      );
    }
  };

  /** Multi-user Auth API (/api/auth/me | /register | /login | /logout) */
  const handleAuthApi = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const urlPath = (req.url || '/').split('?')[0];
    const clientIp = String(req.socket.remoteAddress || 'local');

    try {
      if (urlPath === '/me' && req.method === 'GET') {
        const user = resolveAuthenticatedUser(req);
        res.statusCode = 200;
        res.end(JSON.stringify({ user }));
        return;
      }

      if (urlPath === '/register' && req.method === 'POST') {
        const rate = checkRateLimit(`auth-reg:${clientIp}`, 15, 60_000);
        if (!rate.allowed) {
          res.statusCode = 429;
          res.end(JSON.stringify({ error: `操作太快，请 ${rate.retryAfterSec} 秒后再试` }));
          return;
        }
        const body = await readJsonBody<{
          username: string;
          password: string;
          displayName?: string;
        }>(req);
        const result = registerUser(body);
        if (!result.ok) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: result.error }));
          return;
        }
        setSessionCookie(res, result.token);
        res.statusCode = 200;
        res.end(JSON.stringify({ user: result.user }));
        return;
      }

      if (urlPath === '/login' && req.method === 'POST') {
        const rate = checkRateLimit(`auth-login:${clientIp}`, 25, 60_000);
        if (!rate.allowed) {
          res.statusCode = 429;
          res.end(JSON.stringify({ error: `尝试过于频繁，请 ${rate.retryAfterSec} 秒后再试` }));
          return;
        }
        const body = await readJsonBody<{ username: string; password: string }>(req);
        const result = loginUser(body);
        if (!result.ok) {
          res.statusCode = 401;
          res.end(JSON.stringify({ error: result.error }));
          return;
        }
        setSessionCookie(res, result.token);
        res.statusCode = 200;
        res.end(JSON.stringify({ user: result.user }));
        return;
      }

      if (urlPath === '/logout' && req.method === 'POST') {
        deleteSession(getSessionToken(req));
        clearSessionCookie(res);
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      res.statusCode = 404;
      res.end(JSON.stringify({ error: 'Not Found' }));
    } catch (err) {
      res.statusCode = 500;
      res.end(JSON.stringify({ error: err instanceof Error ? err.message : 'Auth API error' }));
    }
  };

  /** Strictly per-user isolated match history API (/api/matches) */
  const handleMatchesApi = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: '请先登录' }));
      return;
    }

    try {
      if (req.method === 'GET') {
        const records = readUserMatches(user.id);
        res.statusCode = 200;
        res.end(JSON.stringify({ records }));
        return;
      }

      if (req.method === 'POST') {
        const record = await readJsonBody<{ id?: string }>(req);
        if (!record || !record.id) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Missing match record id' }));
          return;
        }
        const next = upsertUserMatch(user.id, record as { id: string });
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true, count: next.length }));
        return;
      }

      if (req.method === 'DELETE') {
        const url = new URL(req.url || '/', 'http://127.0.0.1');
        const id = url.searchParams.get('id');
        if (!id) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'Missing id' }));
          return;
        }
        const next = deleteUserMatch(user.id, id);
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true, count: next.length }));
        return;
      }

      res.statusCode = 405;
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    } catch (err) {
      res.statusCode = 500;
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Matches API error',
        })
      );
    }
  };

  /** Strictly per-user isolated AI career review cache (/api/career-review) */
  const handleCareerReviewApi = async (req: IncomingMessage, res: ServerResponse) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    const user = resolveAuthenticatedUser(req);
    if (!user) {
      res.statusCode = 401;
      res.end(JSON.stringify({ error: '请先登录' }));
      return;
    }

    try {
      if (req.method === 'GET') {
        const review = readUserCareerReview(user.id);
        res.statusCode = 200;
        res.end(JSON.stringify({ review }));
        return;
      }

      if (req.method === 'POST') {
        const review = await readJsonBody<Record<string, unknown>>(req);
        writeUserCareerReview(user.id, review);
        res.statusCode = 200;
        res.end(JSON.stringify({ ok: true }));
        return;
      }

      res.statusCode = 405;
      res.end(JSON.stringify({ error: 'Method Not Allowed' }));
    } catch (err) {
      res.statusCode = 500;
      res.end(
        JSON.stringify({
          error: err instanceof Error ? err.message : 'Career review API error',
        })
      );
    }
  };

  return {
    name: 'debate-on-backend-api',
    configureServer(server) {
      server.middlewares.use('/api/auth', handleAuthApi);
      server.middlewares.use('/api/topics', handleTopicsApi);
      server.middlewares.use('/api/matches', handleMatchesApi);
      server.middlewares.use('/api/career-review', handleCareerReviewApi);
      server.middlewares.use('/api/tts', handleTtsProxy);
      server.middlewares.use('/api/llm', handleLlmProxy);
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/auth', handleAuthApi);
      server.middlewares.use('/api/topics', handleTopicsApi);
      server.middlewares.use('/api/matches', handleMatchesApi);
      server.middlewares.use('/api/career-review', handleCareerReviewApi);
      server.middlewares.use('/api/tts', handleTtsProxy);
      server.middlewares.use('/api/llm', handleLlmProxy);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), backendApiPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
});
