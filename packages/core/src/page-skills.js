/**
 * Pawge Page Skills — 页面互动技能执行层（引擎层）
 *
 * 技能不是朝元素扔特效，而是对页面内容做一件看得见、读得懂、能撤销的事：
 * 划重点（荧光笔划过一行字）、折页角、盖章、摘字、放大镜、书签定位，
 * 通用池则是轻敲涟漪、划线、折角。宠物先老老实实走/爬到内容旁边再施放
 *（大脑负责接近），后果落在内容本身并停留数秒，再自行恢复。绝不画宠物
 * 到目标的牵引线——横贯页面的珊瑚弦是 li 明确否掉的红线。
 *
 * 红线：
 * - 绝不改布局 / DOM / 文本；后果画在自有 overlay 画布上，逐帧按目标实时
 *   rect 对齐（滚动时标记跟着内容走），pointer-events:none、打印隐藏。
 * - skillEffects 'real' 时个别技能会短暂触碰目标本体（摘字时原字变淡、
 *   盖章时轻压、折角时微掀），只写 transform/filter/transform-origin，
 *   动前 snapshot 内联原值、播完逐字恢复；外部改写则只撤回我们写入的值。
 *   目标被悬停/聚焦/外部动画驱动/含 fixed 后代/过大/是宠物站立平台时
 *   自动降级为纯 overlay。'visual' 永远纯 overlay（不淡化原内容）；
 *   'off' 由大脑处理（只喊名）。reduced-motion 时无牵引旅行、后果淡入淡出。
 * - 禁区/隐私区/表单目标由大脑选目标时排除，这里再兜底检查；播放中用户
 *   开始与目标交互（悬停/聚焦）或目标被移除/尺寸剧变，立即淡出并恢复。
 * - 所有动画为平滑渐变，闪烁远低于 3 次/秒。
 *
 * 材质推断（materials）与反应表（reactions）仍是底层物理：大脑用材质亲和
 * 参与选目标，元素决定墨色；但呈现层不再是元素粒子命中。
 */

import { ELEMENT_STYLE } from './reactions.js';
import {
  fxAnims, fxEnsureCanvas, fxStartLoop, fxClamp01, fxEase, fxSeeded,
  fxIsInteracting, fxHasFixedDescendant, fxDrawClip,
  fxSoftShadow, fxDrawPaperRing,
  FX_PAPER, FX_PAPER_SHADE, FX_INK, FX_CORAL, FX_CORAL_DARK,
} from './effects.js';

export const PAGE_INTERACTIONS = [
  'highlight', 'dog-ear', 'stamp', 'pluck-glyph', 'magnify', 'bookmark-tie',
  'tap-ripple', 'underline', 'corner-fold',
];

// 旧包（只有 element/effects、没有 interaction）按元素映射到页面互动，
// 旧技能定义继续可用，只是呈现从元素特效变成对内容做的事。
const LEGACY_ELEMENT_INTERACTION = {
  fire: 'highlight', water: 'underline', electric: 'tap-ripple', ice: 'magnify',
  wind: 'corner-fold', shadow: 'stamp', light: 'highlight', gravity: 'bookmark-tie',
  sound: 'tap-ripple', data: 'pluck-glyph',
};

export function skillInteraction(skill) {
  if (!skill) return null;
  if (PAGE_INTERACTIONS.includes(skill.interaction)) return skill.interaction;
  return LEGACY_ELEMENT_INTERACTION[skill.element] || 'tap-ripple';
}

// durationMs = 后果总时长（可长于施法姿态，标记停留时宠物已回到日常）；
// castMs = 宠物保持施法姿态的时长。
const INTERACTION_TIMING = {
  highlight: { durationMs: 5200, castMs: 1900 },
  'dog-ear': { durationMs: 4800, castMs: 1700 },
  stamp: { durationMs: 4600, castMs: 1600 },
  'pluck-glyph': { durationMs: 3900, castMs: 3400 },
  magnify: { durationMs: 4800, castMs: 3100 },
  'bookmark-tie': { durationMs: 6500, castMs: 2300 },
  'tap-ripple': { durationMs: 2300, castMs: 1500 },
  underline: { durationMs: 4400, castMs: 1700 },
  'corner-fold': { durationMs: 4400, castMs: 1600 },
};

/** 技能时序（大脑据此让施法姿态保持到互动主体完成，而不是 1 秒就站回去）。 */
export function skillTiming(skill) {
  return INTERACTION_TIMING[skillInteraction(skill)] || { durationMs: 2400, castMs: 1500 };
}

function psSeg(p, a, b) {
  return fxEase(fxClamp01((p - a) / Math.max(0.0001, b - a)));
}
function psLerp(a, b, t) { return a + (b - a) * t; }
function psArc(a, b, t, lift) {
  const mx = (a.x + b.x) / 2;
  const my = Math.min(a.y, b.y) - lift;
  const u = 1 - t;
  return {
    x: u * u * a.x + 2 * u * t * mx + t * t * b.x,
    y: u * u * a.y + 2 * u * t * my + t * t * b.y,
  };
}
function psIsZoneOrForm(el) {
  if (!el || el.nodeType !== 1) return true;
  if (el.matches('input, textarea, select, [contenteditable]:not([contenteditable="false"]), [data-pawge-zone]')) return true;
  if (el.closest && el.closest('[data-pawge-zone], [data-pawge-ignore]')) return true;
  return false;
}
function psTextOf(el) {
  return ((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim();
}
function psHasImage(el) {
  return el.tagName === 'IMG' || Boolean(el.querySelector && el.querySelector('img'));
}

/**
 * 某个页面互动对这个目标是否成立（0 = 不成立，大脑据此排除；>0 为适配度）。
 * 只做廉价判断（尺寸/文本量/标签），精确几何在 playPageSkill 里准备，
 * 准备失败同样返回 null 由大脑无冷却中止。
 */
export function pageSkillSuitability(interaction, el) {
  if (!el || el.nodeType !== 1 || !el.isConnected || psIsZoneOrForm(el)) return 0;
  const r = el.getBoundingClientRect();
  const w = r.width;
  const h = r.height;
  if (w < 24 || h < 12) return 0;
  const textLen = psTextOf(el).length;
  const tag = el.tagName;
  const isHeading = /^H[1-6]$/.test(tag);
  const isCardish = tag === 'ARTICLE' || tag === 'SECTION' || tag === 'BLOCKQUOTE'
    || tag === 'PRE' || tag === 'FIGURE' || /card|panel|callout|tile|widget/i.test(String(el.className || ''));
  // 代码块/等宽文本上划线摘字读起来像坏掉的选中态：文字类互动与折角绕开
  // 它们（盖章/书签落在代码卡上仍然成立）。超大容器（整屏 section）一律
  // 不成立：折角落在页面角落、印章盖在版块边缘都读不出“对这块内容做的事”。
  const isCode = tag === 'PRE' || tag === 'CODE'
    || /code|terminal|console|snippet/i.test(String(el.className || ''));
  switch (interaction) {
    case 'highlight':
    case 'underline':
      if (textLen < 4 || w < 80 || w > 980 || h > 640 || isCode) return 0;
      return 0.62 + (isHeading ? 0.28 : 0) + (tag === 'P' || tag === 'BLOCKQUOTE' ? 0.12 : 0);
    case 'pluck-glyph':
      if (textLen < 2 || w < 50 || w > 980 || h > 640 || isCode) return 0;
      return 0.55 + (isHeading ? 0.4 : 0) + (tag === 'P' ? 0.08 : 0);
    case 'magnify':
      if ((textLen < 4 && !psHasImage(el)) || w < 90 || w > 980 || h < 26 || h > 640 || isCode) return 0;
      // 大标题字已经够大，放大镜罩上去只剩半个字：正文/小标题才是它的主场
      return 0.6 + (tag === 'P' || tag === 'BLOCKQUOTE' ? 0.24 : 0)
        + (/^H[3-6]$/.test(tag) ? 0.14 : 0) + (tag === 'H1' || tag === 'H2' ? -0.34 : 0)
        + (psHasImage(el) ? 0.12 : 0);
    case 'dog-ear':
    case 'corner-fold':
      if (w < 130 || w > 760 || h < 62 || h > 460 || isCode) return 0;
      return 0.6 + (isCardish ? 0.32 : 0);
    case 'stamp':
      if (w < 90 || w > 900 || h < 46 || h > 560) return 0;
      return 0.62 + (isCardish ? 0.24 : 0) + (isHeading ? 0.08 : 0);
    case 'bookmark-tie':
      if (w < 80 || w > 900 || h < 32 || h > 560) return 0;
      return 0.6 + (isHeading ? 0.26 : 0) + (isCardish ? 0.18 : 0);
    case 'tap-ripple':
      if (w < 40 || w > 760 || h < 22 || h > 460) return 0;
      return 0.66;
    default:
      return 0;
  }
}

/* ---------------- 内容几何（文本行 / 字形 / 放大镜克隆） ---------------- */

function psTextNodes(el, cap = 60) {
  const out = [];
  if (!el || typeof document === 'undefined' || !document.createTreeWalker) return out;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || /^(SCRIPT|STYLE|TEXTAREA|NOSCRIPT)$/.test(parent.tagName)) return NodeFilter.FILTER_REJECT;
      if (parent.closest('[data-pawge-zone], [data-pawge-ignore], [aria-hidden="true"]')) return NodeFilter.FILTER_REJECT;
      if (!node.nodeValue || node.nodeValue.trim().length < 2) return NodeFilter.FILTER_REJECT;
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let node = walker.nextNode();
  while (node && out.length < cap) {
    out.push(node);
    node = walker.nextNode();
  }
  return out;
}

function psFontOf(parentEl) {
  const cs = window.getComputedStyle(parentEl);
  const size = parseFloat(cs.fontSize) || 16;
  return {
    size,
    font: `${cs.fontStyle || 'normal'} ${cs.fontWeight || '400'} ${size}px ${cs.fontFamily || 'sans-serif'}`,
    color: cs.color || FX_INK,
    heading: Boolean(parentEl.closest && parentEl.closest('h1,h2,h3,h4,h5,h6')),
  };
}

function psRangeRects(node, start, end) {
  try {
    const range = document.createRange();
    range.setStart(node, start);
    range.setEnd(node, end);
    return [...range.getClientRects()].filter((r) => r.width > 4 && r.height > 5);
  } catch (_) {
    return [];
  }
}

/** 挑一行最值得划的文字：标题优先、字号大、行宽适中。返回相对目标 rect 的偏移。 */
function psPickTextLine(el, elRect) {
  let best = null;
  for (const node of psTextNodes(el)) {
    const parent = node.parentElement;
    const f = psFontOf(parent);
    for (const r of psRangeRects(node, 0, node.nodeValue.length)) {
      if (r.width < 64 || r.height < 9 || r.height > 72) continue;
      if (r.bottom < 0 || r.top > (window.innerHeight || 820)) continue;
      const score = (f.heading ? 90 : 0) + f.size * 2.2 + Math.min(r.width, 440) / 14
        - Math.abs(r.top - elRect.top) / 60;
      if (!best || score > best.score) {
        best = {
          score,
          dx: r.left - elRect.left,
          dy: r.top - elRect.top,
          w: Math.min(r.width, 540),
          h: r.height,
          fontSize: f.size,
        };
      }
    }
  }
  return best;
}

/** 摘一个字：标题里挑一个实字，拿到它的精确 rect / 字体 / 颜色。 */
function psPickGlyph(el, elRect) {
  const nodes = psTextNodes(el)
    .map((node) => ({ node, f: psFontOf(node.parentElement) }))
    .sort((a, b) => (b.f.heading - a.f.heading) || (b.f.size - a.f.size));
  for (const { node, f } of nodes) {
    const text = node.nodeValue;
    const chars = [];
    let idx = 0;
    for (const ch of text) {
      if (/[\p{L}\p{N}]/u.test(ch)) chars.push({ ch, start: idx, end: idx + ch.length });
      idx += ch.length;
    }
    if (chars.length < 2) continue;
    // 挑靠前三分之一处的一个字（读者一眼能发现少了它，又不摘首字）
    const pick = chars[Math.min(chars.length - 1, Math.max(0, Math.floor(chars.length * 0.34)))];
    const rects = psRangeRects(node, pick.start, pick.end);
    if (!rects.length) continue;
    const r = rects[0];
    if (r.width < 5 || r.height < 9) continue;
    return {
      ch: pick.ch,
      dx: r.left - elRect.left,
      dy: r.top - elRect.top,
      w: r.width,
      h: r.height,
      font: f.font,
      fontSize: f.size,
      color: f.color,
    };
  }
  return null;
}

/** 放大镜克隆素材：逐词 rect + 文本（或图片），偏移相对目标 rect。 */
function psCloneSegments(el, elRect) {
  const img = el.tagName === 'IMG' ? el : (el.querySelector ? el.querySelector('img') : null);
  if (img && img.getBoundingClientRect().width >= elRect.width * 0.55) {
    const r = img.getBoundingClientRect();
    return { image: img, dx: r.left - elRect.left, dy: r.top - elRect.top, w: r.width, h: r.height, segments: [] };
  }
  const segments = [];
  for (const node of psTextNodes(el, 40)) {
    const f = psFontOf(node.parentElement);
    const text = node.nodeValue;
    // CJK 逐字成段（整段中文是一个 token 会跨行、rect 失真），拉丁词整词成段
    const tokens = [];
    {
      let i = 0;
      while (i < text.length) {
        const ch = text[i];
        if (/\s/.test(ch)) { i += 1; continue; }
        if (/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(ch)) {
          tokens.push({ text: ch, index: i });
          i += 1;
        } else {
          let j = i;
          while (j < text.length && !/[\s\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(text[j])) j += 1;
          tokens.push({ text: text.slice(i, j), index: i });
          i = j;
        }
      }
    }
    for (const m of tokens) {
      if (segments.length >= 240) break;
      const rects = psRangeRects(node, m.index, m.index + m.text.length);
      if (rects.length) {
        const r = rects[0];
        segments.push({
          text: m.text,
          dx: r.left - elRect.left,
          dy: r.top - elRect.top,
          w: r.width,
          h: r.height,
          font: f.font,
          fontSize: f.size,
          color: f.color,
        });
      }
    }
    if (segments.length >= 240) break;
  }
  return segments.length ? { image: null, segments } : null;
}

function psTransparentOf(color) {
  const m = String(color || '').match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/);
  return m ? `rgba(${m[1]},${m[2]},${m[3]},0)` : 'rgba(255,255,255,0)';
}

function psSampleBg(el) {
  let cur = el;
  while (cur && cur.nodeType === 1) {
    const bg = window.getComputedStyle(cur).backgroundColor;
    if (bg && bg !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(bg)) return bg;
    cur = cur.parentElement;
  }
  return FX_PAPER;
}

/* ---------------- 本体触碰（snapshot 逐字恢复） ---------------- */

let psNormEl = null;
function psNormalizeStyleValue(prop, value) {
  if (!value) return '';
  try {
    if (!psNormEl) psNormEl = document.createElement('div');
    psNormEl.style[prop] = '';
    psNormEl.style[prop] = value;
    return psNormEl.style[prop] || value;
  } catch (_) {
    return value;
  }
}

function psBodyTouch(el, opts) {
  if (opts.skillEffects !== 'real' || opts.reducedMotion) return null;
  if (opts.bodyExemptEls && opts.bodyExemptEls.has(el)) return null;
  if (fxIsInteracting(el) || psIsZoneOrForm(el)) return null;
  try {
    if (el.getAnimations && el.getAnimations().some((a) => a.playState === 'running')) return null;
  } catch (_) { /* ignore */ }
  if (fxHasFixedDescendant(el)) return null;
  const r = el.getBoundingClientRect();
  if (r.width * r.height > 620000) return null;
  const orig = {
    transform: el.style.transform || '',
    filter: el.style.filter || '',
    transformOrigin: el.style.transformOrigin || '',
  };
  const written = { ...orig };
  let restored = false;
  return {
    apply(transform, filter, origin) {
      if (restored || !el.isConnected) return;
      written.transform = orig.transform ? `${orig.transform} ${transform}`.trim() : transform;
      written.filter = orig.filter ? `${orig.filter} ${filter}`.trim() : filter;
      written.transformOrigin = origin || orig.transformOrigin;
      el.style.transform = written.transform;
      el.style.filter = written.filter;
      if (origin) el.style.transformOrigin = origin;
      if (el.dataset) el.dataset.pawgeFx = '1';
    },
    restore() {
      if (restored) return;
      restored = true;
      if (!el.isConnected) return;
      for (const prop of ['transform', 'filter', 'transformOrigin']) {
        // 只在当前值仍是我们写入的值时逐字恢复；外部已改写则尊重外部最新值。
        // 浏览器会规范化写入值（-0.380deg -> -0.38deg），比较前先同样规范化。
        if (psNormalizeStyleValue(prop, el.style[prop] || '')
          === psNormalizeStyleValue(prop, written[prop])) {
          el.style[prop] = orig[prop];
        }
      }
      if (el.style.length === 0) el.removeAttribute('style');
      if (el.dataset) delete el.dataset.pawgeFx;
    },
  };
}

/* ---------------- 绘制小件 ---------------- */

/** 背景是否偏暗（决定镜圈/描边用墨色还是纸色）。 */
function psIsDarkColor(color) {
  const m = String(color || '').match(/rgba?\((\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (!m) return false;
  const lum = (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) / 255;
  return lum < 0.42;
}

/**
 * 按 range rect 的中心画一行字：canvas 的 middle 基线对 CJK/衬线字会偏高，
 * 用 alphabetic 基线 + 0.36em 把字形中心对回 rect 中心（放大镜克隆与
 * 摘字原位字影都靠这个对齐，否则放大字与原字错位一截）。
 */
function psFillTextCentered(c, text, x, centerY, fontSize) {
  c.textBaseline = 'alphabetic';
  c.fillText(text, x, centerY + fontSize * 0.36);
}

/** 盖章落点：在目标四角里挑文字最少的一角（印章落在留白处，不压字）。 */
function psPickStampSpot(el, elRect, fromPt) {
  const insetX = 40;
  const insetY = 40;
  const cands = [
    { dx: elRect.width - insetX, dy: insetY, pref: 0 },
    { dx: elRect.width - insetX, dy: elRect.height - insetY, pref: 0.08 },
    { dx: insetX, dy: elRect.height - insetY, pref: 0.16 },
    { dx: insetX, dy: insetY, pref: 0.24 },
  ].filter((s) => s.dx > 30 && s.dx < elRect.width - 14 && s.dy > 24 && s.dy < elRect.height - 10);
  if (!cands.length) return { dx: elRect.width - 44, dy: Math.min(40, elRect.height / 2) };
  const lines = [];
  for (const node of psTextNodes(el, 30)) {
    for (const r of psRangeRects(node, 0, node.nodeValue.length)) {
      lines.push({ x: r.left - elRect.left, y: r.top - elRect.top, w: r.width, h: r.height });
    }
  }
  let best = null;
  for (const s of cands) {
    let overlap = 0;
    for (const ln of lines) {
      const ox = Math.max(0, Math.min(s.dx + 30, ln.x + ln.w) - Math.max(s.dx - 30, ln.x));
      const oy = Math.max(0, Math.min(s.dy + 30, ln.y + ln.h) - Math.max(s.dy - 30, ln.y));
      overlap += ox * oy;
    }
    // 印章落在宠物手边的一角：隔着整张卡片飞过去盖章读作隔空施法
    const near = fromPt
      ? Math.hypot(elRect.left + s.dx - fromPt.x, elRect.top + s.dy - fromPt.y) / 480 : 0;
    const score = overlap / 1100 + s.pref + near;
    if (!best || score < best.score) best = { ...s, score };
  }
  return best;
}

function psRoundRect(c, x, y, w, h, r) {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.lineTo(x + w - rr, y);
  c.quadraticCurveTo(x + w, y, x + w, y + rr);
  c.lineTo(x + w, y + h - rr);
  c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  c.lineTo(x + rr, y + h);
  c.quadraticCurveTo(x, y + h, x, y + h - rr);
  c.lineTo(x, y + rr);
  c.quadraticCurveTo(x, y, x + rr, y);
  c.closePath();
}

/* ---------------- 主入口 ---------------- */

// 同一元素同时只允许一个页面互动：新技能淡出旧标记。否则两个本体触碰
// 的 snapshot 互相套娃，恢复顺序错了会留 transform/filter 残值。
const psActiveByEl = new Map();

/**
 * 在目标元素上播放一个页面互动技能。
 * opts: { skillEffects, reducedMotion, fromPt, facing, locale, bodyExempt, stampText }
 * 成功返回 { cancel(), durationMs, castMs, interaction }；几何不成立返回 null
 *（调用方据此无冷却中止，如目标没有可摘的字）。
 */
export function playPageSkill(el, skill, opts = {}) {
  if (!el || el.nodeType !== 1 || !el.isConnected || psIsZoneOrForm(el)) return null;
  const interaction = skillInteraction(skill);
  if (!interaction || pageSkillSuitability(interaction, el) <= 0) return null;
  const mode = opts.skillEffects || 'real';
  if (mode === 'off') return null;
  const reduced = Boolean(opts.reducedMotion);
  const timing = INTERACTION_TIMING[interaction];
  const durationMs = reduced ? 1300 : timing.durationMs;
  const castMs = reduced ? 800 : timing.castMs;
  const elRect0 = el.getBoundingClientRect();
  // 目标整块在视口外不成立：标记画在屏外只会在滚回时突然出现
  if (elRect0.bottom < 0 || elRect0.top > (window.innerHeight || 820)
    || elRect0.right < 0 || elRect0.left > (window.innerWidth || 1280)) return null;
  const accent = (skill.particle && skill.particle.color)
    || (ELEMENT_STYLE[skill.element] && ELEMENT_STYLE[skill.element].color) || FX_CORAL;
  const fromPt = opts.fromPt || { x: elRect0.left - 40, y: elRect0.bottom + 30 };
  const facing = opts.facing || 1;
  const zh = String(opts.locale || '').startsWith('zh');
  const seed = Math.random() * 1000;

  // 几何准备（失败即不成立）
  let line = null;
  let glyph = null;
  let clone = null;
  if (interaction === 'highlight' || interaction === 'underline' || interaction === 'tap-ripple') {
    line = psPickTextLine(el, elRect0);
    if (!line && interaction !== 'tap-ripple') return null;
  }
  if (interaction === 'pluck-glyph') {
    glyph = psPickGlyph(el, elRect0);
    if (!glyph) return null;
  }
  if (interaction === 'magnify') {
    clone = psCloneSegments(el, elRect0);
    if (!clone) return null;
  }
  const stampSpot = interaction === 'stamp' ? psPickStampSpot(el, elRect0, fromPt) : null;
  const bg = psSampleBg(el);
  // 折角折在宠物手边、且压字少的一角（贴视口缘时让开，避免被切掉）
  let cornerSide = elRect0.right > (window.innerWidth || 1280) - 56 ? -1
    : elRect0.left < 56 ? 1
      : (fromPt.x < elRect0.left + elRect0.width / 2 ? -1 : 1); // 1=右上角 -1=左上角
  if ((interaction === 'dog-ear' || interaction === 'corner-fold')
    && elRect0.left >= 56 && elRect0.right <= (window.innerWidth || 1280) - 56) {
    const foldS = Math.max(26, Math.min(48, Math.min(elRect0.width, elRect0.height) * 0.32));
    const lines = [];
    for (const node of psTextNodes(el, 30)) {
      for (const rr of psRangeRects(node, 0, node.nodeValue.length)) {
        lines.push({ x: rr.left - elRect0.left, y: rr.top - elRect0.top, w: rr.width, h: rr.height });
      }
    }
    const cornerScore = (side) => {
      const cx0 = side > 0 ? elRect0.width - foldS : 0;
      let overlap = 0;
      for (const ln of lines) {
        const ox = Math.max(0, Math.min(cx0 + foldS, ln.x + ln.w) - Math.max(cx0, ln.x));
        const oy = Math.max(0, Math.min(foldS, ln.y + ln.h) - Math.max(0, ln.y));
        overlap += ox * oy;
      }
      const cornerX = elRect0.left + (side > 0 ? elRect0.width : 0);
      return overlap / 700 + Math.abs(cornerX - fromPt.x) / 520;
    };
    cornerSide = cornerScore(1) <= cornerScore(-1) ? 1 : -1;
  }
  const exemptEls = new Set();
  if (opts.bodyExempt) {
    for (const item of opts.bodyExempt) {
      if (item) exemptEls.add(item.nodeType === 1 ? item : item.el);
    }
  }
  // 先撤旧互动的本体触碰，再 snapshot，保证原值干净
  const prevAnim = psActiveByEl.get(el);
  if (prevAnim && !prevAnim.done) prevAnim.fadeOut();
  const body = psBodyTouch(el, { skillEffects: mode, reducedMotion: reduced, bodyExemptEls: exemptEls });
  const stampText = opts.stampText
    || (skill.mark && (zh ? skill.mark['zh-CN'] || skill.mark.en : skill.mark.en || skill.mark['zh-CN']))
    || (zh ? '已阅' : 'READ');

  fxEnsureCanvas();
  const anim = {
    kind: `page-${interaction}`,
    el,
    start: performance.now(),
    durationMs,
    particleCount: 3,
    fading: 0,
    done: false,
    vw0: window.innerWidth || 0,
    vh0: window.innerHeight || 0,
    fadeOut() {
      if (anim.done) return;
      if (!anim.fading) anim.fading = performance.now();
      if (body) body.restore();
      fxStartLoop();
    },
    draw(c, now) {
      if (anim.done) return false;
      const finish = () => {
        anim.done = true;
        if (psActiveByEl.get(el) === anim) psActiveByEl.delete(el);
        if (body) body.restore();
        return false;
      };
      if (!el.isConnected) return finish();
      const r = el.getBoundingClientRect();
      // 目标尺寸剧变（布局重排）时标记已对不齐，淡出恢复
      if (Math.abs(r.width - elRect0.width) > 6 || Math.abs(r.height - elRect0.height) > 6) {
        if (!anim.fading) anim.fading = now;
      }
      if (!anim.fading && (fxIsInteracting(el) || psIsZoneOrForm(el))) anim.fading = now;
      // 视口尺寸变化（resize/旋转）后行/字形/克隆偏移可能已对不齐：淡出，
      // 不留错位残影。目标整块滚出视口同样淡出，不在屏外继续画。
      if (!anim.fading && (Math.abs((window.innerWidth || 0) - anim.vw0) > 2
        || Math.abs((window.innerHeight || 0) - anim.vh0) > 2)) anim.fading = now;
      if (!anim.fading && (r.bottom < -40 || r.top > (window.innerHeight || 820) + 40
        || r.right < -40 || r.left > (window.innerWidth || 1280) + 40)) anim.fading = now;
      let fadeK = 1;
      if (anim.fading) {
        fadeK = fxClamp01(1 - (now - anim.fading) / 200);
        if (body) body.restore();
        if (fadeK <= 0) return finish();
      }
      const p = fxClamp01((now - anim.start) / durationMs);
      if (p >= 1 && !anim.fading) return finish();
      // reduced-motion：后果直接淡入、停留、淡出，无旅行/摆动
      const enter = reduced ? psSeg(p, 0, 0.18) : null;
      const holdAlpha = reduced
        ? Math.min(enter, 1 - psSeg(p, 0.78, 1)) * fadeK
        : fadeK;
      const t = (now - anim.start) / 1000;

      if (interaction === 'highlight' || interaction === 'underline') {
        const lx = r.left + line.dx;
        const ly = r.top + line.dy;
        const sweep = reduced ? 1 : psSeg(p, 0.02, 0.26);
        const out = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.8, 1);
        const alpha = Math.min(out, reduced ? enter : 1) * fadeK;
        const w = line.w * sweep;
        // 从宠物所在一侧扫起：丝带扫到哪，笔痕长到哪
        const sweepDir = fromPt.x > lx + line.w / 2 ? -1 : 1;
        const sx0 = sweepDir > 0 ? lx : lx + line.w;
        const sx1 = sx0 + sweepDir * w;
        if (w > 2 && alpha > 0.01) {
          c.save();
          if (interaction === 'highlight') {
            const hh = Math.max(9, line.h * 0.78);
            const y = ly + line.h - hh + 1;
            const dark = psIsDarkColor(bg);
            const x0 = Math.min(sx0, sx1);
            // 两遍笔触：先一层宽而淡的晕染（墨渗进纸纹），再一层实芯；
            // 两端收尖（起笔/收笔的斜切），不是方头贴纸条。
            const strokePath = (inset, grow) => {
              c.beginPath();
              const a = x0 - 3 + inset;
              const b = x0 + w + 3 - inset;
              c.moveTo(a, y + hh * 0.32 - grow);
              for (let i = 1; i <= 6; i += 1) {
                c.lineTo(a + (b - a) * (i / 6), y - grow + (fxSeeded(seed, i) - 0.5) * 2.6);
              }
              c.lineTo(b, y + hh * 0.68 + grow);
              for (let i = 5; i >= 0; i -= 1) {
                c.lineTo(a + (b - a) * (i / 6), y + hh + grow + (fxSeeded(seed, i + 20) - 0.5) * 2.6);
              }
              c.closePath();
            };
            c.globalAlpha = alpha * (dark ? 0.16 : 0.2);
            c.fillStyle = '#EFC65C';
            strokePath(-2, 2.2);
            c.fill();
            c.globalAlpha = alpha * (dark ? 0.34 : 0.4);
            strokePath(0, 0);
            c.fill();
            // 墨在下缘积聚的一道深线（荧光笔压痕）
            c.globalAlpha = alpha * 0.22;
            c.strokeStyle = '#C9932F';
            c.lineWidth = 1.6;
            c.lineCap = 'round';
            c.beginPath();
            c.moveTo(x0 + 2, y + hh - 1.5);
            c.lineTo(x0 + Math.max(2, w - 2), y + hh - 2.5);
            c.stroke();
            // 扫动中的湿润笔尖：前端一小段更浓更亮，停下后即成收尾墨点
            c.globalAlpha = alpha * 0.3;
            c.fillStyle = '#D9A83C';
            c.beginPath();
            c.ellipse(sx1, y + hh / 2, 5, hh * 0.4, 0, 0, Math.PI * 2);
            c.fill();
          } else {
            // 划线是铅笔墨线，不是珊瑚红线（红线类已整类清除）
            // 铅笔线：主线 + 一道错开半毫米的淡影（笔尖两次蹭过纸面），
            // 起收笔渐细靠分段描摹实现
            const y = ly + line.h + 3;
            for (const pass of [{ dy: 1.1, a: 0.22, lw: 1.4 }, { dy: 0, a: 0.88, lw: 2.6 }]) {
              c.globalAlpha = alpha * pass.a;
              c.strokeStyle = psIsDarkColor(bg) ? '#D8C9AE' : '#6B5B45';
              c.lineCap = 'round';
              for (let i = 0; i < 8; i += 1) {
                const t0 = i / 8;
                const t1 = (i + 1) / 8;
                c.lineWidth = pass.lw * (0.55 + 0.45 * Math.sin(Math.min(1, t0 * 1.15) * Math.PI * 0.72));
                c.beginPath();
                c.moveTo(sx0 + sweepDir * w * t0, y + pass.dy + Math.sin(i * 1.7 + seed) * 1.1);
                c.lineTo(sx0 + sweepDir * w * t1, y + pass.dy + Math.sin((i + 1) * 1.7 + seed) * 1.1);
                c.stroke();
              }
            }
          }
          c.restore();
        }
        return true;
      }

      if (interaction === 'dog-ear' || interaction === 'corner-fold') {
        const foldIn = reduced ? enter : psSeg(p, 0.04, 0.24);
        const foldOut = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.82, 1);
        const f = Math.min(foldIn, foldOut) * fadeK;
        if (f <= 0.01) return true;
        const maxS = Math.max(26, Math.min(48, Math.min(r.width, r.height) * 0.32));
        // 折下去时先过冲一点再回弹定住（纸的弹性），不是线性长出来
        const settle = reduced ? fxEase(f)
          : fxEase(f) + Math.sin(Math.min(1, foldIn) * Math.PI) * 0.05 * foldOut;
        const s = maxS * settle;
        const cxr = cornerSide > 0 ? r.right : r.left;
        const dir = cornerSide;
        const A = { x: cxr - dir * s, y: r.top };
        const B = { x: cxr, y: r.top + s };
        const D = { x: cxr - dir * s, y: r.top + s };
        c.save();
        // 折起后露出的“下一页”暗角（带圆角切口，不盖出方角贴纸感）
        c.globalAlpha = 0.22 * f;
        c.fillStyle = '#8A6D4A';
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.lineTo(cxr - dir * 10, r.top);
        c.quadraticCurveTo(cxr, r.top, cxr, r.top + 10);
        c.lineTo(B.x, B.y);
        c.closePath();
        c.fill();
        // 页角投在卡面上的软影
        c.globalAlpha = 0.14 * f;
        c.fillStyle = FX_INK;
        c.beginPath();
        c.moveTo(A.x - dir * 3, A.y + 5);
        c.lineTo(B.x - dir * 3, B.y + 5);
        c.lineTo(D.x - dir * 3, D.y + 5);
        c.closePath();
        c.fill();
        // 翻折的页角（纸背，暖米色与卡面拉开层次）+ 折痕
        c.globalAlpha = 0.98 * f;
        const grad = c.createLinearGradient(A.x, A.y, D.x, D.y);
        grad.addColorStop(0, '#F7EBD4');
        grad.addColorStop(1, '#E4CFA8');
        c.fillStyle = grad;
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.quadraticCurveTo(D.x - dir * s * 0.16, D.y - s * 0.16, B.x, B.y);
        c.lineTo(D.x, D.y);
        c.closePath();
        c.fill();
        // 纸背纤维与透印的字影：折起的页角是纸，不是米色三角贴纸
        c.save();
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.quadraticCurveTo(D.x - dir * s * 0.16, D.y - s * 0.16, B.x, B.y);
        c.lineTo(D.x, D.y);
        c.closePath();
        c.clip();
        c.globalAlpha = 0.1 * f;
        c.strokeStyle = '#8A6D4A';
        c.lineWidth = 2.2;
        for (let i = 0; i < 3; i += 1) {
          const gy = D.y - s * (0.22 + i * 0.2);
          c.beginPath();
          c.moveTo(Math.min(A.x, D.x) + 4, gy);
          c.lineTo(Math.max(A.x, D.x) - 3 - i * 5, gy);
          c.stroke();
        }
        c.globalAlpha = 0.16 * f;
        c.fillStyle = '#FFFDF4';
        for (let i = 0; i < 14; i += 1) {
          const fx = Math.min(A.x, D.x) + fxSeeded(seed, i + 40) * s;
          const fy = r.top + fxSeeded(seed, i + 60) * s;
          c.fillRect(fx, fy, 2.4, 0.9);
        }
        // 卷起的尖端受光
        const tipGrad = c.createRadialGradient(D.x, D.y, 1, D.x, D.y, s * 0.75);
        tipGrad.addColorStop(0, 'rgba(255,253,244,0.55)');
        tipGrad.addColorStop(1, 'rgba(255,253,244,0)');
        c.globalAlpha = f;
        c.fillStyle = tipGrad;
        c.fillRect(Math.min(A.x, D.x) - 2, r.top - 2, s + 6, s + 6);
        c.restore();
        c.globalAlpha = 0.55 * f;
        c.strokeStyle = FX_INK;
        c.lineWidth = 1.15;
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.quadraticCurveTo(D.x - dir * s * 0.16, D.y - s * 0.16, B.x, B.y);
        c.lineTo(D.x, D.y);
        c.closePath();
        c.stroke();
        c.globalAlpha = 0.35 * f;
        c.strokeStyle = '#8A6D4A';
        c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(A.x, A.y);
        c.lineTo(B.x, B.y);
        c.stroke();
        c.restore();
        if (body && !reduced) {
          body.apply(`rotate(${(-0.38 * dir * f).toFixed(3)}deg) translateY(${(-1.6 * f).toFixed(2)}px)`,
            '', `${cornerSide > 0 ? '100%' : '0%'} 0%`);
        }
        return true;
      }

      if (interaction === 'stamp') {
        const press = reduced ? enter : psSeg(p, 0.06, 0.2);
        const out = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.82, 1);
        const alpha = Math.min(press * 1.4, reduced ? 1 : psSeg(p, 0.02, 0.13)) * out * fadeK;
        if (alpha <= 0.01) return true;
        const cx = r.left + stampSpot.dx;
        const cy = r.top + stampSpot.dy;
        const travel = reduced ? 1 : psSeg(p, 0.02, 0.18);
        const pos = reduced ? { x: cx, y: cy } : psArc(fromPt, { x: cx, y: cy }, fxEase(travel), 46);
        const squash = !reduced && p > 0.16 && p < 0.34
          ? Math.sin(((p - 0.16) / 0.18) * Math.PI) : 0;
        const scale = psLerp(0.72, 1, fxEase(travel)) * (1 + squash * 0.06);
        const rad = 31;
        c.save();
        c.translate(pos.x, pos.y);
        // 落印后角度微微回正定住（手腕松开的瞬间）
        c.rotate(-0.19 + 0.045 * psSeg(p, 0.2, 0.42));
        c.scale(scale, scale * (1 - squash * 0.13));
        c.globalAlpha = alpha * 0.92;
        const stampInk = psIsDarkColor(bg) ? '#F08A76' : FX_CORAL_DARK;
        // 印泥不是矢量圆：外圈分段描摹，粗细/浓淡随角度起伏，偶有缺口；
        // 底下还有一道错开 1px 的淡影（盖章时手抖的双影）
        const inkRing = (rr, lw, aMul, dx, dy) => {
          c.strokeStyle = stampInk;
          c.lineCap = 'round';
          for (let i = 0; i < 28; i += 1) {
            const a0 = (i / 28) * Math.PI * 2;
            const a1 = ((i + 1.15) / 28) * Math.PI * 2;
            const dens = 0.55 + fxSeeded(seed, i + Math.round(rr)) * 0.6;
            if (fxSeeded(seed, i + 90) < 0.07) continue; // 印泥缺口
            c.globalAlpha = alpha * 0.92 * aMul * Math.min(1, dens);
            c.lineWidth = lw * (0.75 + fxSeeded(seed, i + 30) * 0.55);
            c.beginPath();
            c.arc(dx, dy, rr + (fxSeeded(seed, i + 50) - 0.5) * 1.1, a0, a1);
            c.stroke();
          }
        };
        inkRing(rad, 3, 0.32, 1.1, 0.8);
        inkRing(rad, 3, 1, 0, 0);
        inkRing(rad - 5, 1.4, 0.9, 0, 0);
        c.globalAlpha = alpha * 0.92;
        c.fillStyle = stampInk;
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = '700 11px system-ui, sans-serif';
        c.fillText('★', 0, -13);
        c.font = `700 ${stampText.length > 3 ? 11.5 : stampText.length > 2 ? 13 : 17}px system-ui, "PingFang SC", "Microsoft YaHei", sans-serif`;
        try { c.letterSpacing = stampText.length <= 2 ? '3px' : '1px'; } catch (_) { /* older canvas */ }
        c.fillText(stampText, stampText.length <= 2 ? 1.5 : 0, 9);
        try { c.letterSpacing = '0px'; } catch (_) { /* ignore */ }
        // 圈外溅出的小墨点（压印瞬间）
        c.globalAlpha = alpha * 0.5;
        c.fillStyle = stampInk;
        for (let i = 0; i < 9; i += 1) {
          const a = fxSeeded(seed, i + 120) * Math.PI * 2;
          const d = rad + 2.5 + fxSeeded(seed, i + 140) * 5;
          c.beginPath();
          c.arc(Math.cos(a) * d, Math.sin(a) * d, 0.7 + fxSeeded(seed, i + 160) * 1.1, 0, Math.PI * 2);
          c.fill();
        }
        // 印泥不匀：几处浅色斑驳
        c.globalAlpha = alpha * 0.16;
        c.fillStyle = bg; // 斑驳透出的是纸面本身（暗底上不能是白斑）
        for (let i = 0; i < 7; i += 1) {
          const a = fxSeeded(seed, i) * Math.PI * 2;
          const d = fxSeeded(seed, i + 9) * rad * 0.85;
          c.beginPath();
          c.arc(Math.cos(a) * d, Math.sin(a) * d, 2 + fxSeeded(seed, i + 17) * 4, 0, Math.PI * 2);
          c.fill();
        }
        c.restore();
        if (!reduced && squash > 0) {
          // 压印瞬间墨迹微微晕开（柔边光晕，不是手绘圈）
          c.save();
          c.globalAlpha = squash * 0.13 * fadeK;
          c.fillStyle = FX_CORAL_DARK;
          c.beginPath();
          c.ellipse(cx, cy + 2, rad + 6 + squash * 10, rad * 0.82 + squash * 7, -0.16, 0, Math.PI * 2);
          c.fill();
          c.restore();
          if (body) {
            body.apply(`scale(${(1 + squash * 0.005).toFixed(4)}, ${(1 - squash * 0.011).toFixed(4)})`,
              '', '50% 0%');
          }
        } else if (body && p >= 0.34) {
          body.restore();
        }
        return true;
      }

      if (interaction === 'pluck-glyph') {
        const gx = r.left + glyph.dx + glyph.w / 2;
        const gy = r.top + glyph.dy + glyph.h / 2;
        // 字抱在宠物头侧上方玩，不压气泡；大字号标题的字不放大成巨字
        const hand = {
          x: Math.max(54, Math.min((window.innerWidth || 1280) - 54, fromPt.x + facing * 46)),
          y: Math.max(64, Math.min((window.innerHeight || 820) - 48, fromPt.y + 4)),
        };
        const playScale = Math.max(1.05, Math.min(1.34, 35 / Math.max(12, glyph.fontSize)));
        let pos = { x: gx, y: gy };
        let scale = 1;
        let rot = 0;
        let copyAlpha = 1;
        let patchK = 0;
        if (reduced) {
          patchK = holdAlpha;
          pos = { x: gx + glyph.w * 0.9 + 10, y: gy - glyph.h * 0.55 };
          scale = Math.min(1.12, playScale);
          copyAlpha = holdAlpha;
        } else if (p < 0.16) {
          const k = fxEase(psSeg(p, 0.02, 0.16));
          pos = psArc({ x: gx, y: gy }, hand, k, 54);
          scale = psLerp(1, playScale, k);
          patchK = k;
          copyAlpha = k; // 拷贝随原字变淡才显形，避免原位双绘变粗
          rot = Math.sin(k * Math.PI) * 0.24 * facing;
        } else if (p < 0.64) {
          const q = (p - 0.16) / 0.48;
          pos = {
            x: hand.x + Math.sin(q * Math.PI * 3) * 13 * facing,
            y: hand.y - Math.abs(Math.sin(q * Math.PI * 2.5)) * 17 - 4,
          };
          scale = playScale + Math.sin(q * Math.PI * 5) * 0.04;
          rot = Math.sin(q * Math.PI * 3) * 0.24 * facing;
          patchK = 1;
          if (q > 0.15 && q < 0.9) {
            fxDrawPaperRing(c, pos.x, pos.y + 4, 17 + Math.sin(q * Math.PI * 6) * 3,
              0.28 * fadeK, '#8A6D4A', seed, 0.7);
          }
        } else if (p < 0.84) {
          const k = fxEase(psSeg(p, 0.64, 0.84));
          pos = psArc(hand, { x: gx, y: gy }, k, 48);
          scale = psLerp(playScale, 1, k);
          patchK = 1 - psSeg(p, 0.78, 0.9);
          copyAlpha = 1 - psSeg(p, 0.8, 0.92);
          rot = Math.sin(k * Math.PI) * -0.2 * facing;
        } else {
          patchK = 1 - psSeg(p, 0.84, 0.94);
          copyAlpha = 1 - psSeg(p, 0.84, 0.92);
        }
        // 原字位置：纸色补丁 + 淡淡的字影，读作“这个字被摘走了”
        if (patchK > 0.01) {
          c.save();
          const pad = 2.5;
          // 补丁边缘羽化（径向渐变），不留方块贴纸边
          const patchGrad = c.createRadialGradient(gx, gy, 1, gx, gy,
            Math.max(glyph.w, glyph.h) * 0.78 + pad * 2);
          patchGrad.addColorStop(0, bg);
          patchGrad.addColorStop(0.78, bg);
          // 羽化到同色透明（渐变到透明黑会在浅底上留一圈灰边；兼容 rgb 与 rgba）
          patchGrad.addColorStop(1, psTransparentOf(bg));
          c.globalAlpha = patchK * fadeK * (mode === 'visual' ? 0.45 : 0.97);
          c.fillStyle = patchGrad;
          c.fillRect(gx - glyph.w / 2 - pad * 3, gy - glyph.h / 2 - pad * 3,
            glyph.w + pad * 6, glyph.h + pad * 6);
          c.globalAlpha = patchK * fadeK * 0.15;
          c.fillStyle = glyph.color;
          c.font = glyph.font;
          c.textAlign = 'center';
          psFillTextCentered(c, glyph.ch, gx, gy, glyph.fontSize);
          c.restore(); // 不画珊瑚虚线框：字影本身已说明“被摘走了”
        }
        if (body && !reduced) {
          if (p < 0.84) {
            const dim = Math.min(psSeg(p, 0.04, 0.16), 1 - psSeg(p, 0.76, 0.9));
            body.apply('', `opacity(${(1 - dim * 0.13).toFixed(3)}) saturate(${(1 - dim * 0.18).toFixed(3)})`, '');
          } else {
            body.restore();
          }
        }
        // 被摘走的字本体（原字体/原颜色的拷贝）
        if (copyAlpha > 0.01) {
          c.save();
          fxSoftShadow(c, pos.x, pos.y + glyph.fontSize * scale * 0.72, glyph.fontSize * scale * 0.5,
            0.75 * copyAlpha * fadeK);
          c.translate(pos.x, pos.y);
          c.rotate(rot);
          c.scale(scale, scale);
          // 字是连一小片撕纸一起摘下来的：纸片衬底 + 撕口边，材质成立
          const sw = glyph.w * 0.6 + 3.5;
          const sh = glyph.h * 0.52 + 3;
          c.globalAlpha = copyAlpha * fadeK * 0.96;
          c.fillStyle = psIsDarkColor(bg) ? '#EFE6D4' : '#FFFDF6';
          c.strokeStyle = 'rgba(60,54,51,0.38)';
          c.lineWidth = 1 / Math.max(1, scale);
          c.beginPath();
          const j = (i) => (fxSeeded(seed, i + 200) - 0.5) * 3.2;
          c.moveTo(-sw + j(1), -sh + j(2));
          c.lineTo(-sw * 0.2, -sh + j(3));
          c.lineTo(sw + j(4), -sh * 0.9 + j(5));
          c.lineTo(sw * 0.94 + j(6), sh * 0.2);
          c.lineTo(sw * 0.8 + j(7), sh + j(8));
          c.lineTo(-sw * 0.1, sh * 0.9 + j(9));
          c.lineTo(-sw + j(10), sh * 0.6);
          c.closePath();
          c.fill();
          c.stroke();
          c.globalAlpha = copyAlpha * fadeK;
          c.fillStyle = psIsDarkColor(bg) ? '#3C3633' : glyph.color;
          c.font = glyph.font;
          c.textAlign = 'center';
          psFillTextCentered(c, glyph.ch, 0, 0, glyph.fontSize);
          c.restore();
        }
        return true;
      }

      if (interaction === 'magnify') {
        // 时序（li 指出“放大镜提前显字”）：回形针环先以小闭环从宠物手边
        // 飞到焦点——飞行途中镜内什么都不画；到达后环才展开，克隆文字随
        // 展开淡入、倍率从 1 长到目标倍率。克隆只在镜心已落在焦点上时出现。
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 820;
        const radFull = Math.max(50, Math.min(78, vw * 0.165, Math.max(r.height * 0.66, 60)));
        const travel = reduced ? 1 : psSeg(p, 0.02, 0.2);
        const reveal = reduced ? enter : psSeg(p, 0.2, 0.32);
        const scan = reduced ? 0.5 : psSeg(p, 0.32, 0.82);
        const out = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.86, 1);
        const ringAlpha = Math.min(reduced ? enter : travel * 2, 1) * out * fadeK;
        const cloneAlpha = reveal * out * fadeK;
        if (ringAlpha <= 0.01) return true;
        const rad = radFull * (0.3 + 0.7 * fxEase(reveal));
        const focusSeg = clone.segments && clone.segments.length
          ? clone.segments[Math.floor(clone.segments.length / 3)] : null;
        // 焦点沿真实文字行扫描（取同一行的字段位置插值），镜心下永远有字，
        // 不会出现一面空镜子罩在段落留白上。
        let focus;
        if (focusSeg) {
          const lineSegs = clone.segments
            .filter((s) => Math.abs(s.dy - focusSeg.dy) < 5)
            .sort((a, b) => a.dx - b.dx);
          let a = lineSegs[Math.floor(lineSegs.length * 0.22)] || focusSeg;
          let b = lineSegs[Math.floor(lineSegs.length * 0.72)] || focusSeg;
          // 从宠物所在一侧扫起，镜子不横穿整行才开始工作
          if (fromPt.x > r.left + r.width / 2) { const tmp = a; a = b; b = tmp; }
          focus = {
            x: r.left + psLerp(a.dx + a.w / 2, b.dx + b.w / 2, fxEase(scan)),
            y: r.top + focusSeg.dy + focusSeg.h / 2,
          };
        } else {
          focus = {
            x: r.left + r.width * psLerp(0.38, 0.6, fxEase(scan)),
            y: r.top + Math.min(r.height * psLerp(0.38, 0.62, fxEase(scan)), r.height - 8),
          };
        }
        // 飞行终点是扫描起点；展开后镜心才跟随扫描焦点
        const arrivePt = { x: focus.x, y: focus.y };
        if (!reduced && travel < 1) {
          // 扫描尚未开始时 focus 即扫描起点（scan=0），直接飞向它
          arrivePt.x = focus.x; arrivePt.y = focus.y;
        }
        let center = reduced ? focus : psArc(fromPt, arrivePt, fxEase(travel), 40);
        if (!reduced && travel >= 1) center = focus;
        // 镜心钳在视口内，环与回形针不被视口边缘切掉
        center = {
          x: vw > radFull * 2 + 16 ? Math.max(radFull + 6, Math.min(vw - radFull - 6, center.x)) : center.x,
          y: vh > radFull * 2 + 40 ? Math.max(radFull + 22, Math.min(vh - radFull - 8, center.y)) : center.y,
        };
        // 放大倍率按字号收敛：正文放大约 1.7 倍，大字只轻放大，不罩出半个字
        const avgFont = focusSeg ? focusSeg.fontSize : 16;
        const zoomFull = Math.max(1.2, Math.min(1.6, 27 / Math.max(11, avgFont)));
        const zoom = psLerp(1, zoomFull, fxEase(reveal));
        if (cloneAlpha > 0.01) {
          c.save();
          fxSoftShadow(c, center.x, center.y + rad + 8, rad * 0.8, 0.8 * cloneAlpha);
          // 镜内：放大的内容克隆（真映射：焦点内容放大到镜心），严格裁剪在环内
          c.beginPath();
          c.arc(center.x, center.y, Math.max(1, rad - 1.5), 0, Math.PI * 2);
          c.clip();
          c.globalAlpha = cloneAlpha * 0.98;
          c.fillStyle = bg;
          c.fillRect(center.x - rad, center.y - rad, rad * 2, rad * 2);
          // 暖色玻璃微 tint（纸面反光的温度，不是冷蓝镜面）
          c.globalAlpha = cloneAlpha * 0.07;
          c.fillStyle = '#FFF3DC';
          c.fillRect(center.x - rad, center.y - rad, rad * 2, rad * 2);
          if (clone.image && clone.image.complete && clone.image.naturalWidth) {
            const ix = r.left + clone.dx;
            const iy = r.top + clone.dy;
            c.globalAlpha = cloneAlpha;
            c.drawImage(clone.image,
              center.x + (ix - focus.x) * zoom, center.y + (iy - focus.y) * zoom,
              clone.w * zoom, clone.h * zoom);
          } else {
            for (const seg of clone.segments) {
              const sx = r.left + seg.dx;
              const sy = r.top + seg.dy + seg.h / 2;
              const dx = center.x + (sx - focus.x) * zoom;
              const dy = center.y + (sy - focus.y) * zoom;
              if (dx < center.x - rad - seg.w * zoom || dx > center.x + rad + 10
                || dy < center.y - rad - 24 || dy > center.y + rad + 24) continue;
              c.save();
              c.translate(dx, dy);
              c.scale(zoom, zoom);
              c.globalAlpha = cloneAlpha;
              c.fillStyle = seg.color;
              c.font = seg.font;
              c.textAlign = 'left';
              psFillTextCentered(c, seg.text, 0, 0, seg.fontSize);
              c.restore();
            }
          }
          // 镜圈内侧的压影：玻璃坐在纸上的一圈接触阴影
          c.globalAlpha = cloneAlpha * (psIsDarkColor(bg) ? 0.05 : 0.16);
          c.strokeStyle = FX_INK;
          c.lineWidth = 5;
          c.beginPath();
          c.arc(center.x, center.y, rad - 3.5, Math.PI * 0.55, Math.PI * 1.35);
          c.stroke();
          // 镜面微光（纸面反光，不是发光）
          c.globalAlpha = cloneAlpha * (psIsDarkColor(bg) ? 0.05 : 0.1);
          c.fillStyle = '#FFFFFF';
          c.beginPath();
          c.ellipse(center.x - rad * 0.36, center.y - rad * 0.44, rad * 0.42, rad * 0.18, -0.6, 0, Math.PI * 2);
          c.fill();
          c.restore();
        }
        // 回形针弯成的镜圈：双股铁丝 + 顶部小环（暗底上换纸色铁丝）
        c.save();
        c.globalAlpha = ringAlpha;
        c.strokeStyle = psIsDarkColor(bg) ? '#E8DFD2' : FX_INK;
        c.lineWidth = 2.4;
        c.beginPath();
        c.arc(center.x, center.y, rad, 0, Math.PI * 2);
        c.stroke();
        if (rad > 26) {
          c.lineWidth = 1.6;
          c.globalAlpha = ringAlpha * 0.75;
          c.beginPath();
          c.arc(center.x + 2.5, center.y - 2, rad - 4.5, Math.PI * 0.15, Math.PI * 1.72);
          c.stroke();
        }
        c.restore();
        fxDrawClip(c, center.x, center.y - rad - 6, 7 + 6 * fxEase(reveal), 0.12, ringAlpha);
        return true;
      }

      if (interaction === 'bookmark-tie') {
        // 系在宠物手边的上缘位置，不是固定 78% 处隔空出现
        const knotX = Math.max(r.left + 34, Math.min(r.left + r.width - 34, fromPt.x + facing * 74));
        const knotY = r.top;
        const grow = reduced ? enter : psSeg(p, 0.05, 0.22);
        const untie = reduced ? 1 - psSeg(p, 0.78, 1) : 1 - psSeg(p, 0.86, 1);
        const f = Math.min(grow, untie) * fadeK;
        if (f <= 0.01) return true;
        const sway = reduced ? 0 : Math.sin(t * 2.1) * 5 * (1 - psSeg(p, 0.3, 0.8) * 0.55);
        const len = 60 * fxEase(f);
        const wHalf = 8;
        c.save();
        fxSoftShadow(c, knotX + sway * 0.5, knotY + len + 6, 15, 0.7 * f);
        // 垂在内容上缘的书签丝带（V 形缺口尾，与宠物尾巴同款）
        const grad = c.createLinearGradient(knotX, knotY, knotX, knotY + len);
        grad.addColorStop(0, '#EE7A64');
        grad.addColorStop(1, FX_CORAL);
        c.globalAlpha = 0.97 * f;
        c.fillStyle = grad;
        c.beginPath();
        c.moveTo(knotX - wHalf, knotY - 3);
        c.quadraticCurveTo(knotX - wHalf + sway * 0.4, knotY + len * 0.55, knotX - wHalf + sway, knotY + len);
        c.lineTo(knotX + sway, knotY + len - 11);
        c.lineTo(knotX + wHalf + sway, knotY + len);
        c.quadraticCurveTo(knotX + wHalf + sway * 0.4, knotY + len * 0.55, knotX + wHalf, knotY - 3);
        c.closePath();
        c.fill();
        c.globalAlpha = 0.5 * f;
        c.strokeStyle = FX_CORAL_DARK;
        c.lineWidth = 1.3;
        c.stroke();
        // 丝带织纹：两道沿边缝线 + 横向细纹，垂着的是布不是红纸条
        if (len > 14) {
          c.globalAlpha = 0.35 * f;
          c.strokeStyle = '#FFF1E4';
          c.lineWidth = 1;
          c.setLineDash([3, 3]);
          for (const off of [-wHalf + 2.6, wHalf - 2.6]) {
            c.beginPath();
            c.moveTo(knotX + off, knotY + 2);
            c.quadraticCurveTo(knotX + off + sway * 0.4, knotY + len * 0.55,
              knotX + off + sway, knotY + len - 8);
            c.stroke();
          }
          c.setLineDash([]);
          c.globalAlpha = 0.12 * f;
          c.strokeStyle = FX_CORAL_DARK;
          for (let i = 1; i <= 4; i += 1) {
            const wy = knotY + (len * i) / 5;
            const wx = knotX + sway * (i / 5) * 0.8;
            c.beginPath();
            c.moveTo(wx - wHalf + 1, wy);
            c.lineTo(wx + wHalf - 1, wy);
            c.stroke();
          }
        }
        // 系在上缘的结：两个小环 + 中心压点，不是深红椭圆盖子
        c.globalAlpha = f;
        c.fillStyle = FX_CORAL;
        c.strokeStyle = FX_CORAL_DARK;
        c.lineWidth = 1.2;
        for (const dirS of [-1, 1]) {
          c.beginPath();
          c.ellipse(knotX + dirS * 7.5, knotY - 4, 7.5, 4.2, dirS * -0.5, 0, Math.PI * 2);
          c.fill();
          c.stroke();
        }
        c.fillStyle = FX_CORAL_DARK;
        c.beginPath();
        c.ellipse(knotX, knotY - 3, 4.6, 3.6, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
        // 回形针夹住结心（与结同点，不悬空飘在旁边）
        fxDrawClip(c, knotX + 3, knotY - 9, 11, 0.42, f);
        return true;
      }

      // tap-ripple：轻敲内容两下，涟漪从敲点扩散
      const px = line
        ? Math.max(r.left + line.dx + 24, Math.min(r.left + line.dx + line.w - 24, fromPt.x))
        : r.left + r.width / 2;
      const py = line ? r.top + line.dy + line.h / 2 : r.top + r.height / 2;
      for (let i = 0; i < 2; i += 1) {
        const q = reduced ? psSeg(p, 0.05 + i * 0.3, 0.55 + i * 0.3) : psSeg(p, 0.08 + i * 0.3, 0.62 + i * 0.3);
        if (q <= 0 || q >= 1) continue;
        fxDrawPaperRing(c, px, py, 9 + q * 36, (1 - q) * 0.7 * fadeK,
          psIsDarkColor(bg) ? '#D8C9AE' : '#8A6D4A', seed + i * 13, 0.82);
      }
      const tapK = reduced ? 0 : Math.max(
        Math.sin(psSeg(p, 0.04, 0.2) * Math.PI),
        Math.sin(psSeg(p, 0.34, 0.5) * Math.PI),
      );
      if (tapK > 0.02) {
        c.save();
        c.globalAlpha = 0.2 * tapK * fadeK;
        c.fillStyle = FX_INK;
        c.beginPath();
        c.ellipse(px, py + 8, 20, 5, 0, 0, Math.PI * 2);
        c.fill();
        c.restore();
      }
      return true;
    },
  };
  psActiveByEl.set(el, anim);
  fxAnims.add(anim);
  fxStartLoop();
  return {
    interaction,
    durationMs,
    castMs,
    cancel() { anim.fadeOut(); },
  };
}
