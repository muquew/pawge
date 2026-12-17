/**
 * 引导脚本对页面的三项只读判断：是否已有 Pawge 舞台、站长舞台的握手应答、站点 meta 开关。
 * 握手协议与舞台包一致（事件名与宿主标签名由单元测试与 @pawge/stage、@pawge/vocab 对账），
 * 这里不直接 import 舞台包，保持引导脚本极小。
 */
export const HANDSHAKE_EVENT = 'pawge:handshake';
export const STAGE_HOST_TAG = 'pawge-stage-host';
export const STAGE_ORIGIN_ATTR = 'data-pawge-origin';

export interface StageReply {
  readonly apiVersion: number;
  readonly guestPets: boolean;
}

/** 页面上是否已有站长装的舞台（扩展自己的舞台带来源标记，不算） */
export function hasExistingStage(doc: Document): boolean {
  const host = doc.querySelector(STAGE_HOST_TAG);
  return host !== null && host.getAttribute(STAGE_ORIGIN_ATTR) !== 'extension';
}

/** `<meta name="pawge" content="off">` */
export function metaOff(doc: Document): boolean {
  for (const m of doc.querySelectorAll('meta[name="pawge"]')) {
    if (m.getAttribute('content')?.trim().toLowerCase() === 'off') return true;
  }
  return false;
}

/** 询问已有舞台的版本与能力；超时返回 null */
export function askExistingStage(doc: Document, timeoutMs: number): Promise<StageReply | null> {
  const nonce = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    const ac = new AbortController();
    const timer = setTimeout(() => {
      ac.abort();
      resolve(null);
    }, timeoutMs);
    doc.addEventListener(HANDSHAKE_EVENT, (e) => {
      const detail = (e as CustomEvent<unknown>).detail;
      if (typeof detail !== 'string') return;
      let v: unknown;
      try {
        v = JSON.parse(detail);
      } catch {
        return;
      }
      if (typeof v !== 'object' || v === null) return;
      const r = v as Record<string, unknown>;
      if (r['type'] !== 'reply' || r['nonce'] !== nonce) return;
      clearTimeout(timer);
      ac.abort();
      resolve({ apiVersion: typeof r['apiVersion'] === 'number' ? r['apiVersion'] : 0, guestPets: r['guestPets'] === true });
    }, { signal: ac.signal });
    doc.dispatchEvent(new CustomEvent(HANDSHAKE_EVENT, { detail: JSON.stringify({ type: 'query', nonce }) }));
  });
}
