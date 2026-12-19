import type { ApiConfig } from '../types/debate';

interface SynthTask {
  text: string;
  speaker: string;
  config: ApiConfig;
}

export type TtsPlaybackPhase = 'idle' | 'synthesizing' | 'playing';

/**
 * Concurrency-safe streaming TTS pipeline for 激情开麦 mode.
 *
 * Architecture:
 * - Strictly 1 synthesis request in flight at a time (respects Seed-TTS 3.0 concurrency=1 quota).
 * - Decoupled playback loop: while Chunk 1 plays out loud, remaining text is merged into one
 *   natural follow-up chunk and synthesized in the background — minimizing Seed-TTS 3.0 overhead.
 */
/** Strips Markdown and stray punctuation symbols so TTS never reads "星号" or "井号" aloud */
export function sanitizeTextForSpeech(raw: string): string {
  return raw
    .replace(/[*_~`#>|]+/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export class StreamingTtsPlayer {
  private pendingTexts: SynthTask[] = [];
  private readyUrls: string[] = [];
  private isSynthesizing = false;
  private isPlaying = false;
  private aborted = false;
  private currentAudio: HTMLAudioElement | null = null;
  private abortController: AbortController | null = null;
  private objectUrls: string[] = [];
  private onStateChange?: (phase: TtsPlaybackPhase, error?: string) => void;
  private onDrainedResolvers: (() => void)[] = [];

  constructor(onStateChange?: (phase: TtsPlaybackPhase, error?: string) => void) {
    this.onStateChange = onStateChange;
  }

  enqueueSentence(text: string, speaker: string, config: ApiConfig) {
    const cleaned = sanitizeTextForSpeech(text);
    if (!cleaned || this.aborted) return;

    this.pendingTexts.push({ text: cleaned, speaker, config });
    if (!this.isSynthesizing) {
      this.synthLoop();
    }
  }

  private notifyState(error?: string) {
    const phase: TtsPlaybackPhase = this.aborted
      ? 'idle'
      : this.isPlaying
        ? 'playing'
        : this.isSynthesizing || this.readyUrls.length > 0
          ? 'synthesizing'
          : 'idle';
    this.onStateChange?.(phase, error);
    if (phase === 'idle') {
      const resolvers = this.onDrainedResolvers.splice(0);
      resolvers.forEach((fn) => fn());
    }
  }

  private async synthLoop() {
    if (this.isSynthesizing || this.aborted) return;
    this.isSynthesizing = true;
    this.notifyState();

    while (this.pendingTexts.length > 0 && !this.aborted) {
      // Merge short queued sentences (up to ~140 chars) for natural prosody while staying sub-second
      const first = this.pendingTexts.shift()!;
      let combinedText = first.text;
      while (
        this.pendingTexts.length > 0 &&
        this.pendingTexts[0].speaker === first.speaker &&
        combinedText.length + this.pendingTexts[0].text.length <= 140
      ) {
        combinedText += ' ' + this.pendingTexts.shift()!.text;
      }

      const controller = new AbortController();
      this.abortController = controller;

      try {
        const url = await synthesizeSpeechUrl(
          combinedText,
          first.speaker,
          first.config,
          controller.signal
        );
        if (this.aborted) {
          URL.revokeObjectURL(url);
          break;
        }
        this.objectUrls.push(url);
        this.readyUrls.push(url);
        if (!this.isPlaying) {
          this.playLoop();
        }
      } catch (err) {
        if (this.aborted || controller.signal.aborted) break;
        const msg = err instanceof Error ? err.message : '语音合成失败';
        this.notifyState(msg);
      } finally {
        if (this.abortController === controller) {
          this.abortController = null;
        }
      }
    }

    this.isSynthesizing = false;
    this.notifyState();
  }

  private async playLoop() {
    if (this.isPlaying || this.aborted) return;
    this.isPlaying = true;
    this.notifyState();

    while (this.readyUrls.length > 0 && !this.aborted) {
      const url = this.readyUrls.shift()!;
      if (this.aborted) break;

      await new Promise<void>((resolve) => {
        const audio = new Audio(url);
        this.currentAudio = audio;
        const done = () => {
          if (this.currentAudio === audio) {
            this.currentAudio = null;
          }
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch((err) => {
          // Handle browser autoplay block cleanly with a helpful hint
          if (err && err.name === 'NotAllowedError') {
            this.onStateChange?.('idle', '浏览器拦截了自动播音，请点下方「🔊 朗读本段」播放');
          }
          done();
        });
      });
    }

    this.isPlaying = false;
    this.notifyState();
  }

  waitUntilFinished(): Promise<void> {
    if (!this.isPlaying && !this.isSynthesizing && this.pendingTexts.length === 0 && this.readyUrls.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.onDrainedResolvers.push(resolve);
    });
  }

  stop() {
    this.aborted = true;
    this.pendingTexts = [];
    this.readyUrls = [];
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.currentAudio) {
      this.currentAudio.pause();
      this.currentAudio.currentTime = 0;
      this.currentAudio = null;
    }
    for (const url of this.objectUrls) {
      URL.revokeObjectURL(url);
    }
    this.objectUrls = [];
    this.isSynthesizing = false;
    this.isPlaying = false;
    this.onStateChange?.('idle');
    const resolvers = this.onDrainedResolvers.splice(0);
    resolvers.forEach((fn) => fn());
  }
}

export async function synthesizeSpeechUrl(
  text: string,
  speaker: string,
  config: ApiConfig,
  signal?: AbortSignal
): Promise<string> {
  const res = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      text,
      speaker,
      ttsApiKey: config.ttsApiKey,
      ttsAppId: config.ttsAppId,
      ttsAccessToken: config.ttsAccessToken,
      ttsResourceId: config.ttsResourceId,
    }),
  });

  if (!res.ok) {
    let errText = `TTS 请求失败 (${res.status})`;
    try {
      const json = (await res.json()) as { error?: string };
      if (json.error) errText = json.error;
    } catch {
      // ignore
    }
    throw new Error(errText);
  }

  const blob = await res.blob();
  return URL.createObjectURL(blob);
}

/**
 * Splits streaming partial text into natural speech chunks:
 * - First chunk flushes fast (>= 16 chars at sentence end) so voice starts quickly.
 * - Subsequent chunks batch up to >= 55 chars (or paragraph break >= 24 chars) for smooth prosody.
 */
export function extractCompletedSentences(
  fullText: string,
  alreadySentLength: number
): { sentences: string[]; newSentLength: number } {
  const pending = fullText.slice(alreadySentLength);
  const sentences: string[] = [];
  let cursor = 0;
  let sentSoFar = alreadySentLength;

  const regex = /[。！？!?\n]+/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(pending)) !== null) {
    const endIdx = match.index + match[0].length;
    const chunk = pending.slice(cursor, endIdx).trim();
    const isParagraphBreak = match[0].includes('\n');
    const minLen = sentSoFar === 0 ? 12 : isParagraphBreak ? 20 : 45;

    if (chunk.length >= minLen) {
      sentences.push(chunk);
      cursor = endIdx;
      sentSoFar += chunk.length;
    }
  }

  return {
    sentences,
    newSentLength: alreadySentLength + cursor,
  };
}
