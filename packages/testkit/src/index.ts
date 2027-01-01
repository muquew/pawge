/**
 * @pawge/testkit —— 各插拔点的契约一致性测试套件与测试替身（蓝图 1.5、9.3，实施计划 P0.3）。
 * 官方实现与第三方实现共用；在第三方仓库中同样可以运行。只用于测试，不进入任何运行时产物。
 */
export { entityId } from './ids.js';
export { createRecordingContext2D, type RecordedCall, type RecordingContext2D } from './recording-context.js';
export { createFakeSurfaces, type FakeSlotSurfaces, type FakeSurfaceLayer } from './fake-surfaces.js';
export { createSnapshot, defaultPlatforms, platform, withPlatform, type SnapshotInit } from './snapshot.js';
export { createFakeWorld, type FakeWorld, type FakeWorldOptions } from './fake-world.js';
export { drivePet, drivePetAsync, type DriveOptions, type DriveResult } from './frame-driver.js';
export { createSimStage, SimPage, type SimBlock, type SimFrame, type SimPageOptions, type SimPet, type SimScroller, type SimStage, type SimStageOptions } from './page-sim.js';
export { readDrawn, type DrawnPart } from './drawn.js';
export { motionFaults, type MotionFault, type MotionFrame, type MotionRules } from './smoothness.js';
export { behaviourFaults, type BehaviourFault, type BehaviourRules } from './behaviour.js';
export { createFakeLocomotion, createFakePuppet, createFakeSkillContext, type FakeSkillContext, type FakeSkillContextOptions } from './fake-skill-context.js';
export { PET_ID_PATTERN, contrastRatio, resolveFallback, validateCapabilities, validateCharacterSpec } from './character.js';
export { installLeakGuard, type LeakGuard, type LeakKind } from './leak-guard.js';
export { diffDomSnapshots, takeDomSnapshot, type DomSnapshot } from './dom-snapshot.js';

export { MemoryScopedStorage, MemoryStorageBackend } from './doubles/memory-storage.js';
export { createSilentAudio, createSilentAudioBus, type SilentAudioBus, type SilentAudioModule } from './doubles/silent-audio.js';
export { NullPresence } from './doubles/null-presence.js';
export { FakeStage, type FakeStageCall, type FakeStageOptions } from './doubles/fake-stage.js';
export { FakePerception } from './doubles/fake-perception.js';
export { FakeDomSandbox, type FakeDomSandboxOptions, type FakeLeaseRecord } from './doubles/fake-dom-sandbox.js';
export { createFakeRuntime, type FakeRuntime, type FakeRuntimeOptions } from './doubles/fake-runtime.js';

export { containsRect, isFiniteRect, privacyViolations, rectsIntersect, seededRandom, withSeededRandom } from './suites/util.js';
export { describePetModuleConformance, type PetModuleConformanceOptions } from './suites/pet-module.js';
export { describeBehaviourConformance, type BehaviourConformanceOptions } from './suites/behaviour.js';
export { describeMotionConformance, type KnownMotionFault, type MotionConformanceOptions } from './suites/motion.js';
export { TEST_VIEWPORT, describePuppetConformance, frameInput, type PuppetConformanceOptions } from './suites/puppet.js';
export { describeLocomotionConformance, type LocomotionConformanceOptions } from './suites/locomotion.js';
export { describeMindConformance, type MindConformanceOptions } from './suites/mind.js';
export { describeSkillConformance, type SkillConformanceOptions } from './suites/skill.js';
export { describeRenderPipelineConformance, type RenderPipelineConformanceOptions } from './suites/render-pipeline.js';
export { describeStorageBackendConformance, type StorageBackendConformanceOptions } from './suites/storage-backend.js';
export { describePresenceConformance, type PresenceConformanceOptions } from './suites/presence.js';
export { describeChromeProviderConformance, type ChromeProviderConformanceOptions } from './suites/chrome-provider.js';
export { NOOP_CHROME, NOOP_HOOKS, describeRuntimeModulesConformance, type RuntimeModulesConformanceOptions } from './suites/runtime-modules.js';
