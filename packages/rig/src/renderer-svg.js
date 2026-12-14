/**
 * SVG renderer for a Skeleton. Builds one <g> per slot holding every
 * attachment of that slot (only the active one is displayed), then per frame
 * writes bone world matrices, slot alpha, draw order and skinned path data.
 *
 * Pack art is plain SVG element data ({ tag, attrs, children? }); `$name`
 * attribute values resolve from the palette and `url(#id)` references are
 * scoped per instance so several pets can share a page.
 */
import { bindSkinPath, deformSkinPath } from './skin.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
export const ART_TAGS = new Set([
  'g', 'path', 'rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon', 'image',
  'linearGradient', 'radialGradient', 'stop', 'clipPath',
]);
let uidSeq = 0;

const fmt = (v) => (Math.round(v * 1000) / 1000).toString();

export class SvgRigRenderer {
  mount(container, pack, sk) {
    this.destroy();
    this.uid = `pr${(uidSeq++).toString(36)}`;
    this.pack = pack;
    this.sk = sk;
    const c = pack.canvas;
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', `${-c.originX} ${-c.originY} ${c.width} ${c.height}`);
    svg.setAttribute('width', '100%');
    svg.setAttribute('height', '100%');
    svg.setAttribute('overflow', 'visible');
    svg.style.overflow = 'visible';
    svg.style.display = 'block';
    if (pack.defs?.length) {
      const defs = document.createElementNS(SVG_NS, 'defs');
      for (const d of pack.defs) this._build(d, defs);
      svg.appendChild(defs);
    }
    this.flipNode = document.createElementNS(SVG_NS, 'g');
    svg.appendChild(this.flipNode);

    this.slotNodes = [];
    for (const slot of sk.slots) {
      const g = document.createElementNS(SVG_NS, 'g');
      const atts = new Map();
      const defsForSlot = pack.attachments?.[slot.name] || {};
      for (const [name, att] of Object.entries(defsForSlot)) {
        const ag = document.createElementNS(SVG_NS, 'g');
        ag.setAttribute('display', 'none');
        const entry = { node: ag, skinned: [] };
        if (att.skin) {
          for (const part of att.parts || []) {
            const node = this._build({ tag: 'path', attrs: { ...part.attrs, d: '' } }, ag);
            entry.skinned.push({ node, bound: bindSkinPath(part.attrs.d, att.skin, sk, part.weights || null) });
          }
        } else {
          for (const part of att.parts || []) this._build(part, ag);
        }
        g.appendChild(ag);
        atts.set(name, entry);
      }
      this.slotNodes.push({ g, atts, skin: Object.values(defsForSlot).some((a) => a.skin), shown: undefined, alpha: -1 });
    }
    this._order = null;
    container.appendChild(svg);
    this.svg = svg;
  }

  _ref(v) {
    if (typeof v !== 'string') return v;
    if (v[0] === '$') {
      const p = this.pack.palette?.[v.slice(1)];
      return p != null ? p : v;
    }
    return v.replace(/url\(#([^)]+)\)/g, (_, id) => `url(#${this.uid}-${id})`);
  }

  _build(def, parent) {
    if (!def || !ART_TAGS.has(def.tag)) return null;
    const node = document.createElementNS(SVG_NS, def.tag);
    for (const [k, v] of Object.entries(def.attrs || {})) {
      if (k === 'id') node.setAttribute('id', `${this.uid}-${v}`);
      else if (k === 'href') node.setAttribute('href', v);
      else node.setAttribute(k, String(this._ref(v)));
    }
    for (const ch of def.children || []) this._build(ch, node);
    parent.appendChild(node);
    return node;
  }

  /** @param flip -1 mirrors the whole pet around its ground origin */
  render(flip = 1) {
    if (!this.svg) return;
    const sk = this.sk;
    this.flipNode.setAttribute('transform', flip < 0 ? 'scale(-1 1)' : '');
    if (this._order !== sk.order) {
      for (const i of sk.order) this.flipNode.appendChild(this.slotNodes[i].g);
      this._order = sk.order;
    }
    for (let i = 0; i < sk.slots.length; i++) {
      const slot = sk.slots[i];
      const sn = this.slotNodes[i];
      if (sn.shown !== slot.attachment) {
        if (sn.shown != null) sn.atts.get(sn.shown)?.node.setAttribute('display', 'none');
        sn.atts.get(slot.attachment)?.node.setAttribute('display', '');
        sn.shown = slot.attachment;
      }
      if (sn.alpha !== slot.alpha) {
        sn.g.setAttribute('opacity', fmt(slot.alpha));
        sn.alpha = slot.alpha;
      }
      const active = sn.atts.get(slot.attachment);
      if (!active) continue;
      if (active.skinned.length) {
        sn.g.removeAttribute('transform');
        for (const s of active.skinned) s.node.setAttribute('d', deformSkinPath(s.bound, sk));
      } else {
        const m = sk.bones[slot.bone].world;
        sn.g.setAttribute('transform', `matrix(${m.map(fmt).join(' ')})`);
      }
    }
  }

  destroy() {
    if (this.svg) this.svg.remove();
    this.svg = null;
  }
}
