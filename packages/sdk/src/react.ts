import type { PawgeInstance, PawgeOptions } from '@pawge/contracts';
import { useEffect, useRef, useState } from 'react';
import { createPawge } from './create.js';
import { withPetNames } from './declarative.js';
import { acquirePawge } from './shared.js';

/**
 * React 封装（蓝图 7.5）：只在客户端挂载阶段（useEffect）取用页面级实例，卸载时归还引用；
 * StrictMode 开发模式的“挂载 → 卸载 → 再挂载”不会产生第二个舞台。选项只在第一次挂载时读取。
 */
export interface UsePawgeProps {
  readonly options?: PawgeOptions | undefined;
  /** 官方宠物名（`bookmark`、`chameleon`）；options.pets 非空时忽略 */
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
