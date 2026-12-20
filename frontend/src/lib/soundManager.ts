import {
  DEFAULT_SOUND_PREFERENCES,
  SoundPreferencesSchema,
  type SoundEventType,
  type SoundPreferences,
} from '../../../shared/schemas';

export type { SoundEventType, SoundPreferences };

const STORAGE_KEY = 'record_sound_prefs_v1';

interface ToneStep {
  freq: number;
  duration: number;
  delay: number;
  type: OscillatorType;
  gainPeak: number;
}

const EVENT_TONES: Record<SoundEventType, ToneStep[]> = {
  SUCCESS: [
    { freq: 523.25, duration: 0.11, delay: 0, type: 'sine', gainPeak: 0.14 },
    { freq: 659.25, duration: 0.16, delay: 0.08, type: 'sine', gainPeak: 0.16 },
  ],
  NEW_REPORT: [
    { freq: 587.33, duration: 0.1, delay: 0, type: 'triangle', gainPeak: 0.14 },
    { freq: 783.99, duration: 0.14, delay: 0.09, type: 'triangle', gainPeak: 0.14 },
  ],
  STATUS_UPDATE: [
    { freq: 440, duration: 0.12, delay: 0, type: 'sine', gainPeak: 0.12 },
    { freq: 554.37, duration: 0.14, delay: 0.09, type: 'sine', gainPeak: 0.12 },
  ],
  WARNING: [
    { freq: 349.23, duration: 0.14, delay: 0, type: 'triangle', gainPeak: 0.15 },
    { freq: 293.66, duration: 0.18, delay: 0.12, type: 'triangle', gainPeak: 0.15 },
  ],
};

class SoundManager {
  private prefs: SoundPreferences;
  private ctx: AudioContext | null = null;
  private listeners = new Set<(prefs: SoundPreferences) => void>();
  private lastPlayed = new Map<string, number>();

  constructor() {
    this.prefs = this.loadLocal();
  }

  private loadLocal(): SoundPreferences {
    try {
      if (typeof localStorage === 'undefined') {
        return structuredClone(DEFAULT_SOUND_PREFERENCES);
      }
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(DEFAULT_SOUND_PREFERENCES);
      const parsed = SoundPreferencesSchema.safeParse(JSON.parse(raw));
      return parsed.success ? parsed.data : structuredClone(DEFAULT_SOUND_PREFERENCES);
    } catch {
      return structuredClone(DEFAULT_SOUND_PREFERENCES);
    }
  }

  private saveLocal(prefs: SoundPreferences): void {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
      }
    } catch {
      // ignore storage errors
    }
  }

  getPreferences(): SoundPreferences {
    return structuredClone(this.prefs);
  }

  setPreferences(next: SoundPreferences): void {
    const validated = SoundPreferencesSchema.safeParse(next);
    if (!validated.success) return;
    this.prefs = validated.data;
    this.saveLocal(this.prefs);
    for (const listener of this.listeners) {
      listener(this.getPreferences());
    }
  }

  subscribe(listener: (prefs: SoundPreferences) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    if (!this.ctx) {
      try {
        this.ctx = new AudioCtx();
      } catch {
        return;
      }
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
  }

  play(event: SoundEventType, dedupKey?: string): boolean {
    if (!this.prefs.enabled || !this.prefs.events[event] || this.prefs.volume <= 0) {
      return false;
    }

    const now = Date.now();
    if (dedupKey) {
      const prev = this.lastPlayed.get(dedupKey);
      if (prev !== undefined && now - prev < 4000) {
        return false;
      }
      this.lastPlayed.set(dedupKey, now);
    }

    this.unlock();
    if (!this.ctx) return false;

    const scale = Math.min(1, Math.max(0, this.prefs.volume / 100));
    const steps = EVENT_TONES[event];
    const baseTime = this.ctx.currentTime;

    try {
      for (const step of steps) {
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = step.type;
        osc.frequency.setValueAtTime(step.freq, baseTime + step.delay);

        const peak = Math.max(0.001, step.gainPeak * scale);
        gain.gain.setValueAtTime(0.0001, baseTime + step.delay);
        gain.gain.exponentialRampToValueAtTime(peak, baseTime + step.delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(
          0.0001,
          baseTime + step.delay + step.duration,
        );

        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(baseTime + step.delay);
        osc.stop(baseTime + step.delay + step.duration + 0.02);
      }
      return true;
    } catch {
      return false;
    }
  }
}

export const soundManager = new SoundManager();
