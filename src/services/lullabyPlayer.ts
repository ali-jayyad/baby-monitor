import type { LullabyTrackId } from '../shared/coco';

type MelodicLullabyId = 'lullaby' | 'twinkle' | 'cradle_harp' | 'moonlight' | 'kalimba';

interface MelodyPreset {
  notes: readonly (number | null)[];
  stepMs: number;
  decaySec: number;
  attackSec: number;
  primaryType: OscillatorType;
  harmonicType: OscillatorType;
  harmonicRatio: number;
  harmonicGain: number;
  harmonicDecaySec: number;
  filterHz: number;
}

const MELODY_PRESETS: Record<MelodicLullabyId, MelodyPreset> = {
  // Brahms Lullaby (classic gentle music box)
  lullaby: {
    notes: [
      392.0, 392.0, 493.88, null, 392.0, 392.0, 493.88, null,
      392.0, 493.88, 587.33, 523.25, 493.88, 493.88, 440.0, null,
      349.23, 392.0, 440.0, 349.23, 349.23, 392.0, 440.0, null,
      349.23, 440.0, 523.25, 493.88, 440.0, 392.0, null, null,
    ],
    stepMs: 740,
    decaySec: 0.92,
    attackSec: 0.03,
    primaryType: 'sine',
    harmonicType: 'triangle',
    harmonicRatio: 0.5,
    harmonicGain: 0.22,
    harmonicDecaySec: 0.92,
    filterHz: 2400,
  },
  // Twinkle Twinkle Little Star (soft celesta chime in warm mid register)
  twinkle: {
    notes: [
      261.63, 261.63, 392.0, 392.0, 440.0, 440.0, 392.0, null,
      349.23, 349.23, 329.63, 329.63, 293.66, 293.66, 261.63, null,
      392.0, 392.0, 349.23, 349.23, 329.63, 329.63, 293.66, null,
      392.0, 392.0, 349.23, 349.23, 329.63, 329.63, 293.66, null,
      261.63, 261.63, 392.0, 392.0, 440.0, 440.0, 392.0, null,
      349.23, 349.23, 329.63, 329.63, 293.66, 293.66, 261.63, null,
    ],
    stepMs: 780,
    decaySec: 1.05,
    attackSec: 0.025,
    primaryType: 'sine',
    harmonicType: 'sine',
    harmonicRatio: 2,
    harmonicGain: 0.14,
    harmonicDecaySec: 0.36,
    filterHz: 2600,
  },
  // Cradle Harp (warm rolling F-major / D-minor arpeggios)
  cradle_harp: {
    notes: [
      174.61, 220.0, 261.63, 349.23, 261.63, 220.0, null, null,
      196.0, 246.94, 293.66, 392.0, 293.66, 246.94, null, null,
      220.0, 261.63, 329.63, 440.0, 329.63, 261.63, null, null,
      233.08, 293.66, 349.23, 261.63, 220.0, 174.61, null, null,
    ],
    stepMs: 680,
    decaySec: 1.45,
    attackSec: 0.02,
    primaryType: 'triangle',
    harmonicType: 'sine',
    harmonicRatio: 0.5,
    harmonicGain: 0.35,
    harmonicDecaySec: 1.45,
    filterHz: 1350,
  },
  // Moonlight Waltz (slow sleepy 3/4 chime progression in G major)
  moonlight: {
    notes: [
      246.94, 293.66, 392.0, 369.99, 293.66, 246.94,
      261.63, 329.63, 392.0, 293.66, 246.94, 220.0,
      196.0, 246.94, 293.66, 329.63, 261.63, 220.0,
      246.94, 293.66, 392.0, 392.0, null, null,
    ],
    stepMs: 880,
    decaySec: 1.55,
    attackSec: 0.06,
    primaryType: 'sine',
    harmonicType: 'sine',
    harmonicRatio: 0.5,
    harmonicGain: 0.28,
    harmonicDecaySec: 1.55,
    filterHz: 1900,
  },
  // Dream Kalimba (cozy woody pentatonic thumb piano)
  kalimba: {
    notes: [
      311.13, 392.0, 466.16, 392.0, 261.63, 311.13, 392.0, 311.13,
      207.65, 261.63, 311.13, 392.0, 174.61, 207.65, 261.63, 233.08,
      311.13, 392.0, 466.16, 523.25, 466.16, 392.0, 311.13, null,
    ],
    stepMs: 720,
    decaySec: 0.85,
    attackSec: 0.015,
    primaryType: 'sine',
    harmonicType: 'triangle',
    harmonicRatio: 1.5,
    harmonicGain: 0.16,
    harmonicDecaySec: 0.16,
    filterHz: 1650,
  },
};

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
    const raw = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.24;
    data[i] = Math.max(-0.98, Math.min(0.98, raw));
    b6 = white * 0.115926;
  }
  return buffer;
}

export class LullabySynthPlayer {
  private ctx: AudioContext | null = null;
  private compressor: DynamicsCompressorNode | null = null;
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
    // Allow full speaker loudness at 100% while soft compressor prevents harsh clipping
    const base = Math.max(0.03, Math.min(1, this.targetVolume)) * 1.15;
    return this.ducked ? base * 0.15 : base;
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

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.setValueAtTime(-10, ctx.currentTime);
    compressor.knee.setValueAtTime(12, ctx.currentTime);
    compressor.ratio.setValueAtTime(6, ctx.currentTime);
    compressor.attack.setValueAtTime(0.003, ctx.currentTime);
    compressor.release.setValueAtTime(0.12, ctx.currentTime);
    compressor.connect(ctx.destination);
    this.compressor = compressor;

    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, ctx.currentTime);
    master.gain.linearRampToValueAtTime(this.effectiveGain(), ctx.currentTime + 0.5);
    master.connect(compressor);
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
        tg.gain.value = 1.35;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 820;
        lp.Q.value = 0.7;
        src.connect(lp);
        lp.connect(tg);
      } else if (track === 'rain') {
        tg.gain.value = 1.45;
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
        lfoGain.gain.value = 0.22;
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
        bp.Q.value = 1.25;
        tg.gain.setValueAtTime(0.12, ctx.currentTime);
        src.connect(bp);
        bp.connect(tg);

        const triggerShush = () => {
          if (!this.playing || !this.ctx || !this.trackGain) return;
          const now = this.ctx.currentTime;
          this.trackGain.gain.cancelScheduledValues(now);
          this.trackGain.gain.setValueAtTime(0.08, now);
          this.trackGain.gain.linearRampToValueAtTime(1.5, now + 0.18);
          this.trackGain.gain.exponentialRampToValueAtTime(0.09, now + 0.92);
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
      // Synthesized lullaby melody matching the selected preset
      const preset =
        MELODY_PRESETS[track as MelodicLullabyId] ?? MELODY_PRESETS.lullaby;
      const warmFilter = ctx.createBiquadFilter();
      warmFilter.type = 'lowpass';
      warmFilter.frequency.value = preset.filterHz;
      warmFilter.Q.value = 0.6;
      warmFilter.connect(tg);
      this.stopFns.push(() => {
        try {
          warmFilter.disconnect();
        } catch {
          // ignore
        }
      });

      let step = 0;
      const playNote = () => {
        if (!this.playing || !this.ctx || !this.trackGain) return;
        const freq = preset.notes[step % preset.notes.length];
        step += 1;
        if (freq === null) return;

        const now = this.ctx.currentTime;
        const osc = this.ctx.createOscillator();
        const harmonic = this.ctx.createOscillator();
        const noteGain = this.ctx.createGain();
        const harmonicGain = this.ctx.createGain();

        osc.type = preset.primaryType;
        osc.frequency.setValueAtTime(freq, now);

        harmonic.type = preset.harmonicType;
        harmonic.frequency.setValueAtTime(freq * preset.harmonicRatio, now);

        harmonicGain.gain.setValueAtTime(preset.harmonicGain, now);
        harmonicGain.gain.exponentialRampToValueAtTime(
          0.001,
          now + Math.max(0.08, preset.harmonicDecaySec),
        );

        noteGain.gain.setValueAtTime(0.0001, now);
        noteGain.gain.linearRampToValueAtTime(0.88, now + preset.attackSec);
        noteGain.gain.exponentialRampToValueAtTime(0.0008, now + preset.decaySec);

        osc.connect(noteGain);
        harmonic.connect(harmonicGain);
        harmonicGain.connect(noteGain);
        noteGain.connect(warmFilter);

        const stopAt = now + preset.decaySec + 0.04;
        osc.start(now);
        harmonic.start(now);
        osc.stop(stopAt);
        harmonic.stop(stopAt);
      };

      playNote();
      const timerId = window.setInterval(playNote, preset.stepMs);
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
    if (this.compressor) {
      try {
        this.compressor.disconnect();
      } catch {
        // ignore
      }
      this.compressor = null;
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
