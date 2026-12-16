/**
 * RigPack 编辑（蓝图 9.2 第 3 条“骨骼与关键帧编辑”）：全部是纯函数，输入旧包、输出新包，
 * 不做校验；界面每次编辑后跑完整校验器，合格才交给预览。
 */
import type { RigBone, RigBoneTrack, RigClip, RigKey1, RigPackV1 } from '@pawge/kit-render-2d';

export type BonePatch = Partial<Pick<RigBone, 'x' | 'y' | 'rotation' | 'length' | 'scaleX' | 'scaleY'>>;

export function setBone(pack: RigPackV1, id: string, patch: BonePatch): RigPackV1 {
  return { ...pack, bones: pack.bones.map((b) => (b.id === id ? { ...b, ...patch } : b)) };
}

/** 骨骼的祖先链（含自身），用于骨骼树缩进 */
export function boneDepth(pack: RigPackV1, id: string): number {
  let depth = 0;
  let cur = pack.bones.find((b) => b.id === id);
  while (cur && cur.parent !== null && depth < pack.bones.length) {
    const parent = cur.parent;
    cur = pack.bones.find((b) => b.id === parent);
    depth++;
  }
  return depth;
}

function withTrack(pack: RigPackV1, clipName: string, bone: string, edit: (track: RigBoneTrack) => RigBoneTrack): RigPackV1 {
  const clip: RigClip | undefined = pack.clips[clipName];
  if (!clip) return pack;
  const edited = edit(clip.bones?.[bone] ?? {});
  // 校验器要求每条轨道非空：删光关键帧的轨道整条去掉，三条都空时去掉这根骨骼的轨道
  const next: RigBoneTrack = Object.fromEntries(Object.entries(edited).filter(([, keys]) => Array.isArray(keys) && keys.length > 0));
  const empty = Object.keys(next).length === 0;
  const bones = Object.fromEntries([...Object.entries(clip.bones ?? {}).filter(([id]) => id !== bone), ...(empty ? [] : [[bone, next] as const])]);
  return { ...pack, clips: { ...pack.clips, [clipName]: { ...clip, bones } } };
}

const KEY_EPS = 1e-3;

/** 在 t 处写一个旋转关键帧（弧度，叠加在静止旋转上）；同一时间已有关键帧则替换 */
export function upsertRotateKey(pack: RigPackV1, clipName: string, bone: string, t: number, value: number): RigPackV1 {
  const time = Math.round(t * 1000) / 1000;
  return withTrack(pack, clipName, bone, (track) => {
    const keys: RigKey1[] = (track.rotate ?? []).filter((k) => Math.abs(k[0] - time) > KEY_EPS);
    keys.push([time, value]);
    keys.sort((a, b) => a[0] - b[0]);
    return { ...track, rotate: keys };
  });
}

export function removeRotateKey(pack: RigPackV1, clipName: string, bone: string, index: number): RigPackV1 {
  return withTrack(pack, clipName, bone, (track) => ({ ...track, rotate: (track.rotate ?? []).filter((_, i) => i !== index) }));
}

export function rotateKeys(pack: RigPackV1, clipName: string, bone: string): ReadonlyArray<RigKey1> {
  return pack.clips[clipName]?.bones?.[bone]?.rotate ?? [];
}

// ———————————————————— 导出 ————————————————————

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  return btoa(bin);
}

/** 资产包序列化为 JSON：二进制字段（图集图片）转 base64，与各加载器接受的形式一致 */
export function packToJson(pack: unknown): string {
  return JSON.stringify(
    pack,
    (_key, value: unknown) => {
      if (value instanceof Uint8Array) return toBase64(value);
      if (value instanceof ArrayBuffer) return toBase64(new Uint8Array(value));
      return value;
    },
    2,
  );
}

/** 触发浏览器下载（对象 URL 用完即撤） */
export function download(name: string, data: BlobPart, type: string): void {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
