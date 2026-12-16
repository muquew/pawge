/**
 * @pawge/audio：零外链程序化微音效总线（蓝图 6.3）。
 * 组装根以 createSynthAudio() 实现 PawgeRuntimeModules.createAudio；内核与宠物只看见 AudioBus 契约。
 */
export {
  createSynthAudio,
  isEffectivelySilent,
  SynthAudio,
  MAX_POLYPHONY,
  MAX_SOUND_MS,
  MIN_RETRIGGER_MS,
  PEAK_CEILING,
  PITCH_JITTER,
  type AudioModule,
  type AudioSignals,
  type ManagedContext,
  type PlayOptions,
  type SynthAudioOptions,
} from './synth-audio.js';
export { renderPreset, renderTone, PRESET_DURATION_SEC, PRESET_VOLUME, PURR_MAX_SEC, type RecipeOptions, type SynthContext, type Voice } from './recipes.js';
