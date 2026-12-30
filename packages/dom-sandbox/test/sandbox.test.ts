import { afterEach, describe, expect, it } from 'vitest';
import { AUTO_SESSION_WINDOW_MS, MAX_LEASE_MS } from '../src/index.js';
import { cleanup, fixture, flushObservers, pawgeAnimations, rig, sleep, type Rig } from './helpers.js';

const CARD = 'width:240px;height:60px;margin:8px;background:#fff;border:1px solid #ccc';
const $ = (sel: string): HTMLElement => {
  const el = document.querySelector<HTMLElement>(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};

describe('效果会话与打扰配额（蓝图 5.4）', () => {
  let r: Rig;
  afterEach(cleanup);

  it('全页同一时刻至多 1 个会话；第二个以 busy 拒绝并给出重试时间', () => {
    r = rig();
    const a = r.slot('a').openSession({ origin: 'user', signal: new AbortController().signal });
    expect(a.ok).toBe(true);
    const b = r.slot('b').openSession({ origin: 'user', signal: new AbortController().signal });
    expect(b).toEqual({ ok: false, reason: 'busy', retryAfterMs: 500 });
    expect(r.slot('b').sessionAvailable('user')).toBe(false);
    if (a.ok) a.session.close();
    expect(r.slot('b').sessionAvailable('user')).toBe(true);
  });

  it('自主会话 60s 滑窗至多 4 个；用户点播不计入；retryAfterMs 指向最早一次滑出窗口', () => {
    r = rig({ fakeClock: true });
    for (let i = 0; i < 4; i++) {
      r.clock.t = i * 1000;
      r.open('a', 'auto').close();
    }
    r.clock.t = 10_000;
    const denied = r.slot('a').openSession({ origin: 'auto', signal: new AbortController().signal });
    expect(denied).toEqual({ ok: false, reason: 'quota', retryAfterMs: AUTO_SESSION_WINDOW_MS - 10_000 });
    r.open('a', 'user').close(); // 点播不受每分钟上限约束
    r.clock.t = AUTO_SESSION_WINDOW_MS + 1;
    expect(r.slot('a').sessionAvailable('auto')).toBe(true);
  });

  it('会话内至多 4 个租约；同一实体全页互斥（不同槽位、不同通道）', () => {
    fixture(Array.from({ length: 6 }, (_, i) => `<div id="c${String(i)}" style="${CARD}">card ${String(i)}</div>`).join(''));
    r = rig();
    const s = r.open('a');
    const idOf = (i: number): ReturnType<Rig['id']> => r.id($(`#c${String(i)}`));
    const leases = [0, 1, 2, 3].map((i) => s.composite(idOf(i), { maxDurationMs: 2000 }));
    expect(leases.every((l) => l !== null)).toBe(true);
    expect(s.canLease(idOf(4), 'composite')).toBe(false);
    leases[0]?.release();
    expect(s.canLease(idOf(4), 'composite')).toBe(true);
    // 已被租用的实体：任何通道都不可再租
    expect(s.canLease(idOf(1), 'glyph')).toBe(false);
    s.close();
    expect(r.sandbox.activeLeaseCount).toBe(0);
  });

  it('策略：overlay-only / off 拒绝会话并回滚全部；composite-only 只撤销代理体', async () => {
    fixture(`<h2 id="h" style="${CARD}">Hello world</h2><div id="c" style="${CARD}">c</div>`);
    r = rig();
    const s = r.open('a');
    const comp = s.composite(r.id($('#c')), { maxDurationMs: 2000 });
    const glyph = s.liftGlyph(r.id($('#h')));
    expect(comp && glyph).toBeTruthy();
    const reasons: string[] = [];
    glyph?.onRevoked((x) => reasons.push(`g:${x}`));
    comp?.onRevoked((x) => reasons.push(`c:${x}`));
    r.sandbox.setPolicy('composite-only');
    expect(reasons).toEqual(['g:policy-change']);
    expect(s.canLease(r.id($('#h')), 'glyph')).toBe(false);
    expect(s.canLease(r.id($('#h')), 'composite')).toBe(true);
    r.sandbox.setPolicy('overlay-only');
    expect(reasons).toEqual(['g:policy-change', 'c:policy-change']);
    expect(r.slot('b').openSession({ origin: 'user', signal: new AbortController().signal })).toEqual({ ok: false, reason: 'policy', retryAfterMs: null });
    await flushObservers();
    expect(pawgeAnimations()).toEqual([]);
    expect(r.sandbox.selfCheck()).toEqual([]);
  });

  it('restrictSlot：立即以 reason 释放该槽位，并以 safety 拒绝新会话直到解除；其他槽位不受影响', () => {
    fixture(`<div id="c" style="${CARD}">c</div>`);
    r = rig();
    const s = r.open('a');
    const l = s.composite(r.id($('#c')), { maxDurationMs: 2000 });
    let why = '';
    l?.onRevoked((x) => (why = x));
    r.sandbox.restrictSlot('a', true, 'modal');
    expect(why).toBe('modal');
    expect(r.slot('a').openSession({ origin: 'user', signal: new AbortController().signal })).toEqual({ ok: false, reason: 'safety', retryAfterMs: null });
    expect(r.slot('b').sessionAvailable('user')).toBe(true);
    r.sandbox.restrictSlot('a', false, 'modal');
    expect(r.slot('a').sessionAvailable('user')).toBe(true);
  });

  it('signal 中止时自动关闭会话（skill-aborted），并归还“忙”状态', () => {
    fixture(`<div id="c" style="${CARD}">c</div>`);
    r = rig();
    const ac = new AbortController();
    const s = r.open('a', 'user', ac.signal);
    const l = s.composite(r.id($('#c')), { maxDurationMs: 2000 });
    let why = '';
    l?.onRevoked((x) => (why = x));
    ac.abort();
    expect(why).toBe('skill-aborted');
    expect(r.slot('b').sessionAvailable('user')).toBe(true);
    expect(s.composite(r.id($('#c')), { maxDurationMs: 2000 })).toBeNull();
  });

  it('rollbackSlot / rollbackAll / dispose 当帧复原', () => {
    fixture(`<div id="c1" style="${CARD}">a</div><div id="c2" style="${CARD}">b</div>`);
    r = rig();
    const s = r.open('a');
    s.composite(r.id($('#c1')), { maxDurationMs: 2000 })?.set({ translate: '0 4px' });
    s.composite(r.id($('#c2')), { maxDurationMs: 2000 })?.set({ opacity: 0.6 });
    expect(pawgeAnimations().length).toBe(2);
    r.sandbox.rollbackSlot('a', 'fault-circuit');
    expect(pawgeAnimations()).toEqual([]);
    expect(r.sandbox.activeLeaseCount).toBe(0);
    const s2 = r.open('a');
    s2.composite(r.id($('#c1')), { maxDurationMs: 2000 })?.set({ translate: '0 4px' });
    r.sandbox.dispose();
    expect(pawgeAnimations()).toEqual([]);
    expect(r.slot('a').openSession({ origin: 'user', signal: new AbortController().signal }).ok).toBe(false);
  });
});

describe('禁碰名单与冲突检测（蓝图 5.5 第 1–3、6 条）', () => {
  let r: Rig;
  afterEach(cleanup);

  it('表单控件、可编辑区、敏感区、媒体、标注与模态 dialog 内的元素一律拒绝', () => {
    fixture(`
      <input id="i" /><textarea id="t"></textarea><select id="sel"><option>x</option></select>
      <div id="ce" contenteditable style="${CARD}">edit</div>
      <div id="sens" data-pawge-sensitive style="${CARD}">s</div>
      <div id="nofx" data-pawge-no-fx style="${CARD}">n</div>
      <div id="wrap" style="${CARD}"><input /></div>
      <form><input type="password" /><div id="in-form" style="${CARD}">in form</div></form>
      <video id="v" style="${CARD}"></video><canvas id="cv" style="${CARD}"></canvas>
      <dialog id="dlg"><div id="in-dlg" style="${CARD}">dlg</div></dialog>
      <div id="ok" style="${CARD}">ok</div>`);
    ($('#dlg') as HTMLDialogElement).showModal();
    r = rig();
    const s = r.open('a');
    for (const sel of ['#i', '#t', '#sel', '#ce', '#sens', '#nofx', '#wrap', '#in-form', '#v', '#cv', '#in-dlg']) {
      expect(s.canLease(r.id($(sel)), 'composite'), sel).toBe(false);
    }
    expect(s.canLease(r.id($('#ok')), 'composite')).toBe(true);
    ($('#dlg') as HTMLDialogElement).close();
  });

  it('面积超过 35% 视口、含 fixed / sticky 后代的元素不签合成租约', () => {
    fixture(`
      <div id="big" style="width:100vw;height:60vh">big</div>
      <div id="has-sticky" style="${CARD}"><span style="position:sticky;top:0">s</span></div>`);
    r = rig();
    const s = r.open('a');
    expect(s.canLease(r.id($('#big')), 'composite')).toBe(false);
    expect(s.canLease(r.id($('#has-sticky')), 'composite')).toBe(false);
  });

  it('时限：maxDurationMs 到期以 ttl-expired 释放；上限 25s', async () => {
    fixture(`<div id="c" style="${CARD}">c</div>`);
    r = rig();
    const s = r.open('a');
    const l = s.composite(r.id($('#c')), { maxDurationMs: 60 });
    let why = '';
    l?.onRevoked((x) => (why = x));
    await sleep(120);
    expect(why).toBe('ttl-expired');
    expect(MAX_LEASE_MS).toBe(25_000);
  });

  it('宿主改动元素（属性 / 子节点 / 文字）即以 host-mutation 让位', async () => {
    fixture(`<div id="a" style="${CARD}">a</div><div id="b" style="${CARD}"><span>b</span></div><div id="c" style="${CARD}">c</div>`);
    r = rig();
    const s = r.open('a');
    const out: string[] = [];
    for (const sel of ['#a', '#b', '#c']) s.composite(r.id($(sel)), { maxDurationMs: 2000 })?.onRevoked((x) => out.push(`${sel}:${x}`));
    $('#a').setAttribute('data-x', '1');
    await flushObservers();
    $('#b').append(document.createElement('i'));
    await flushObservers();
    ($('#c').firstChild as Text).appendData('!');
    await flushObservers();
    expect(out).toEqual(['#a:host-mutation', '#b:host-mutation', '#c:host-mutation']);
  });

  it('元素被宿主移出文档时下一帧以 host-mutation 释放', async () => {
    fixture(`<div id="c" style="${CARD}">c</div>`);
    r = rig();
    const l = r.open('a').composite(r.id($('#c')), { maxDurationMs: 2000 });
    let why = '';
    l?.onRevoked((x) => (why = x));
    $('#c').remove();
    await flushObservers();
    expect(why).toBe('host-mutation');
  });

  it('用户优先：指针、键盘、聚焦、滚轮、选区触及租约元素或其祖先时当帧同步回滚整个会话；无关元素不受影响', async () => {
    fixture(`
      <section id="sec"><div id="c" style="${CARD}"><b id="inner">x</b></div><div id="c2" style="${CARD}">y</div></section>
      <div id="other" style="${CARD}" tabindex="0">other</div>`);
    r = rig();
    const fire = async (type: string, target: Element, init: EventInit = {}): Promise<string[]> => {
      const s = r.open('a');
      const out: string[] = [];
      s.composite(r.id($('#c')), { maxDurationMs: 2000 })?.onRevoked((x) => out.push(`c:${x}`));
      s.composite(r.id($('#c2')), { maxDurationMs: 2000 })?.onRevoked((x) => out.push(`c2:${x}`));
      const Ctor = type === 'pointerdown' ? PointerEvent : type === 'keydown' ? KeyboardEvent : type === 'wheel' ? WheelEvent : type === 'focusin' ? FocusEvent : Event;
      target.dispatchEvent(new Ctor(type, { bubbles: true, composed: true, ...init }));
      const snapshot = [...out];
      s.close();
      await flushObservers();
      return snapshot;
    };
    expect(await fire('pointerdown', $('#inner'))).toEqual(['c:user-preempt', 'c2:user-preempt']);
    expect(await fire('keydown', $('#c'))).toEqual(['c:user-preempt', 'c2:user-preempt']);
    expect(await fire('focusin', $('#c'))).toEqual(['c:user-preempt', 'c2:user-preempt']);
    expect(await fire('wheel', $('#sec'))).toEqual(['c:user-preempt', 'c2:user-preempt']);
    expect(await fire('pointerdown', $('#other'))).toEqual([]);
    expect(await fire('keydown', document.body)).toEqual([]);
  });

  it('preemptAtPoint 在同一回调内同步回滚并返回 true；点在别处返回 false', () => {
    fixture(`<div id="c" style="${CARD}">c</div>`);
    r = rig();
    const l = r.open('a').composite(r.id($('#c')), { maxDurationMs: 2000 });
    l?.set({ translate: '0 3px' });
    const rect = $('#c').getBoundingClientRect();
    expect(r.sandbox.preemptAtPoint(rect.right + 200, rect.bottom + 200)).toBe(false);
    expect(l?.active).toBe(true);
    expect(r.sandbox.preemptAtPoint(rect.left + 5, rect.top + 5)).toBe(true);
    expect(l?.active).toBe(false);
    expect($('#c').getAnimations().length).toBe(0);
  });

  it('pagehide 兜底全清', () => {
    fixture(`<div id="c" style="${CARD}">c</div>`);
    r = rig();
    const l = r.open('a').composite(r.id($('#c')), { maxDurationMs: 2000 });
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    expect(l?.active).toBe(false);
  });
});

describe('文字逐行外框（textLines）', () => {
  it('滚动区里滚到框外、被裁掉的行不算', () => {
    fixture('<div id="box" style="width:300px;height:100px;overflow:auto;font:16px/24px sans-serif"><p style="margin:0">一<br>二<br>三</p><div style="height:40px;overflow:hidden"><p style="margin:0">四<br>五<br>六</p></div></div>');
    const r = rig();
    const lines = r.slot('a').textLines?.(r.id($('#box'))) ?? [];
    const top = $('#box').getBoundingClientRect().top;
    expect(lines.map((l) => Math.round((l.y - top) / 24))).toEqual([0, 1, 2, 3]);
  });

  it('横着滚的代码块里比框宽的行：只给看得见的那一截，两头都不伸到框外去；整个滚出去的不给', () => {
    fixture(`<div style="width:320px;overflow:hidden"><pre id="code" style="margin:0 0 0 20px;padding:0 10px;width:200px;overflow-x:auto;font:16px/24px monospace">${'x'.repeat(80)}\nshort\n${'y'.repeat(30)}<b>${'z'.repeat(50)}</b></pre></div>`);
    const r = rig();
    const code = $('#code');
    const box = code.getBoundingClientRect();
    const lines = (): Array<readonly [number, number]> => (r.slot('a').textLines?.(r.id(code)) ?? []).map((l) => [Math.round(l.x - box.x), Math.round(l.x + l.width - box.x)] as const);
    expect(lines()).toEqual([[10, 220], [10, expect.any(Number) as number], [10, 220]]);
    expect(lines()[1]?.[1]).toBeLessThan(100);
    code.scrollLeft = 200;
    expect(lines()).toEqual([[0, 220], [0, 220]]);
    code.scrollLeft = code.scrollWidth;
    expect(lines()).toEqual([[0, 210], [0, 210]]);
  });

  afterEach(cleanup);

  it('按行给出文字的外框：两行的段落给两条，末行比元素窄；输入控件与敏感区给空', () => {
    fixture(`
      <p id="para" style="width:300px;margin:8px;font:16px/24px monospace">aaaa bbbb cccc dddd eeee ffff gggg hhhh</p>
      <input id="field" value="secret" />
      <div data-pawge-sensitive><p id="hush" style="width:300px">private words</p></div>`);
    const r = rig();
    const slot = r.slot('a');
    const lines = slot.textLines?.(r.id($('#para'))) ?? [];
    const box = $('#para').getBoundingClientRect();
    expect(lines.length).toBe(2);
    const [first, last] = lines;
    expect(first?.y).toBeLessThan(last?.y ?? 0);
    expect(last?.width).toBeLessThan(box.width - 20);
    for (const l of lines) {
      expect(l.x).toBeGreaterThanOrEqual(box.x - 0.5);
      expect(l.x + l.width).toBeLessThanOrEqual(box.right + 0.5);
      expect(l.height).toBeGreaterThan(10);
    }
    expect(slot.textLines?.(r.id($('#field')))).toEqual([]);
    expect(slot.textLines?.(r.id($('#hush')))).toEqual([]);
  });

  it('很长的一块（几百行）滚到中间：窗口里看得见的行一行不少', () => {
    fixture(`<pre id="long" style="margin:0;font:16px/24px monospace">${Array.from({ length: 300 }, (_, i) => `line ${String(i)}`).join('\n')}</pre>`);
    const r = rig();
    $('#long').scrollIntoView({ block: 'center' });
    const lines = r.slot('a').textLines?.(r.id($('#long'))) ?? [];
    const shown = lines.filter((l) => l.y >= 0 && l.y + l.height <= window.innerHeight);
    expect(shown.length).toBeGreaterThanOrEqual(Math.floor(window.innerHeight / 24) - 1);
    // 上面、下面各再记一些，不全量完：盖章要知道后面还有没有字
    expect(lines.some((l) => l.y > window.innerHeight)).toBe(true);
    expect(lines.length).toBeLessThan(shown.length + 135);
  });

  it('折起来看不见的字不算：<details> 收着的时候只有问题那一行，里面的答案给空；展开以后才有', () => {
    fixture('<details id="fold" style="width:300px;font:16px/24px sans-serif"><summary>Question</summary><p id="answer" style="margin:0">The answer</p></details>');
    const r = rig();
    const slot = r.slot('a');
    const lines = (sel: string): number => (slot.textLines?.(r.id($(sel))) ?? []).length;
    expect([lines('#fold'), lines('#answer')]).toEqual([1, 0]);
    $('#fold').setAttribute('open', '');
    expect([lines('#fold'), lines('#answer')]).toEqual([2, 1]);
  });

  it('包在 display: contents 里的字照样看得见，算一行', () => {
    fixture('<p id="wrapped" style="margin:0;font:16px/24px sans-serif"><span style="display:contents"><b style="display:contents">Seen</b></span></p>');
    const r = rig();
    expect(r.slot('a').textLines?.(r.id($('#wrapped')))).toHaveLength(1);
  });

  it('代码块角上的复制按钮不是一行字：不去划线，也不拿放大镜照；问的就是按钮自己时照给', () => {
    fixture(`<pre id="code" style="position:relative;width:400px;margin:0;font:16px/24px monospace">npm install
<button id="copy" style="position:absolute;right:0;top:48px">Copy</button><span role="button" style="position:absolute;right:0;top:80px">Wrap</span></pre>`);
    const r = rig();
    const slot = r.slot('a');
    expect(slot.textLines?.(r.id($('#code')))).toHaveLength(1);
    expect(slot.textLines?.(r.id($('#copy')))).toHaveLength(1);
  });

  it('两栏里同一高度的字是两行，不连成一条跨过中间空白的线', () => {
    fixture(`
      <div id="cols" style="display:grid;grid-template-columns:200px 200px;column-gap:80px;width:480px;font:16px/24px monospace">
        <p style="margin:0">left one</p><p style="margin:0">right one</p>
      </div>`);
    const r = rig();
    const lines = r.slot('a').textLines?.(r.id($('#cols'))) ?? [];
    expect(lines.length).toBe(2);
    for (const l of lines) expect(l.width).toBeLessThan(200);
  });
});
