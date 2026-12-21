import { HALF_SEC } from '../engine/consts';
import type { MatchEvent, MatchState } from '../engine/types';

/**
 * 全部声音都用 WebAudio 现场合成，不加载任何音频文件。
 * AudioContext 只在 unlock() 里创建，而 unlock() 只在用户点击时调用。
 */

const MASTER = 0.9;

type WebkitWindow = Window & { webkitAudioContext?: typeof AudioContext };

function makeNoise(ctx: AudioContext): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * 4);
  const fade = Math.floor(sr * 0.3);
  const buf = ctx.createBuffer(1, len, sr);
  const d = buf.getChannelData(0);
  // 布朗噪声：比白噪声低沉，更像人群
  let last = 0;
  let sum = 0;
  for (let i = 0; i < len; i++) {
    last = (last + 0.04 * (Math.random() * 2 - 1)) / 1.04;
    d[i] = last;
    sum += last * last;
  }
  const k = 0.25 / Math.sqrt(sum / len || 1);
  // 首尾交叉淡化，循环播放时不爆音
  for (let i = 0; i < len; i++) d[i] *= k;
  for (let i = 0; i < fade; i++) {
    const f = i / fade;
    d[i] = d[i] * f + d[len - fade + i] * (1 - f);
  }
  return buf;
}

class SoundEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private bed: { src: AudioBufferSourceNode; lfo: OscillatorNode; gain: GainNode; tone: BiquadFilterNode } | null = null;
  private muted = false;
  /** 0..1，进攻越危险人群越响 */
  private level = 0.3;

  /** 必须在用户点击回调里调用 */
  unlock(): void {
    if (!this.ctx) {
      const w = window as WebkitWindow;
      const AC = window.AudioContext ?? w.webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch {
        this.ctx = null;
        return;
      }
      const ctx = this.ctx;
      this.master = ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER;
      this.master.connect(ctx.destination);
      this.noise = makeNoise(ctx);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  setMuted(m: boolean): void {
    this.muted = m;
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    this.master.gain.setTargetAtTime(m ? 0 : MASTER, ctx.currentTime, 0.04);
  }

  /** 持续的人群底噪 */
  startBed(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise || this.bed) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.loopEnd = (this.noise.length - Math.floor(ctx.sampleRate * 0.3)) / ctx.sampleRate;
    const tone = ctx.createBiquadFilter();
    tone.type = 'bandpass';
    tone.frequency.value = 650;
    tone.Q.value = 0.45;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2400;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(tone).connect(lp).connect(gain).connect(this.master);
    // 缓慢起伏，像一波一波的助威声
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.19;
    const depth = ctx.createGain();
    depth.gain.value = 0.05;
    lfo.connect(depth).connect(gain.gain);
    src.start();
    lfo.start();
    gain.gain.setTargetAtTime(0.3, ctx.currentTime, 1.5);
    this.bed = { src, lfo, gain, tone };
  }

  stopBed(): void {
    const ctx = this.ctx;
    const bed = this.bed;
    this.bed = null;
    if (!ctx || !bed) return;
    const t = ctx.currentTime;
    bed.gain.gain.cancelScheduledValues(t);
    bed.gain.gain.setTargetAtTime(0, t, 0.25);
    bed.src.stop(t + 1.5);
    bed.lfo.stop(t + 1.5);
  }

  /** 0..1：按进攻危险程度调整底噪的音量与明亮度 */
  setExcitement(x: number): void {
    const ctx = this.ctx;
    const bed = this.bed;
    if (!ctx || !bed) return;
    if (Math.abs(x - this.level) < 0.03) return;
    this.level = x;
    const t = ctx.currentTime;
    bed.gain.gain.setTargetAtTime(0.24 + 0.4 * x, t, 0.7);
    bed.tone.frequency.setTargetAtTime(560 + 900 * x, t, 0.7);
  }

  private blast(t0: number, dur: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const out = ctx.createGain();
    const amp = ctx.createGain();
    amp.gain.value = 0.7;
    // 哨音的「啾啾」颤动
    const trem = ctx.createOscillator();
    trem.frequency.value = 41;
    const depth = ctx.createGain();
    depth.gain.value = 0.3;
    trem.connect(depth).connect(amp.gain);
    const o1 = ctx.createOscillator();
    o1.frequency.value = 3480;
    const o2 = ctx.createOscillator();
    o2.frequency.value = 3575;
    o1.connect(amp);
    o2.connect(amp);
    amp.connect(out).connect(this.master);
    const g = out.gain;
    g.setValueAtTime(0, t0);
    g.linearRampToValueAtTime(0.085, t0 + 0.02);
    g.setValueAtTime(0.085, t0 + Math.max(0.03, dur - 0.06));
    g.linearRampToValueAtTime(0, t0 + dur);
    const end = t0 + dur + 0.05;
    o1.start(t0);
    o2.start(t0);
    trem.start(t0);
    o1.stop(end);
    o2.stop(end);
    trem.stop(end);
  }

  /** short：一声；double：两声（半场）；triple：三声（终场） */
  whistle(kind: 'short' | 'double' | 'triple'): void {
    const ctx = this.ctx;
    if (!ctx) return;
    const t = ctx.currentTime + 0.03;
    if (kind === 'short') this.blast(t, 0.5);
    else if (kind === 'double') {
      this.blast(t, 0.3);
      this.blast(t + 0.45, 0.9);
    } else {
      this.blast(t, 0.3);
      this.blast(t + 0.45, 0.3);
      this.blast(t + 0.9, 1.2);
    }
  }

  /** 进球欢呼：噪声从低到高冲起来再慢慢回落 */
  cheer(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || !this.noise) return;
    const t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.playbackRate.value = 1.6;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 0.5;
    bp.frequency.setValueAtTime(650, t);
    bp.frequency.linearRampToValueAtTime(1700, t + 0.9);
    bp.frequency.setTargetAtTime(1100, t + 1.2, 1.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(1.1, t + 0.35);
    g.gain.setTargetAtTime(0.6, t + 0.6, 1.0);
    g.gain.setTargetAtTime(0, t + 3.6, 1.3);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t, Math.random() * 2);
    src.stop(t + 9);
  }

  /** 引擎事件 → 声音。只在已经 unlock 之后才响 */
  onEvent(e: MatchEvent, _s: MatchState): void {
    if (!this.ctx) return;
    switch (e.type) {
      case 'kickoff':
        // 只在两个半场开球时吹哨
        if (e.clock < 5 || Math.abs(e.clock - HALF_SEC) < 5) this.whistle('short');
        break;
      case 'half':
        this.whistle('double');
        break;
      case 'full':
        this.whistle('triple');
        break;
      case 'goal':
        this.cheer();
        break;
      default:
        break;
    }
  }
}

export const sound = new SoundEngine();
