import type { AudioBus, PawgeRuntimeModules, SynthSoundPreset } from '@pawge/contracts';

export interface SilentAudioBus extends AudioBus {
  /** 记录下来的发声请求（即使静音也记录，便于断言“想发什么声”） */
  readonly played: Array<{ readonly preset: SynthSoundPreset | null; readonly freqHz?: number | undefined }>;
}

/** 静默音频替身（蓝图 10 阶段 0）：从不创建 AudioContext */
export function createSilentAudioBus(): SilentAudioBus {
  const played: Array<{ preset: SynthSoundPreset | null; freqHz?: number | undefined }> = [];
  return {
    muted: true,
    effectiveSilent: true,
    played,
    playPreset(preset) {
      played.push({ preset });
    },
    playTone(freqHz) {
      played.push({ preset: null, freqHz });
    },
  };
}

export type AudioModule = ReturnType<PawgeRuntimeModules['createAudio']>;

export interface SilentAudioModule extends AudioModule {
  readonly buses: Map<string, SilentAudioBus>;
  readonly signals: Array<Parameters<AudioModule['setSignals']>[0]>;
  readonly disposed: boolean;
}

export function createSilentAudio(): SilentAudioModule {
  const buses = new Map<string, SilentAudioBus>();
  const signals: Array<Parameters<AudioModule['setSignals']>[0]> = [];
  let disposed = false;
  return {
    buses,
    signals,
    get disposed() {
      return disposed;
    },
    busFor(slotId) {
      let bus = buses.get(slotId);
      if (!bus) {
        bus = createSilentAudioBus();
        buses.set(slotId, bus);
      }
      return bus;
    },
    setSignals(s) {
      signals.push(s);
    },
    dispose() {
      disposed = true;
      buses.clear();
      return Promise.resolve();
    },
  };
}
