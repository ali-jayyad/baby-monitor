import type { LullabyTrackId } from '../shared/coco';

// Soft Brahms Lullaby-inspired pentatonic/major melody frequencies (Hz)
const LULLABY_NOTES = [
  392.0, 392.0, 493.88, 392.0, 392.0, 493.88,
  392.0, 493.88, 587.33, 523.25, 493.88, 493.88, 440.0,
  349.23, 392.0, 440.0, 349.23, 349.23, 392.0, 440.0,
  349.23, 440.0, 523.25, 493.88, 440.0, 392.0,
];

function createPinkNoiseBuffer(ctx: AudioContext, seconds = 4): AudioBuffer {
  const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;
  let b3 = 0;
  let b4 = 0;
  let b5 = 0;
  let b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
    b6 = white * 0.115926;
  }
  return buffer;
}

export class LullabySynthPlayer {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private trackGain: GainNode | null = null;
  private stopFns: Array<() => void> = [];
  private activeTrack: LullabyTrackId | null = null;
  private targetVolume = 0.45;
  private ducked = false;
  private playing = false;
  private fadeCleanupTimer: number | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    return this.ctx;
  }

  private effectiveGain(): number {
    // Keep peak speaker output gentle on phones & avoid mic saturation
    const base = Math.max(0.02, Math.min(1, this.targetVolume)) * 0.55;
    return this.ducked ? base * 0.18 : base;
  }

  async prime(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    try {
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    } catch {
      // ignore if autoplay blocked until next gesture
    }
  }

  async start(track: LullabyTrackId, volume: number): Promise<void> {
    this.targetVolume = volume;
    if (this.fadeCleanupTimer !== null) {
      window.clearTimeout(this.fadeCleanupTimer);
      this.fadeCleanupTimer = null;
    }
    const ctx = this.ensureContext();
    if (!ctx) {
      throw new Error('Web Audio is unavailable on this browser.');
    }
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }

    if (this.playing && this.activeTrack === track && this.masterGain) {
      this.setVolume(volume);
      return;
    }

    this.teardownNodes();

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.linearRampToValueAtTime(this.effectiveGain(), ctx.currentTime + 0.8);
    master.connect(ctx.destination);
    this.masterGain = master;

    const tg = ctx.createGain();
    tg.gain.value = 1;
    tg.connect(master);
    this.trackGain = tg;

    this.playing = true;
    this.activeTrack = track;

    if (track === 'white_noise' || track === 'rain' || track === 'shushing') {
      const noiseBuf = createPinkNoiseBuffer(ctx, 4);
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;

      if (track === 'white_noise') {
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 720;
        lp.Q.value = 0.7;
        src.connect(lp);
        lp.connect(tg);
      } else if (track === 'rain') {
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1250;
        bp.Q.value = 0.45;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 2800;

        // Gentle rain swell LFO
        const lfo = ctx.createOscillator();
        const lfoGain = ctx.createGain();
        lfo.frequency.value = 0.14;
        lfoGain.gain.value = 0.18;
        lfo.connect(lfoGain);
        lfoGain.connect(tg.gain);
        lfo.start();

        src.connect(bp);
        bp.connect(lp);
        lp.connect(tg);
        this.stopFns.push(() => {
          try {
            lfo.stop();
            lfo.disconnect();
          } catch {
            // ignore
          }
        });
      } else {
        // Shushing rhythmic breath envelope
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1900;
        bp.Q.value = 1.4;
        tg.gain.setValueAtTime(0.08, ctx.currentTime);
        src.connect(bp);
        bp.connect(tg);

        const triggerShush = () => {
          if (!this.playing || !this.ctx || !this.trackGain) return;
          const now = this.ctx.currentTime;
          this.trackGain.gain.cancelScheduledValues(now);
          this.trackGain.gain.setValueAtTime(0.05, now);
          this.trackGain.gain.linearRampToValueAtTime(1.15, now + 0.18);
          this.trackGain.gain.exponentialRampToValueAtTime(0.06, now + 0.92);
        };
        triggerShush();
        const timerId = window.setInterval(triggerShush, 1450);
        this.stopFns.push(() => window.clearInterval(timerId));
      }

      src.start();
      this.stopFns.push(() => {
        try {
          src.stop();
          src.disconnect();
        } catch {
          // ignore
        }
      });
    } else {
      // Music-box lullaby melody
      let step = 0;
      const playNote = () => {
        if (!this.playing || !this.ctx || !this.trackGain) return;
        const now = this.ctx.currentTime;
        const freq = LULLABY_NOTES[step % LULLABY_NOTES.length];
        step += 1;

        const osc = this.ctx.createOscillator();
        const sub = this.ctx.createOscillator();
        const noteGain = this.ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now);
        sub.type = 'triangle';
        sub.frequency.setValueAtTime(freq * 0.5, now);

        const subGain = this.ctx.createGain();
        subGain.gain.value = 0.22;

        noteGain.gain.setValueAtTime(0.0001, now);
        noteGain.gain.linearRampToValueAtTime(0.42, now + 0.03);
        noteGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.88);

        osc.connect(noteGain);
        sub.connect(subGain);
        subGain.connect(noteGain);
        noteGain.connect(this.trackGain);

        osc.start(now);
        sub.start(now);
        osc.stop(now + 0.92);
        sub.stop(now + 0.92);
      };

      playNote();
      const timerId = window.setInterval(playNote, 740);
      this.stopFns.push(() => window.clearInterval(timerId));
    }
  }

  setVolume(volume: number): void {
    this.targetVolume = volume;
    if (!this.ctx || !this.masterGain || !this.playing) return;
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
    this.masterGain.gain.linearRampToValueAtTime(this.effectiveGain(), now + 0.15);
  }

  setDucked(ducked: boolean): void {
    if (this.ducked === ducked) return;
    this.ducked = ducked;
    this.setVolume(this.targetVolume);
  }

  private teardownNodes(): void {
    if (this.fadeCleanupTimer !== null) {
      window.clearTimeout(this.fadeCleanupTimer);
      this.fadeCleanupTimer = null;
    }
    this.playing = false;
    this.activeTrack = null;
    for (const fn of this.stopFns) {
      fn();
    }
    this.stopFns = [];
    if (this.trackGain) {
      try {
        this.trackGain.disconnect();
      } catch {
        // ignore
      }
      this.trackGain = null;
    }
    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // ignore
      }
      this.masterGain = null;
    }
  }

  stop(): void {
    if (!this.playing) {
      this.teardownNodes();
      return;
    }
    this.playing = false;
    this.activeTrack = null;
    if (this.ctx && this.masterGain) {
      try {
        const now = this.ctx.currentTime;
        this.masterGain.gain.cancelScheduledValues(now);
        this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
        this.masterGain.gain.linearRampToValueAtTime(0.0001, now + 0.2);
      } catch {
        // ignore
      }
      if (this.fadeCleanupTimer !== null) {
        window.clearTimeout(this.fadeCleanupTimer);
      }
      this.fadeCleanupTimer = window.setTimeout(() => {
        this.fadeCleanupTimer = null;
        this.teardownNodes();
      }, 220);
      return;
    }
    this.teardownNodes();
  }

  dispose(): void {
    this.teardownNodes();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
