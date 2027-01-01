'use client';

import type { PawgeInstance, PawgeOptions } from '@pawge/contracts';
import { useEffect, useRef, useState } from 'react';
import { createPawge } from './create.js';
import { withPetNames } from './declarative.js';
import { acquirePawge, applyLiveOptions, liveOptionsKey } from './shared.js';

/**
 * React wrapper (blueprint 7.5): takes the page-level instance in useEffect (client only) and hands it back on
 * unmount; StrictMode's mount, unmount, mount never makes a second stage. Pets and stage options are read on first
 * mount; the live options (muted, domEffects, scale, skillFrequency, locale) follow the props.
 */
export interface UsePawgeProps {
  readonly options?: PawgeOptions | undefined;
  /** 官方宠物名（`bookmark`、`chameleon`、`sheepdog`）；options.pets 非空时忽略 */
  readonly pets?: ReadonlyArray<string> | string | undefined;
}


export function usePawge(props: UsePawgeProps = {}): PawgeInstance | null {
  const first = useRef(props);
  const [instance, setInstance] = useState<PawgeInstance | null>(null);
  useEffect(() => {
    const lease = acquirePawge(withPetNames(first.current.options, first.current.pets), createPawge);
    setInstance(lease.instance);
    return () => {
      lease.release();
      setInstance(null);
    };
  }, []);
  const live = liveOptionsKey(props.options);
  const latest = useRef(props.options);
  latest.current = props.options;
  useEffect(() => {
    if (instance) applyLiveOptions(instance, latest.current);
  }, [instance, live]);
  return instance;
}

export interface PawgeCompanionProps extends UsePawgeProps {
  /** 实例可用（已开始挂载）时回调一次，可用于取 director 或订阅事件 */
  readonly onReady?: ((pawge: PawgeInstance) => void) | undefined;
}

/** 不渲染任何 DOM 的组件形式：`<PawgeCompanion pets="bookmark,chameleon" />` */
export function PawgeCompanion(props: PawgeCompanionProps): null {
  const pawge = usePawge(props);
  const onReady = useRef(props.onReady);
  useEffect(() => {
    if (pawge) onReady.current?.(pawge);
  }, [pawge]);
  return null;
}
