import type { BuiltinAmbientSoundId } from '../types/models';
import { getSceneById } from './scenes';

type SynthSoundId = Exclude<BuiltinAmbientSoundId, 'auto' | 'none'>;

function createNoiseBuffer(ctx: AudioContext, type: 'white' | 'pink' | 'brown'): AudioBuffer {
  const sampleRate = ctx.sampleRate;
  const length = sampleRate * 3;
  const buffer = ctx.createBuffer(1, length, sampleRate);
  const data = buffer.getChannelData(0);

  if (type === 'white') {
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
  } else if (type === 'pink') {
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
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.06;
      b6 = white * 0.115926;
    }
  } else {
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.02 * white) / 1.02;
      data[i] = lastOut * 2.4;
    }
  }
  return buffer;
}

/** 轻量离线 Web Audio 白噪音合成器（零大文件音频依赖，支持本地音频文件叠加切换） */
export class AmbientAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private cleanupGraph: (() => void) | null = null;
  private audioEl: HTMLAudioElement | null = null;
  private currentKey = '';

  public sync(options: {
    active: boolean;
    soundId: string;
    sceneId: string;
    volume: number;
    customUrl: string | null;
  }): void {
    const safeVol = Math.max(0, Math.min(1, options.volume));
    if (!options.active || options.soundId === 'none' || !options.soundId) {
      this.stop();
      return;
    }

    const resolvedId =
      options.soundId === 'auto'
        ? getSceneById(options.sceneId).defaultSoundId
        : options.soundId;

    if (resolvedId.startsWith('custom:') && options.customUrl) {
      const nextKey = `el:${options.customUrl}`;
      if (this.currentKey !== nextKey) {
        this.stop();
        const el = new Audio(options.customUrl);
        el.loop = true;
        el.volume = safeVol;
        this.audioEl = el;
        this.currentKey = nextKey;
        void el.play().catch(() => {});
      } else if (this.audioEl) {
        this.audioEl.volume = safeVol;
        if (this.audioEl.paused) {
          void this.audioEl.play().catch(() => {});
        }
      }
      return;
    }

    const synthId = (['rain', 'ocean', 'stream', 'forest', 'campfire', 'night'].includes(resolvedId)
      ? resolvedId
      : 'rain') as SynthSoundId;

    const nextKey = `synth:${synthId}`;
    if (this.currentKey === nextKey && this.ctx && this.masterGain) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      this.masterGain.gain.setTargetAtTime(safeVol * 0.55, this.ctx.currentTime, 0.12);
      return;
    }

    this.stop();
    try {
      const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      const ctx = new AudioCtor();
      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, ctx.currentTime);
      master.connect(ctx.destination);

      const stopFns: Array<() => void> = [];

      const addNoiseLoop = (
        type: 'white' | 'pink' | 'brown',
        filterType: BiquadFilterType,
        freq: number,
        q: number,
        gainVal: number,
        lfoFreq?: number,
        lfoDepth?: number,
      ) => {
        const src = ctx.createBufferSource();
        src.buffer = createNoiseBuffer(ctx, type);
        src.loop = true;
        const filter = ctx.createBiquadFilter();
        filter.type = filterType;
        filter.frequency.value = freq;
        filter.Q.value = q;
        const g = ctx.createGain();
        g.gain.value = gainVal;
        src.connect(filter);
        filter.connect(g);
        g.connect(master);

        if (lfoFreq && lfoDepth) {
          const lfo = ctx.createOscillator();
          const lfoGain = ctx.createGain();
          lfo.frequency.value = lfoFreq;
          lfoGain.gain.value = lfoDepth;
          lfo.connect(lfoGain);
          lfoGain.connect(g.gain);
          lfo.start();
          stopFns.push(() => {
            try { lfo.stop(); lfo.disconnect(); } catch {}
          });
        }

        src.start();
        stopFns.push(() => {
          try { src.stop(); src.disconnect(); } catch {}
        });
      };

      if (synthId === 'rain') {
        addNoiseLoop('pink', 'bandpass', 1400, 0.55, 0.72);
        addNoiseLoop('brown', 'lowpass', 360, 0.7, 0.5);
      } else if (synthId === 'ocean') {
        addNoiseLoop('brown', 'lowpass', 480, 0.65, 0.65, 0.11, 0.34);
        addNoiseLoop('pink', 'bandpass', 950, 0.5, 0.25, 0.11, 0.16);
      } else if (synthId === 'stream') {
        addNoiseLoop('pink', 'bandpass', 1800, 0.9, 0.45, 0.37, 0.1);
        addNoiseLoop('white', 'highpass', 2400, 0.7, 0.08, 0.61, 0.03);
      } else if (synthId === 'forest') {
        addNoiseLoop('pink', 'bandpass', 620, 0.6, 0.52, 0.08, 0.22);
        addNoiseLoop('white', 'bandpass', 2600, 1.4, 0.05, 0.15, 0.03);
      } else if (synthId === 'campfire') {
        addNoiseLoop('brown', 'lowpass', 260, 0.8, 0.65);
        addNoiseLoop('white', 'highpass', 2800, 1.2, 0.06, 2.3, 0.05);
      } else {
        addNoiseLoop('brown', 'lowpass', 280, 0.7, 0.32);
        const osc = ctx.createOscillator();
        const mod = ctx.createOscillator();
        const modGain = ctx.createGain();
        const toneGain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = 3950;
        mod.frequency.value = 18;
        modGain.gain.value = 0.025;
        toneGain.gain.value = 0.03;
        mod.connect(modGain);
        modGain.connect(toneGain.gain);
        osc.connect(toneGain);
        toneGain.connect(master);
        osc.start();
        mod.start();
        stopFns.push(() => {
          try { osc.stop(); mod.stop(); } catch {}
        });
      }

      master.gain.setTargetAtTime(safeVol * 0.55, ctx.currentTime, 0.25);
      this.ctx = ctx;
      this.masterGain = master;
      this.currentKey = nextKey;
      this.cleanupGraph = () => {
        for (const fn of stopFns) fn();
      };
    } catch {
      this.stop();
    }
  }

  /** 当原生层请求 AUDIOFOCUS_GAIN 后主动探测并恢复被 WebView 挂起的白噪音 AudioContext */
  public resumeIfActive(): void {
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (this.audioEl && this.audioEl.paused && this.currentKey.startsWith('el:')) {
      void this.audioEl.play().catch(() => {});
    }
  }

  public stop(): void {
    if (this.audioEl) {
      try {
        this.audioEl.pause();
        this.audioEl.src = '';
      } catch {}
      this.audioEl = null;
    }
    if (this.cleanupGraph) {
      try { this.cleanupGraph(); } catch {}
      this.cleanupGraph = null;
    }
    if (this.ctx) {
      try { void this.ctx.close(); } catch {}
      this.ctx = null;
    }
    this.masterGain = null;
    this.currentKey = '';
  }
}

/** 专注结束或休息提醒的柔和三和弦 */
export function playCompletionChime(kind: 'focus' | 'break' = 'focus'): void {
  try {
    const AudioCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    const ctx = new AudioCtor();
    const notes = kind === 'focus' ? [523.25, 659.25, 783.99] : [440, 554.37, 659.25];
    const now = ctx.currentTime;
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.11, now + idx * 0.14 + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.65);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.7);
    });
    window.setTimeout(() => {
      try { void ctx.close(); } catch {}
    }, 1500);
  } catch {
    // 忽略无音频设备异常
  }
}

export function triggerHaptic(enabled: boolean, pattern: number | number[] = 60): void {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(pattern);
    }
  } catch {}
}
