/**
 * Clean Web Audio voice preview player:
 * - High-pass filter (95Hz) to clean low-frequency background hum
 * - Subtle gentle trim & smooth fade-out at the tail so any ending pop/beep is eliminated
 */
class CleanVoicePreviewPlayer {
  private ctx: AudioContext | null = null;
  private source: AudioBufferSourceNode | null = null;
  private abortController: AbortController | null = null;
  private cache = new Map<string, AudioBuffer>();

  private getCtx(): AudioContext {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  stop() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    if (this.source) {
      try {
        this.source.stop();
        this.source.disconnect();
      } catch {
        // already stopped
      }
      this.source = null;
    }
  }

  async play(
    url: string,
    callbacks?: { onStart?: () => void; onEnd?: () => void; onError?: () => void }
  ) {
    this.stop();
    const controller = new AbortController();
    this.abortController = controller;

    try {
      const ctx = this.getCtx();
      let audioBuffer = this.cache.get(url);

      if (!audioBuffer) {
        // Cache-bust so newly regenerated studio MP3s load fresh immediately
        const res = await fetch(`${url}?v=3`, { signal: controller.signal });
        if (!res.ok) throw new Error('Audio fetch failed');
        const arrBuf = await res.arrayBuffer();
        if (controller.signal.aborted) return;
        audioBuffer = await ctx.decodeAudioData(arrBuf);
        this.cache.set(url, audioBuffer);
      }

      if (controller.signal.aborted) return;

      const src = ctx.createBufferSource();
      src.buffer = audioBuffer;

      // Clean broadcast voice chain: cut sub-95Hz rumble & tame harsh >8.5kHz hiss
      const highpass = ctx.createBiquadFilter();
      highpass.type = 'highpass';
      highpass.frequency.value = 95;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.value = 8500;

      const gain = ctx.createGain();
      const now = ctx.currentTime;
      const playDuration = audioBuffer.duration;
      const fadeStart = Math.max(0.05, playDuration - 0.08);

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(1.0, now + 0.025);
      gain.gain.setValueAtTime(1.0, now + fadeStart);
      gain.gain.linearRampToValueAtTime(0.001, now + playDuration);

      src.connect(highpass);
      highpass.connect(lowpass);
      lowpass.connect(gain);
      gain.connect(ctx.destination);

      this.source = src;
      src.onended = () => {
        if (this.source === src) {
          this.source = null;
          callbacks?.onEnd?.();
        }
      };

      callbacks?.onStart?.();
      src.start(now, 0, playDuration);
    } catch {
      if (!controller.signal.aborted) {
        callbacks?.onError?.();
      }
    }
  }
}

export const voicePreviewPlayer = new CleanVoicePreviewPlayer();
