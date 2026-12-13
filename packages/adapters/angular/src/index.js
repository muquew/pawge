import {
  Component,
  Input,
  inject,
  PLATFORM_ID,
  ɵɵdefineComponent,
  ɵɵNgOnChangesFeature,
  ɵsetClassMetadata,
} from '@angular/core';
import { mount } from '@pawge/pawge';

function readPlatformId() {
  try {
    return inject(PLATFORM_ID);
  } catch (_) {
    return null;
  }
}

/**
 * Pawge Angular 独立组件（通过 PLATFORM_ID + DOM 守卫保证 SSR 安全，无额外模板 DOM）
 */
export class PawgePetComponent {
  pet;
  autonomy;
  spawn;
  container;
  size;
  skills;
  speech;
  skillFrequency;
  skillEffects;
  onSkill;
  onStateChange;

  platformId = readPlatformId();
  _handle = null;
  _initialized = false;

  ngOnInit() {
    this._initialized = true;
    this._remount();
  }

  ngOnChanges(changes) {
    if (changes && changes.pet && !changes.pet.firstChange && this._initialized) {
      this._remount();
    }
  }

  ngOnDestroy() {
    this._initialized = false;
    this._destroyHandle();
  }

  _destroyHandle() {
    if (this._handle) {
      this._handle.destroy();
      this._handle = null;
    }
  }

  _remount() {
    const isBrowser = this.platformId === 'browser' || this.platformId === null;
    if (!this._initialized || !isBrowser || typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }
    this._destroyHandle();
    if (!this.pet) return;

    const cb = this.onStateChange;
    const skCb = this.onSkill;
    this._handle = mount({
      pet: this.pet,
      autonomy: this.autonomy,
      spawn: this.spawn,
      container: this.container,
      size: this.size,
      skills: this.skills,
      speech: this.speech,
      skillFrequency: this.skillFrequency,
      skillEffects: this.skillEffects,
      onSkill: typeof skCb === 'function'
        ? (payload) => {
            if (typeof this.onSkill === 'function') {
              this.onSkill(payload);
            }
          }
        : undefined,
      onStateChange: typeof cb === 'function'
        ? (snap) => {
            if (typeof this.onStateChange === 'function') {
              this.onStateChange(snap);
            }
          }
        : undefined,
    });
  }

  static ɵfac = function PawgePetComponent_Factory(t) {
    return new (t || PawgePetComponent)();
  };

  static ɵcmp = /*@__PURE__*/ ɵɵdefineComponent({
    type: PawgePetComponent,
    selectors: [['pawge-pet']],
    inputs: {
      pet: 'pet',
      autonomy: 'autonomy',
      spawn: 'spawn',
      container: 'container',
      size: 'size',
      skills: 'skills',
      speech: 'speech',
      skillFrequency: 'skillFrequency',
      skillEffects: 'skillEffects',
      onSkill: 'onSkill',
      onStateChange: 'onStateChange',
    },
    standalone: true,
    features: [ɵɵNgOnChangesFeature],
    decls: 0,
    vars: 0,
    template: function PawgePetComponent_Template() {},
    encapsulation: 2,
  });
}

(() => {
  if ((typeof ngDevMode === 'undefined' || ngDevMode) && typeof ɵsetClassMetadata === 'function') {
    ɵsetClassMetadata(
      PawgePetComponent,
      [{ type: Component, args: [{ selector: 'pawge-pet', standalone: true, template: '' }] }],
      null,
      {
        pet: [{ type: Input, args: [{ required: true }] }],
        autonomy: [{ type: Input }],
        spawn: [{ type: Input }],
        container: [{ type: Input }],
        size: [{ type: Input }],
        skills: [{ type: Input }],
        speech: [{ type: Input }],
        skillFrequency: [{ type: Input }],
        skillEffects: [{ type: Input }],
        onSkill: [{ type: Input }],
        onStateChange: [{ type: Input }],
      },
    );
  }
})();

export { PawgePetComponent as PawgePet };
export default PawgePetComponent;
