// expect: no-restricted-imports
// @ts-expect-error three 未安装，夹具只检查导入语句本身
import { Scene } from 'three';
export const scene: unknown = Scene;
