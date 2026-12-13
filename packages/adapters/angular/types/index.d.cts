import type { OnChanges, OnDestroy, OnInit, SimpleChanges } from '@angular/core';
import type * as i0 from '@angular/core';
import type { PawgeMountOptions } from '@pawge/pawge';

export type PawgePetProps = PawgeMountOptions;

export declare class PawgePetComponent implements OnInit, OnChanges, OnDestroy {
  pet: PawgeMountOptions['pet'];
  autonomy?: PawgeMountOptions['autonomy'];
  spawn?: PawgeMountOptions['spawn'];
  container?: PawgeMountOptions['container'];
  size?: PawgeMountOptions['size'];
  skills?: PawgeMountOptions['skills'];
  speech?: PawgeMountOptions['speech'];
  skillFrequency?: PawgeMountOptions['skillFrequency'];
  skillEffects?: PawgeMountOptions['skillEffects'];
  onSkill?: PawgeMountOptions['onSkill'];
  onStateChange?: PawgeMountOptions['onStateChange'];

  ngOnInit(): void;
  ngOnChanges(changes: SimpleChanges): void;
  ngOnDestroy(): void;

  static ɵfac: i0.ɵɵFactoryDeclaration<PawgePetComponent, never>;
  static ɵcmp: i0.ɵɵComponentDeclaration<
    PawgePetComponent,
    'pawge-pet',
    never,
    {
      pet: { alias: 'pet'; required: true };
      autonomy: { alias: 'autonomy'; required: false };
      spawn: { alias: 'spawn'; required: false };
      container: { alias: 'container'; required: false };
      size: { alias: 'size'; required: false };
      skills: { alias: 'skills'; required: false };
      speech: { alias: 'speech'; required: false };
      skillFrequency: { alias: 'skillFrequency'; required: false };
      skillEffects: { alias: 'skillEffects'; required: false };
      onSkill: { alias: 'onSkill'; required: false };
      onStateChange: { alias: 'onStateChange'; required: false };
    },
    {},
    never,
    never,
    true,
    never
  >;
}

export { PawgePetComponent as PawgePet };
export default PawgePetComponent;
