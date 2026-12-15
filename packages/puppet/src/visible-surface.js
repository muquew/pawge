/**
 * Visible-surface assessment — the single mechanism deciding whether a
 * DOM element has an edge a human can actually see.
 *
 * A platform needs a visibly solid TOP to stand on. Climbing a side
 * needs that SIDE to be visibly solid too. Text glyphs make a top
 * (stand on the tight text rect) but never a wall: a transparent
 * heading/li/nav-link has no visible side edge, so nothing may climb
 * its bounding-box sides. A wrapper/container with no surface of its
 * own (transparent article/div/figure/table/panel) is not a platform
 * at all — its visible children may be. Pseudo-element-only paint is
 * not counted (its geometry is not the element box), and neither is
 * paint clipped away by an overflow ancestor, faded out by ancestor
 * opacity, or rotated so the box edge is not the painted edge.
 *
 * Shared by core perception (bookmark) and the pixel renderer
 * (chameleon): bundled into both scopes by tools/lib/pawge-bundle.mjs.
 */

function parseCssColor(css) {
  if (!css) return null;
  const m = /rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[/,]\s*([\d.]+%?))?\s*\)/i.exec(css);
  if (!m) return null;
  let a = m[4] === undefined ? 1 : parseFloat(m[4]);
  if (m[4] && m[4].endsWith('%')) a /= 100;
  return { r: +m[1], g: +m[2], b: +m[3], a };
}

function colorDistance(c1, c2) {
  if (!c1 || !c2) return 999;
  return Math.hypot(c1.r - c2.r, c1.g - c2.g, c1.b - c2.b);
}

function compositeOver(fg, bg) {
  if (!fg) return bg;
  if (!bg || fg.a >= 1) return { r: fg.r, g: fg.g, b: fg.b, a: 1 };
  return {
    r: fg.r * fg.a + bg.r * (1 - fg.a),
    g: fg.g * fg.a + bg.g * (1 - fg.a),
    b: fg.b * fg.a + bg.b * (1 - fg.a),
    a: 1,
  };
}

/** Nearest ancestor paint behind el (for contrast checks), or null. */
function backdropColor(el) {
  let cur = el.parentElement;
  while (cur && cur.nodeType === 1) {
    const s = getComputedStyle(cur);
    if (s.backgroundImage && s.backgroundImage !== 'none') return { image: true, el: cur };
    const bg = parseCssColor(s.backgroundColor);
    if (bg && bg.a >= 0.92) return { ...bg, el: cur };
    if (bg && bg.a > 0.05) {
      const under = backdropColor(cur);
      if (under && !under.image) return compositeOver(bg, under);
      return under;
    }
    cur = cur.parentElement;
  }
  return null;
}

function borderSideVisible(style, side) {
  const w = parseFloat(style[`border${side}Width`]) || 0;
  const st = style[`border${side}Style`];
  if (w < 1 || !st || st === 'none' || st === 'hidden') return false;
  const c = parseCssColor(style[`border${side}Color`]);
  return Boolean(c && c.a >= 0.15);
}

function backgroundImageVisible(style) {
  const img = style.backgroundImage;
  if (!img || img === 'none') return false;
  if (/url\(/.test(img)) return true;
  // gradient: visible only if some stop actually paints
  const stops = [...img.matchAll(/rgba?\([^)]+\)/g)].map((m) => parseCssColor(m[0]));
  if (!stops.length) return true; // named-color gradient etc.
  return stops.some((c) => c && c.a >= 0.12);
}

function shadowVisible(style) {
  const sh = style.boxShadow;
  if (!sh || sh === 'none') return false;
  const colors = [...sh.matchAll(/rgba?\([^)]+\)/g)].map((m) => parseCssColor(m[0]));
  if (!colors.length) return true;
  return colors.some((c) => c && c.a >= 0.12);
}

function outlineVisible(style) {
  const w = parseFloat(style.outlineWidth) || 0;
  if (w < 1 || !style.outlineStyle || style.outlineStyle === 'none') return false;
  const c = parseCssColor(style.outlineColor);
  return !c || c.a >= 0.15;
}

function isMediaElement(el) {
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'IMG') return el.naturalWidth > 0 || Boolean(el.currentSrc || el.src);
  if (tag === 'CANVAS' || tag === 'VIDEO' || tag === 'PICTURE') return true;
  if (tag === 'SVG') return el.childElementCount > 0;
  return false;
}

/**
 * Ancestor chain must actually paint the element: no display:none,
 * visibility hidden/collapse, near-zero effective opacity (own +
 * ancestors + filter opacity), content-visibility hidden, fully
 * clipped clip-path, or rotation that moves the painted edge away
 * from the bounding box.
 */
function chainPaints(el, style) {
  let opacity = 1;
  let cur = el;
  let first = true;
  while (cur && cur.nodeType === 1) {
    const s = first ? style : getComputedStyle(cur);
    first = false;
    if (s.display === 'none') return false;
    if (cur === el && (s.visibility === 'hidden' || s.visibility === 'collapse')) return false;
    if (s.contentVisibility === 'hidden') return false;
    const o = parseFloat(s.opacity);
    if (!Number.isNaN(o)) opacity *= o;
    const fo = /opacity\(\s*([\d.]+%?)\s*\)/.exec(s.filter || '');
    if (fo) {
      let v = parseFloat(fo[1]);
      if (fo[1].endsWith('%')) v /= 100;
      opacity *= v;
    }
    if (opacity < 0.08) return false;
    const clip = s.clipPath || '';
    if (/inset\(\s*(?:100%|5[0-9]%)/.test(clip) || /circle\(\s*0/.test(clip)) return false;
    const t = s.transform;
    if (t && t !== 'none') {
      const m = /matrix\(([^)]+)\)/.exec(t);
      if (m) {
        const [a, b, c, d] = m[1].split(',').map(Number);
        // rotation/skew: painted edge is not the box edge
        if (Math.abs(b) > 0.04 || Math.abs(c) > 0.04) return false;
        if (Math.abs(a) < 0.05 || Math.abs(d) < 0.05) return false; // scaled away
      } else if (/rotate|skew/.test(t)) return false;
    }
    cur = cur.parentElement;
  }
  return true;
}

/**
 * Intersect rect with overflow-clipping ancestors. Returns the visible
 * part plus which edges survived unclipped.
 */
function clipRect(el, rect) {
  let { left, top, right, bottom } = rect;
  let cur = el.parentElement;
  while (cur && cur.nodeType === 1) {
    const s = getComputedStyle(cur);
    const clipX = /hidden|clip|scroll|auto/.test(s.overflowX || '');
    const clipY = /hidden|clip|scroll|auto/.test(s.overflowY || '');
    if (clipX || clipY) {
      const cr = cur.getBoundingClientRect();
      if (clipX) { left = Math.max(left, cr.left); right = Math.min(right, cr.right); }
      if (clipY) { top = Math.max(top, cr.top); bottom = Math.min(bottom, cr.bottom); }
    }
    cur = cur.parentElement;
  }
  return {
    left, top, right, bottom,
    width: right - left, height: bottom - top,
    topClipped: top > rect.top + 3,
    leftClipped: left > rect.left + 3,
    rightClipped: right < rect.right - 3,
  };
}

function tightTextRect(el, rawRect) {
  if (!(el.textContent || '').trim()) return null;
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const tr = range.getBoundingClientRect();
    if (tr.width < 24 || tr.height < 10) return null;
    const left = Math.max(rawRect.left, tr.left - 4);
    const right = Math.min(rawRect.right, tr.right + 4);
    const top = Math.max(rawRect.top, tr.top - 1);
    const bottom = Math.min(rawRect.bottom, tr.bottom + 1);
    if (right - left < 24 || bottom - top < 10) return null;
    return { left, top, right, bottom, width: right - left, height: bottom - top };
  } catch (_) {
    return null;
  }
}

function textPaints(style) {
  const fill = parseCssColor(style.webkitTextFillColor || '');
  if (fill) return fill.a >= 0.15;
  const c = parseCssColor(style.color);
  if (c && c.a >= 0.15) return true;
  // gradient-clipped text paints even with transparent color
  return /text/.test(style.webkitBackgroundClip || '') && backgroundImageVisible(style);
}

/**
 * Table head/row: the cells paint the surface. Rect is the row; sides
 * are climbable only where the end cells paint to the edge (bg or
 * side border).
 */
function tableRowSurface(el) {
  let row = null;
  if (el.tagName === 'TR') row = el;
  else if (el.tagName === 'THEAD') row = el.querySelector('tr');
  else if (el.tagName === 'TABLE') row = el.querySelector('thead tr, tr');
  if (!row) return null;
  const cells = [...row.children].filter((c) => c.tagName === 'TH' || c.tagName === 'TD');
  if (!cells.length) return null;
  const cellPaints = (cell) => {
    const s = getComputedStyle(cell);
    const bg = parseCssColor(s.backgroundColor);
    return Boolean(
      (bg && bg.a >= 0.25) || backgroundImageVisible(s) ||
      borderSideVisible(s, 'Top') || borderSideVisible(s, 'Bottom')
    );
  };
  if (!cells.some(cellPaints)) return null;
  const rr = row.getBoundingClientRect();
  const sidePaints = (cell, side) => {
    const s = getComputedStyle(cell);
    const bg = parseCssColor(s.backgroundColor);
    return Boolean((bg && bg.a >= 0.25) || backgroundImageVisible(s) || borderSideVisible(s, side));
  };
  return {
    rect: { left: rr.left, top: rr.top, right: rr.right, bottom: rr.bottom, width: rr.width, height: rr.height },
    climbLeft: sidePaints(cells[0], 'Left'),
    climbRight: sidePaints(cells[cells.length - 1], 'Right'),
    reason: 'table-cells',
  };
}

/**
 * Assess whether el has a visibly solid top (stand) and sides (climb).
 * options.textStand: glyphs may form the top (heading/list/nav/button/
 * quote/code). Containers pass false — children do not lend edges.
 * Returns { rect, climbLeft, climbRight, reason } or null.
 */
export function assessVisibleSurface(el, options = {}) {
  if (!el || el.nodeType !== 1 || !el.isConnected) return null;
  const style = getComputedStyle(el);
  if (!chainPaints(el, style)) return null;
  const raw = el.getBoundingClientRect();
  if (raw.width < 24 || raw.height < 8) return null;

  let surface = null;

  if (el.tagName === 'TABLE' || el.tagName === 'THEAD' || el.tagName === 'TR') {
    surface = tableRowSurface(el);
    if (!surface) return null;
  } else if (isMediaElement(el)) {
    surface = {
      rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
      climbLeft: true, climbRight: true, reason: 'media',
    };
  } else {
    // figure/wrapper whose top is a media child: the media is the surface
    const mediaChild = el.querySelector(':scope > img, :scope > canvas, :scope > video, :scope > picture img, :scope > svg');
    let mediaSurface = null;
    if (mediaChild && isMediaElement(mediaChild)) {
      const mr = mediaChild.getBoundingClientRect();
      if (mr.width >= raw.width * 0.7 && mr.top - raw.top <= 24 && mr.height >= 18) {
        mediaSurface = {
          rect: { left: mr.left, top: mr.top, right: mr.right, bottom: mr.bottom, width: mr.width, height: mr.height },
          climbLeft: true, climbRight: true, reason: 'media-child',
        };
      }
    }

    const bg = parseCssColor(style.backgroundColor);
    const bgImg = backgroundImageVisible(style);
    const borders = {
      top: borderSideVisible(style, 'Top'),
      left: borderSideVisible(style, 'Left'),
      right: borderSideVisible(style, 'Right'),
      bottom: borderSideVisible(style, 'Bottom'),
    };
    const anyBorder = borders.top || borders.left || borders.right || borders.bottom;
    const shadow = shadowVisible(style);
    const outline = outlineVisible(style);

    // Own painted box: bg/image that actually contrasts with what is
    // behind it, or a border/outline tracing the box. A bg identical
    // to the backdrop with no border/shadow has no visible edge.
    let boxPaints = false;
    if (bgImg) boxPaints = true;
    else if (bg && bg.a >= 0.25) {
      const behind = backdropColor(el);
      if (!behind || behind.image) boxPaints = bg.a >= 0.92 || anyBorder || shadow;
      else {
        const composited = compositeOver(bg, behind);
        boxPaints = colorDistance(composited, behind) >= 18 || anyBorder || shadow || outline;
      }
    }
    if (outline) boxPaints = true;

    // Same paint as the backdrop: this element's own edge is
    // invisible, but the backdrop box may be the visible surface
    // (e.g. a dark <pre> inside a bordered dark code card — stand
    // and climb on the card, not on the pre's phantom sides).
    if (!boxPaints && bg && bg.a >= 0.25 && !anyBorder && !outline) {
      const behind = backdropColor(el);
      if (behind && behind.el && !behind.image
        && colorDistance(compositeOver(bg, behind), behind) < 18) {
        const bs = getComputedStyle(behind.el);
        const bb = {
          left: borderSideVisible(bs, 'Left'), right: borderSideVisible(bs, 'Right'),
          top: borderSideVisible(bs, 'Top'),
        };
        if (bb.top || shadowVisible(bs)) {
          const br = behind.el.getBoundingClientRect();
          if (br.width >= raw.width && br.height >= raw.height) {
            surface = {
              rect: { left: br.left, top: br.top, right: br.right, bottom: br.bottom, width: br.width, height: br.height },
              climbLeft: bb.left, climbRight: bb.right, reason: 'backdrop-box',
            };
          }
        }
      }
    }

    if (surface) {
      // backdrop-box surface already decided
    } else if (boxPaints) {
      surface = {
        rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
        // A painted box face is a wall on both sides; a lone top
        // border is only a ledge line, sides need their own border.
        climbLeft: bgImg || (bg && bg.a >= 0.25) || outline || borders.left,
        climbRight: bgImg || (bg && bg.a >= 0.25) || outline || borders.right,
        reason: bgImg ? 'background-image' : 'painted-box',
      };
    } else if (mediaSurface) {
      surface = mediaSurface;
    } else if (borders.top) {
      // ledge line across the top; sides only where bordered
      surface = {
        rect: { left: raw.left, top: raw.top, right: raw.right, bottom: raw.bottom, width: raw.width, height: raw.height },
        climbLeft: borders.left, climbRight: borders.right, reason: 'top-border',
      };
    } else if (options.textStand && textPaints(style)) {
      const tr = tightTextRect(el, raw);
      if (!tr) return null;
      // Glyphs are a perch, never a wall.
      surface = { rect: tr, climbLeft: false, climbRight: false, reason: 'text' };
    } else {
      return null;
    }
  }

  // Overflow ancestors may clip the painted edge away.
  const clipped = clipRect(el, surface.rect);
  if (clipped.width < 24 || clipped.height < 10 || clipped.topClipped) return null;
  return {
    rect: {
      left: clipped.left, top: clipped.top, right: clipped.right, bottom: clipped.bottom,
      width: clipped.width, height: clipped.height,
    },
    climbLeft: surface.climbLeft && !clipped.leftClipped,
    climbRight: surface.climbRight && !clipped.rightClipped,
    reason: surface.reason,
  };
}
