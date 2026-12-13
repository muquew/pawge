'use client';

import { useEffect, useRef } from 'react';
import { mount } from '@pawge/pawge';

/**
 * Pawge React 适配组件（薄生命周期桥接，无额外 DOM 外壳，SSR 安全）
 */
export function PawgePet(props) {
  const { pet, autonomy, spawn, container, size, skills, speech, skillFrequency, skillEffects, onSkill, onStateChange } = props || {};
  const handleRef = useRef(null);
  const onStateChangeRef = useRef(onStateChange);
  const onSkillRef = useRef(onSkill);
  onStateChangeRef.current = onStateChange;
  onSkillRef.current = onSkill;

  const initialOptionsRef = useRef(null);
  initialOptionsRef.current = {
    autonomy,
    spawn,
    container,
    size,
    skills,
    speech,
    skillFrequency,
    skillEffects,
    hasSkillCb: typeof onSkill === 'function',
    hasCallback: typeof onStateChange === 'function',
  };

  useEffect(() => {
    if (typeof window === 'undefined' || typeof document === 'undefined' || !pet) {
      return undefined;
    }
    if (handleRef.current) {
      handleRef.current.destroy();
      handleRef.current = null;
    }

    const opts = initialOptionsRef.current;
    const handle = mount({
      pet,
      autonomy: opts.autonomy,
      spawn: opts.spawn,
      container: opts.container,
      size: opts.size,
      skills: opts.skills,
      speech: opts.speech,
      skillFrequency: opts.skillFrequency,
      skillEffects: opts.skillEffects,
      onSkill: opts.hasSkillCb
        ? (payload) => {
            if (typeof onSkillRef.current === 'function') {
              onSkillRef.current(payload);
            }
          }
        : undefined,
      onStateChange: opts.hasCallback
        ? (snap) => {
            if (typeof onStateChangeRef.current === 'function') {
              onStateChangeRef.current(snap);
            }
          }
        : undefined,
    });
    handleRef.current = handle;

    return () => {
      if (handleRef.current === handle) {
        handleRef.current = null;
      }
      handle.destroy();
    };
  }, [pet]);

  return null;
}

export default PawgePet;
