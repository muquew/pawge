/**
 * Pawge Perception Overlay — 轻量级「感知可视化」固定浮层
 * - 绿色实顶边 + 虚线框标出全部可站立平台（标签点击可直接触发宠物走跳上去）
 * - 珊瑚红虚线框标出密码、支付、验证码敏感禁区（完全 pointer-events: none，不遮挡表单输入）
 * - 滚动同步完全走 GPU transform: translate3d，零强制重排
 */

import { pawgeI18n } from '../../i18n/src/index.js';

const STYLE_ID = 'pawge-perception-overlay-styles';
let _activeOverlays = 0;

function ensureStyles() {
  if (document.getElementById(STYLE_ID)) return;
  const style = document.createElement('style');
  style.id = STYLE_ID;
  style.textContent = `
.pawge-perception-overlay {
  position: fixed;
  inset: 0;
  z-index: 15;
  pointer-events: none;
  overflow: hidden;
  display: none;
}
.pawge-perception-overlay.is-visible {
  display: block;
}
.pawge-vis-platform,
.pawge-vis-zone {
  position: fixed;
  top: 0;
  left: 0;
  box-sizing: border-box;
  will-change: transform;
}
.pawge-vis-platform {
  border: 1.5px dashed rgba(64, 196, 146, 0.78);
  border-top: 3px solid #3EC896;
  background: rgba(62, 200, 150, 0.06);
  border-radius: 6px;
  pointer-events: auto;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}
.pawge-vis-platform:hover {
  background: rgba(62, 200, 150, 0.14);
  border-color: #5FE2B3;
}
.pawge-vis-platform.is-active {
  border-color: #F4C768;
  border-top-color: #F4C768;
  background: rgba(244, 199, 104, 0.1);
}
.pawge-vis-tag {
  position: absolute;
  top: -19px;
  left: -1px;
  padding: 1px 6px;
  border-radius: 5px 5px 5px 0;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.45;
  white-space: nowrap;
  background: #132A22;
  color: #7CE8BE;
  border: 1px solid rgba(62, 200, 150, 0.5);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
  pointer-events: none;
}
.pawge-vis-platform.is-active .pawge-vis-tag {
  background: #332710;
  color: #F9D98A;
  border-color: #F4C768;
}
.pawge-vis-zone {
  border: 2px dashed rgba(226, 75, 56, 0.9);
  background: repeating-linear-gradient(
    -45deg,
    rgba(226, 75, 56, 0.09),
    rgba(226, 75, 56, 0.09) 6px,
    rgba(226, 75, 56, 0.03) 6px,
    rgba(226, 75, 56, 0.03) 12px
  );
  border-radius: 10px;
  pointer-events: none;
}
.pawge-vis-zone-tag {
  position: absolute;
  top: -18px;
  right: 0;
  padding: 1px 6px;
  border-radius: 5px 5px 0 5px;
  font-family: ui-monospace, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.45;
  white-space: nowrap;
  background: #381512;
  color: #FFB4A9;
  border: 1px solid rgba(226, 75, 56, 0.65);
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.22);
  pointer-events: none;
}
`;
  document.head.appendChild(style);
}

export class PerceptionOverlay {
  constructor({ perception, hostEl = document.body, onPlatformClick = null }) {
    this.perception = perception;
    this.hostEl = hostEl;
    this.onPlatformClick = onPlatformClick;

    this.visible = false;
    this.activePlatformId = null;
    this._platformItems = [];
    this._zoneItems = [];
    this._syncRaf = 0;

    ensureStyles();
    _activeOverlays += 1;
    this.root = document.createElement('div');
    this.root.className = 'pawge-perception-overlay';
    this.root.setAttribute('data-pawge-ignore', 'true');
    this.root.setAttribute('aria-hidden', 'true');
    this.hostEl.appendChild(this.root);

    this._unsub = this.perception.onUpdate(() => {
      if (this.visible) {
        this.rebuild();
        this.syncTransforms();
      }
    });

    this._onScroll = () => {
      if (!this.visible) return;
      this.syncTransforms();
    };
    window.addEventListener('scroll', this._onScroll, { passive: true });
  }

  setVisible(flag) {
    const next = Boolean(flag);
    if (this.visible === next) return this.visible;
    this.visible = next;
    this.root.classList.toggle('is-visible', next);
    if (next) {
      this.perception.scan();
      this.rebuild();
      this.syncTransforms();
    }
    return this.visible;
  }

  toggle() {
    return this.setVisible(!this.visible);
  }

  setActivePlatformId(id) {
    if (this.activePlatformId === id) return;
    this.activePlatformId = id;
    for (const item of this._platformItems) {
      item.node.classList.toggle('is-active', item.data.id === id);
    }
  }

  rebuild() {
    this.root.innerHTML = '';
    this._platformItems = [];
    this._zoneItems = [];

    for (const plat of this.perception.platforms) {
      const platLabel = this.perception.getKindLabel ? this.perception.getKindLabel(plat.kind) : plat.kindLabel;
      const box = document.createElement('div');
      box.className = 'pawge-vis-platform' + (plat.id === this.activePlatformId ? ' is-active' : '');
      box.style.width = `${Math.round(plat.width)}px`;
      box.style.height = `${Math.round(plat.height)}px`;
      box.title = pawgeI18n.t('core', 'overlay.platformTitle', { label: platLabel });
      box.dataset.platformId = plat.id;
      box.dataset.platformKind = plat.kind;

      const tag = document.createElement('span');
      tag.className = 'pawge-vis-tag';
      tag.textContent = `${platLabel} · ${Math.round(plat.width)}px`;
      box.appendChild(tag);

      box.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (typeof this.onPlatformClick === 'function') {
          this.onPlatformClick(plat);
        }
      });

      this.root.appendChild(box);
      this._platformItems.push({ data: plat, node: box });
    }

    for (const z of this.perception.restrictedZones) {
      const zLabel = this.perception.getZoneLabel ? this.perception.getZoneLabel(z.kind) : z.label;
      const box = document.createElement('div');
      box.className = 'pawge-vis-zone';
      box.style.width = `${Math.round(z.width)}px`;
      box.style.height = `${Math.round(z.height)}px`;
      box.dataset.zoneId = z.id;
      box.dataset.zoneKind = z.kind;

      const tag = document.createElement('span');
      tag.className = 'pawge-vis-zone-tag';
      tag.textContent = zLabel;
      box.appendChild(tag);

      this.root.appendChild(box);
      this._zoneItems.push({ data: z, node: box });
    }
  }

  syncTransforms() {
    if (!this.visible) return;
    const sx = window.scrollX || 0;
    const sy = window.scrollY || 0;

    for (const item of this._platformItems) {
      const x = item.data.docLeft - sx;
      const y = item.data.docTop - sy;
      item.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
    for (const item of this._zoneItems) {
      const x = item.data.docLeft - sx;
      const y = item.data.docTop - sy;
      item.node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  }

  destroy() {
    if (this._destroyed) return;
    this._destroyed = true;
    if (this._syncRaf) cancelAnimationFrame(this._syncRaf);
    if (this._unsub) this._unsub();
    if (this._onScroll) window.removeEventListener('scroll', this._onScroll);
    this.root.remove();
    _activeOverlays = Math.max(0, _activeOverlays - 1);
    if (_activeOverlays === 0) {
      const style = document.getElementById(STYLE_ID);
      if (style) style.remove();
    }
  }
}
