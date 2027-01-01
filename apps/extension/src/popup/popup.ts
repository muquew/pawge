/**
 * Popup 控制台（蓝图 7.7 第 4、5 条）。打开它的人多半只为三件事：看宠物在不在这一页（叫它来、让它出来），选哪几只，
 * 在这个网站开还是关。只有这三样一直露着，其余收进“更多设置”。
 *
 * 设置写进 storage.local，正在运行的标签页经 storage.onChanged 即时生效，宠物右键菜单里的“设置”改的也是这一份；
 * 记忆与诊断经后台转给宠物所在的标签页，宠物不在任何标签页运行时直接读写扩展存储。
 */
import type { DomEffectsPolicy, PawgeDiagnostics, SkillFrequency, VisitorSettings } from '@pawge/contracts';
import { OFFICIAL_PET_CARDS, OFFICIAL_PET_NAMES, type OfficialPetName } from '@pawge/sdk/cards';
import { createStorage } from '@pawge/storage';
import { extApi, type ExtApi } from '../shared/ext-api.js';
import { popupLocale, translator, type PopupKey, type PopupLocale } from '../shared/i18n.js';
import type { PopupRequest, TabCommand, TabStatusReply } from '../shared/protocol.js';
import { normalizeHost, ownRule, ruleFor, sanitizeSettings, SESSION_OFF_KEY, sessionOffFor, SETTINGS_KEY, siteVerdict, withRule, withSessionOff, withVisitorChange, type ExtensionSettings, type SiteRule } from '../shared/settings.js';
import { ExtensionStorageBackend } from '../shared/storage-backend.js';
import { popupView, type PopupAction, type PopupView } from './view.js';

const ALL_SITES = ['<all_urls>'];
const FREQS: ReadonlyArray<SkillFrequency> = ['off', 'rare', 'normal', 'lively'];
const FX: ReadonlyArray<DomEffectsPolicy> = ['full', 'composite-only', 'overlay-only', 'off'];
/** 小窗开着时多久看一次宠物到了没有、是不是又藏起来了 */
const POLL_MS = 500;
/** 叫了以后等它多久：刚换过地方的要先歇 3 秒，走出别的标签页最多 2.5 秒，再加上这一页刚加载 */
const COMING_MS = 6500;
/** 在场的宠物会走出画面一下（网页滚走了、从边上绕一圈），这么久还没回来才改口 */
const OUT_MS = 3000;
/** 按钮一来一去，下面的开关会挪位置：挪动以后这么久不接受点按 */
const SETTLE_MS = 1000;
/** 按下以后最多等这么久再重画：点开下拉单、点右键，浏览器都不说什么时候松的手 */
const PRESS_MS = 1000;

/** 小窗和网页是同一个浏览器：这里拿不到 WebGL2，网页上也画不出三维的宠物 */
let webgl2: boolean | undefined;
const draws3d = (): boolean => (webgl2 ??= document.createElement('canvas').getContext('webgl2') !== null);
const empty = (): Record<string, unknown> => ({});

type Child = Node | string | null | false | undefined;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<Record<string, string | boolean | ((e: Event) => void)>> = {}, children: ReadonlyArray<Child> = []): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === false) continue;
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== false && c !== undefined) el.append(c);
  return el;
}

/** A setting that is on or off: the words on the left, a switch on the right (a native checkbox with role="switch") */
function switchRow(label: string, key: string, on: boolean, change: (on: boolean) => void, hintId?: string): HTMLElement {
  return h('label', { class: 'row switch' }, [
    h('span', { class: 'row-label' }, [label]),
    h('input', { type: 'checkbox', role: 'switch', 'data-key': key, checked: on, 'aria-describedby': hintId ?? false, onchange: (e) => {
      change((e.target as HTMLInputElement).checked);
    } }),
  ]);
}

/** One of a few: the words on the left, a drop-down on the right */
function selectRow<T extends string>(label: string, key: string, options: ReadonlyArray<readonly [value: T, label: string]>, current: T, change: (value: T) => void): HTMLElement {
  return h('label', { class: 'row' }, [
    h('span', { class: 'row-label' }, [label]),
    h('select', { 'data-key': key, onchange: (e) => {
      change((e.target as HTMLSelectElement).value as T);
    } }, options.map(([value, text]) => h('option', { value, selected: value === current }, [text]))),
  ]);
}

/** 关着的网站关多久：一直，或者到退出浏览器为止 */
type SitePresence = 'on' | 'session' | 'always';
type Fold = 'more' | 'rules' | 'memory' | 'diagnostics';

interface PopupState {
  tabId: number | null;
  settings: ExtensionSettings;
  tab: TabStatusReply | null;
  allSites: boolean;
  /** 打开小窗时还没开“在所有网站出现”：这一次就一直露在外面，免得一拨它就从眼前消失；开了以后，下回收进“更多设置” */
  offerAllSites: boolean;
  sessionOff: ReadonlyArray<string>;
  /** 刚叫过它，正在来 */
  coming: boolean;
  /** 叫过，但是浏览器不让进这一页 */
  refused: boolean;
  confirmClear: OfficialPetName | null;
  diagnostics: PawgeDiagnostics | 'none' | null;
  ruleDraft: string;
  readonly open: Set<Fold>;
}

class Popup {
  readonly #api: ExtApi;
  readonly #locale: PopupLocale;
  readonly #t: (key: PopupKey) => string;
  readonly #s: PopupState;
  /** 三块各画各的：宠物来了、走了只重画上面两块，不打扰正在“更多设置”里填的东西 */
  readonly #headline = h('h1', { 'data-testid': 'status', tabindex: '-1' });
  readonly #hint = h('p', { class: 'hint' });
  readonly #front = h('div', { class: 'front' });
  readonly #more = h('div');
  /** 做完一件事说一声的地方：一直是同一个元素，读屏软件才念得出后来填进去的字 */
  readonly #memoryNote = h('p', { class: 'note', 'data-testid': 'note', role: 'status' });
  readonly #ruleNote = h('p', { class: 'note', role: 'status' });
  /** 上面两块现在画着的是什么、给的是哪个按钮 */
  #drawn = '';
  #action: PopupAction | null | undefined;
  #comingTimer: ReturnType<typeof setTimeout> | null = null;
  #settling: ReturnType<typeof setTimeout> | null = null;
  #outSince: number | null = null;
  #pressedAt = -Infinity;

  constructor(api: ExtApi, root: HTMLElement) {
    this.#api = api;
    const locale = popupLocale(navigator.language);
    document.documentElement.lang = locale;
    this.#locale = locale;
    this.#t = translator(locale);
    this.#s = {
      tabId: null, settings: sanitizeSettings(null), tab: null, allSites: false, offerAllSites: false, sessionOff: [], coming: false, refused: false,
      confirmClear: null, diagnostics: null, ruleDraft: '', open: new Set(),
    };
    root.replaceChildren(
      h('header', {}, [
        h('img', { class: 'logo', src: '../icons/icon-48.png', alt: 'Pawge', width: '36', height: '36' }),
        h('div', { class: 'status', role: 'status' }, [this.#headline, this.#hint]),
      ]),
      this.#front,
      this.#more,
    );
  }

  async start(): Promise<void> {
    const s = this.#s;
    const q = new URLSearchParams(location.search).get('tab');
    const fromQuery = q !== null && /^\d+$/.test(q) ? Number(q) : null;
    s.tabId = fromQuery ?? (await this.#api.tabs.query({ active: true, currentWindow: true }))[0]?.id ?? null;
    this.#api.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && SETTINGS_KEY in changes) {
        const next = sanitizeSettings(changes[SETTINGS_KEY].newValue);
        if (JSON.stringify(next) === JSON.stringify(s.settings)) return;
        s.settings = next;
        this.#render();
      } else if (area === 'session' && SESSION_OFF_KEY in changes) {
        this.#setSessionOff(changes[SESSION_OFF_KEY].newValue);
        this.#render();
      }
    });
    const permissions = (): void => {
      void this.#readAllSites().then(() => {
        this.#render();
      });
    };
    this.#api.permissions.onAdded.addListener(permissions);
    this.#api.permissions.onRemoved.addListener(permissions);
    document.addEventListener('pointerdown', () => {
      this.#pressedAt = Date.now();
      // 还在连点：再等一会儿
      if (this.#settling !== null) this.#settle();
    });
    document.addEventListener('keydown', () => {
      this.#pressedAt = Date.now();
    });
    for (const type of ['pointerup', 'pointercancel', 'keyup', 'blur'] as const) {
      window.addEventListener(type, () => {
        this.#pressedAt = -Infinity;
      });
    }
    const [stored, session, tab] = await Promise.all([
      this.#api.storage.local.get(SETTINGS_KEY).catch(empty),
      this.#api.storage.session?.get(SESSION_OFF_KEY).catch(empty) ?? empty(),
      this.#askTab(),
      this.#readAllSites(),
    ]);
    s.settings = sanitizeSettings(stored[SETTINGS_KEY]);
    this.#setSessionOff(session[SESSION_OFF_KEY]);
    s.offerAllSites = !s.allSites;
    s.tab = tab;
    this.#render();
    setInterval(() => void this.#refresh(), POLL_MS);
  }

  // ———————————————— 读状态 ————————————————

  #setSessionOff(raw: unknown): void {
    this.#s.sessionOff = Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : [];
  }

  async #readAllSites(): Promise<void> {
    this.#s.allSites = await this.#api.permissions.contains({ origins: ALL_SITES }).catch(() => false);
  }

  #ask(req: PopupRequest): Promise<unknown> {
    return this.#api.runtime.sendMessage(req).catch(() => null);
  }

  #askTab(): Promise<TabStatusReply | null> {
    if (this.#s.tabId === null) return Promise.resolve(null);
    return this.#ask({ t: 'popup', op: 'tab-status', tabId: this.#s.tabId }) as Promise<TabStatusReply | null>;
  }

  /** 宠物来了没有、藏没藏：变了才重画 */
  async #refresh(): Promise<void> {
    const s = this.#s;
    const tab = await this.#askTab();
    // 正按着什么：这时重画，那一下就落空了，下一次再说
    if (Date.now() - this.#pressedAt < PRESS_MS) return;
    // 页面忙得答不上话：先照上一次的说
    if (tab?.connected && tab.page === null && s.tab?.page) return;
    const state = tab?.page?.state;
    if (state === 'offscreen' && s.tab?.page?.state === 'running') {
      this.#outSince ??= Date.now();
      if (Date.now() - this.#outSince < OUT_MS) return;
    }
    this.#outSince = null;
    if (JSON.stringify(tab) === JSON.stringify(s.tab)) return;
    const sameSite = tab?.page?.host === s.tab?.page?.host;
    s.tab = tab;
    if (state === 'running' || state === 'hidden' || state === 'off' || state === 'yielded') this.#arrived();
    if (sameSite) this.#renderNow();
    else this.#render();
  }

  async #command(cmd: TabCommand): Promise<{ ok: boolean; data: unknown; tabId: number | null }> {
    if (this.#s.tabId === null) return { ok: false, data: 'no-runtime', tabId: null };
    const r = (await this.#ask({ t: 'popup', op: 'command', tabId: this.#s.tabId, cmd })) as { ok: boolean; data: unknown; tabId: number | null } | null;
    return r ?? { ok: false, data: 'no-runtime', tabId: null };
  }

  get #view(): PopupView {
    const s = this.#s;
    return popupView({ tab: s.tab, petCount: s.settings.pets.length, coming: s.coming, refused: s.refused, siteKnown: this.#host !== null, draws3d: draws3d() });
  }

  get #host(): string | null {
    const host = this.#s.tab?.page?.host;
    return host ? normalizeHost(host) : null;
  }

  // ———————————————— 改设置 ————————————————

  async #save(next: ExtensionSettings): Promise<void> {
    this.#s.settings = next;
    this.#render();
    await this.#api.storage.local.set({ [SETTINGS_KEY]: next });
  }

  #change(change: VisitorSettings): Promise<void> {
    return this.#save(withVisitorChange(this.#s.settings, this.#host, change));
  }

  #saveOwnRule(host: string, change: Partial<SiteRule>): Promise<void> {
    return this.#save(withRule(this.#s.settings, { ...ownRule(this.#s.settings, host), ...change }));
  }

  /** 先关上新的那一种，再解开旧的：两种换来换去时宠物不会闪出来一下 */
  async #setSite(host: string, next: SitePresence): Promise<void> {
    const s = this.#s;
    if (next === 'always') await this.#saveOwnRule(host, { off: true });
    const session = next === 'session';
    if (session !== sessionOffFor(s.sessionOff, host)) {
      s.sessionOff = withSessionOff(s.sessionOff, host, session);
      await this.#ask({ t: 'popup', op: 'session-off', host, off: session });
    }
    if (next !== 'always' && ruleFor(s.settings, host)?.off) await this.#saveOwnRule(host, { off: false });
    // 重新打开以后，它自己就会过来，不用再叫
    if (next === 'on') this.#expect();
    this.#render();
    await this.#refresh();
  }

  async #setAllSites(on: boolean): Promise<void> {
    // 必须在用户手势内直接请求权限
    const ok = on ? await this.#api.permissions.request({ origins: ALL_SITES }).catch(() => false) : await this.#api.permissions.remove({ origins: ALL_SITES }).catch(() => false);
    if (ok) this.#s.allSites = on;
    this.#render();
  }

  // ———————————————— 那一个黑按钮 ————————————————

  #act(action: PopupAction): void {
    const host = this.#host;
    if (this.#s.coming || (action === 'allow' && host === null)) return;
    this.#expect();
    if (action === 'show') void this.#command({ c: 'show' }).then(() => this.#refresh());
    else if (action === 'allow' && host !== null) void this.#saveOwnRule(host, { allowAppPages: true });
    else if (action === 'summon') void this.#summon();
  }

  async #summon(): Promise<void> {
    const s = this.#s;
    if (s.tabId === null) return;
    const r = (await this.#ask({ t: 'popup', op: 'summon', tabId: s.tabId })) as { readonly ok: boolean; readonly injected: boolean } | null;
    if (r?.injected && !r.ok) {
      this.#arrived();
      s.refused = true;
      this.#renderNow();
    }
  }

  /** 从现在起等它过来：按钮写着“正在过来…”，看见它了就收起来，等不到再还回来 */
  #expect(): void {
    this.#arrived();
    this.#s.coming = true;
    this.#comingTimer = setTimeout(() => {
      this.#arrived();
      this.#renderNow();
    }, COMING_MS);
    this.#renderNow();
  }

  #arrived(): void {
    if (this.#comingTimer !== null) clearTimeout(this.#comingTimer);
    this.#comingTimer = null;
    this.#s.coming = false;
  }

  // ———————————————— 画 ————————————————

  #render(): void {
    this.#drawn = '';
    this.#renderNow();
    this.#keepFocus(this.#more, () => {
      this.#more.replaceChildren(this.#moreSection());
    });
  }

  /** 只画跟着宠物变的那两块 */
  #renderNow(): void {
    const s = this.#s;
    const view = this.#view;
    const set = (el: HTMLElement, text: string): void => {
      if (el.textContent !== text) el.textContent = text;
    };
    set(this.#headline, this.#t(view.headline));
    set(this.#hint, view.hint ? this.#t(view.hint) : '');
    this.#hint.hidden = view.hint === null;
    this.#headline.dataset['state'] = s.tab?.page?.state ?? 'none';
    const host = view.siteSwitch ? this.#host : null;
    // 问到的状态变了，画出来的不一定变：没变就不重画，正按着的那一下才不会落空
    const drawn = JSON.stringify([view, host, s.coming, s.settings, s.sessionOff, s.allSites]);
    if (drawn === this.#drawn) return;
    this.#drawn = drawn;
    const moved = this.#action !== undefined && this.#action !== view.action;
    this.#action = view.action;
    // 自己刚拨了本站开关，按钮才跟着变的：开关还在手底下，不用拦
    const atSwitch = this.#front.querySelector('.where')?.contains(document.activeElement) === true;
    this.#keepFocus(this.#front, () => {
      this.#front.replaceChildren(
        this.#petsSection(),
        ...(view.action !== null && s.tabId !== null ? [this.#actionButton(view.action)] : []),
        ...(host !== null || s.offerAllSites
          ? [h('section', { class: 'where' }, [...(host !== null ? this.#siteRows(host) : []), ...(s.offerAllSites ? this.#allSitesRows() : [])])]
          : []),
      );
    });
    if (moved && !atSwitch) this.#settle();
    else if (this.#settling !== null) this.#block(true);
  }

  /**
   * 黑按钮做完事就收起来，本站开关正好挪到它的位置：手快连点两下的，第二下会把这个网站关掉。
   * 所以挪动以后的一会儿，按钮和开关都不接受点按；还在连点就一直等到手停下来
   */
  #settle(): void {
    if (this.#settling !== null) clearTimeout(this.#settling);
    this.#block(true);
    this.#settling = setTimeout(() => {
      this.#settling = null;
      this.#block(false);
    }, SETTLE_MS);
  }

  #block(on: boolean): void {
    for (const el of this.#front.querySelectorAll<HTMLElement>('.primary, .where')) el.inert = on;
  }

  #keepFocus(part: HTMLElement, draw: () => void): void {
    const active = document.activeElement;
    const key = active instanceof HTMLElement && part.contains(active) ? active.dataset['key'] : undefined;
    const caret = active instanceof HTMLInputElement && active.type === 'text' ? ([active.selectionStart, active.selectionEnd] as const) : null;
    const keys = [...part.querySelectorAll<HTMLElement>('[data-key]')].map((el) => el.dataset['key'] ?? '');
    draw();
    if (!key) return;
    // 按过的那个不在了（按钮做完就收起来、规则删掉了）：接着往下的那个，下面没有就往上找。
    // 开关和勾选框不接：多按一下空格就把它拨了。一个都没有，就回到最上面那句话
    const at = keys.indexOf(key);
    for (const k of [key, ...keys.slice(at + 1), ...keys.slice(0, at).reverse()]) {
      const el = part.querySelector<HTMLElement>(`[data-key="${CSS.escape(k)}"]`);
      if (!el?.getClientRects().length || (k !== key && el.matches('[type="checkbox"], [type="radio"]'))) continue;
      el.focus();
      if (caret && k === key) (el as HTMLInputElement).setSelectionRange(...caret);
      return;
    }
    this.#headline.focus();
  }

  #actionButton(action: PopupAction): HTMLElement {
    const { coming } = this.#s;
    return h('button', { class: 'primary', 'data-key': `action-${action}`, 'data-action': action, 'aria-disabled': coming && 'true', onclick: () => {
      this.#act(action);
    } }, [this.#t(coming ? 'action.coming' : `action.${action}`)]);
  }

  #petsSection(): HTMLElement {
    const st = this.#s.settings;
    // 三只起一排放三张小的，不带介绍：小窗最多 600 高，本站开关得一直露着
    const many = OFFICIAL_PET_NAMES.length > 2;
    return h('div', { class: many ? 'pet-grid many' : 'pet-grid', role: 'group', 'aria-label': this.#t('pets.choose') }, OFFICIAL_PET_NAMES.map((name) => {
      const card = OFFICIAL_PET_CARDS[name];
      return h('label', { class: 'pet' }, [
        // popup/pets/<name>.png, copied as it is by build/build.mjs; two pixels in the file to one on the screen
        h('span', { class: 'pet-art' }, [h('img', { srcset: `./pets/${name}.png 2x`, alt: '' })]),
        h('span', { class: 'pet-name' }, [card.name[this.#locale]]),
        !many && h('span', { class: 'pet-line' }, [card.line[this.#locale]]),
        h('input', { type: 'checkbox', 'data-key': `pet-${name}`, checked: st.pets.includes(name), onchange: (e) => {
          const checked = (e.target as HTMLInputElement).checked;
          const now = this.#s.settings;
          // 头一只，宠物本来就该在这一页：等它露面
          if (checked && now.pets.length === 0 && this.#s.tab?.primary) this.#expect();
          void this.#save({ ...now, pets: OFFICIAL_PET_NAMES.filter((n) => (n === name ? checked : now.pets.includes(n))) });
        } }),
      ]);
    }));
  }

  #siteRows(host: string): HTMLElement[] {
    const t = this.#t;
    const s = this.#s;
    const presence: SitePresence = ruleFor(s.settings, host)?.off ? 'always' : sessionOffFor(s.sessionOff, host) ? 'session' : 'on';
    const offFor = (value: 'always' | 'session', label: PopupKey): HTMLElement => h('label', { class: 'choice' }, [
      h('input', { type: 'radio', name: 'off-for', value, 'data-key': `site-off-${value}`, checked: presence === value, onchange: () => void this.#setSite(host, value) }),
      h('span', {}, [t(label)]),
    ]);
    return [
      switchRow(t('site.allow'), 'site', presence === 'on', (on) => void this.#setSite(host, on ? 'on' : 'always')),
      // 关了才问关多久
      ...(presence === 'on' ? [] : [h('div', { class: 'choices', role: 'radiogroup', 'aria-label': t('site.offFor') }, [offFor('always', 'site.offAlways'), offFor('session', 'site.offSession')])]),
    ];
  }

  #allSitesRows(): HTMLElement[] {
    const s = this.#s;
    const row = switchRow(this.#t('label.allSites'), 'all-sites', s.allSites, (on) => void this.#setAllSites(on), s.offerAllSites && !s.allSites ? 'all-sites-hint' : undefined);
    return s.offerAllSites && !s.allSites ? [row, h('p', { class: 'hint', id: 'all-sites-hint' }, [this.#t('label.allSites.hint')])] : [row];
  }

  /** 一折：展开过的，重画以后还开着 */
  #fold(id: Fold, title: PopupKey, body: () => ReadonlyArray<Child>, onOpen?: () => void): HTMLElement {
    const { open } = this.#s;
    return h('details', { class: id === 'more' ? 'more' : 'fold', open: open.has(id), ontoggle: (e) => {
      const isOpen = (e.target as HTMLDetailsElement).open;
      if (isOpen === open.has(id)) return;
      if (isOpen) {
        open.add(id);
        onOpen?.();
      } else open.delete(id);
    } }, [h('summary', { 'data-key': id }, [this.#t(title)]), h('div', { class: 'fold-body' }, body())]);
  }

  #moreSection(): HTMLElement {
    const t = this.#t;
    const s = this.#s;
    const st = s.settings;
    const host = this.#host;
    // 本站另有规则的，照在本站真正生效的写，效果深度也只列得出本站允许的，和宠物菜单一样
    const here = siteVerdict(st, { host: host ?? '', topFrame: true, metaOff: false, sessionOff: [] });
    const styled = OFFICIAL_PET_NAMES.filter((name) => OFFICIAL_PET_CARDS[name].variants.length > 1);
    return this.#fold('more', 'section.more', () => [
      ...(s.offerAllSites ? [] : this.#allSitesRows()),
      switchRow(t('label.muted'), 'muted', here.muted, (on) => void this.#change({ muted: on })),
      selectRow(t('label.activity'), 'freq', FREQS.map((f) => [f, t(`freq.${f}`)]), st.skillFrequency, (f) => void this.#change({ skillFrequency: f })),
      selectRow(t('label.effects'), 'fx', FX.slice(FX.indexOf(here.effectsCap)).map((f) => [f, t(`fx.${f}`)]), here.domEffects, (f) => void this.#change({ domEffects: f })),
      ...styled.map((name) => {
        const card = OFFICIAL_PET_CARDS[name];
        return selectRow(`${card.name[this.#locale]} · ${t('label.variant')}`, `variant-${name}`, card.variants.map((v) => [v.id, v.name[this.#locale]]), st.variants[name] ?? card.defaultVariant, (id) => {
          void this.#save({ ...this.#s.settings, variants: { ...this.#s.settings.variants, [name]: id } });
        });
      }),
      h('div', { class: 'folds' }, [
        this.#fold('rules', 'section.rules', () => this.#rules(host)),
        this.#fold('memory', 'section.memory', () => this.#memory()),
        this.#fold('diagnostics', 'section.diagnostics', () => this.#diagnostics(), () => void this.#loadDiagnostics()),
      ]),
    ]);
  }

  #rules(host: string | null): Child[] {
    const t = this.#t;
    const st = this.#s.settings;
    const here = host === null ? null : ruleFor(st, host);
    // 本站自己的那条就是上面这几个开关，单子里不再列一遍
    const listed = st.siteRules.filter((r) => r.host !== host);
    const remove = (site: string): HTMLElement => h('button', { 'data-key': `rule-remove-${site}`, 'aria-label': `${t('rules.remove')} ${site}`, onclick: () => {
      void this.#save({ ...this.#s.settings, siteRules: this.#s.settings.siteRules.filter((x) => x.host !== site) });
    } }, [t('rules.remove')]);
    const describe = (r: SiteRule): string => [r.off && t('rules.off'), r.reduced && t('rules.reduced'), r.muted && t('rules.muted'), r.allowAppPages && t('rules.allowApp')].filter(Boolean).join(' · ') || t('rules.normal');
    const input = h('input', { type: 'text', 'data-key': 'rule-input', placeholder: t('rules.placeholder'), 'aria-label': t('rules.addLabel'), value: this.#s.ruleDraft, spellcheck: 'false', autocapitalize: 'off', oninput: () => {
      this.#s.ruleDraft = input.value;
    }, onkeydown: (e) => {
      if ((e as KeyboardEvent).key === 'Enter') add();
    } });
    const add = (): void => {
      const site = normalizeHost(input.value);
      this.#s.ruleDraft = site === null ? input.value : '';
      this.#say(this.#ruleNote, site === null ? 'rules.invalid' : null);
      if (site !== null) void this.#saveOwnRule(site, { off: true });
    };
    return [
      ...(host === null
        ? []
        : [
          h('div', { class: 'row' }, [h('p', { class: 'group' }, [host]), listed.length < st.siteRules.length && remove(host)]),
          switchRow(t('rules.reduced'), 'site-reduced', here?.reduced === true, (on) => void this.#saveOwnRule(host, { reduced: on })),
          switchRow(t('rules.allowApp'), 'site-allowAppPages', here?.allowAppPages === true, (on) => void this.#saveOwnRule(host, { allowAppPages: on })),
        ]),
      listed.length > 0 && h('ul', { class: 'rules' }, listed.map((r) => h('li', {}, [
        h('span', {}, [h('b', {}, [r.host]), describe(r)]),
        remove(r.host),
      ]))),
      h('p', { class: 'group' }, [t('rules.addLabel')]),
      h('div', { class: 'row' }, [input, h('button', { 'data-key': 'rule-add', onclick: add }, [t('rules.add')])]),
      this.#ruleNote,
    ];
  }

  #memory(): Child[] {
    const t = this.#t;
    return [
      ...OFFICIAL_PET_NAMES.map((name) => {
        const pet = OFFICIAL_PET_CARDS[name].name[this.#locale];
        const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, 'data-key': `import-file-${name}`, onchange: (e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          if (f) void this.#import(name, f);
        } });
        const button = (key: string, label: string, onclick: () => void): HTMLElement => h('button', { 'data-key': `${key}-${name}`, 'aria-label': `${label} · ${pet}`, onclick }, [label]);
        return h('div', { class: 'row' }, [
          h('span', { class: 'row-label' }, [pet]),
          button('export', t('memory.export'), () => void this.#export(name)),
          button('import', t('memory.import'), () => {
            file.click();
          }),
          file,
          button('clear', t(this.#s.confirmClear === name ? 'memory.confirmClear' : 'memory.clear'), () => void this.#clear(name)),
        ]);
      }),
      this.#memoryNote,
    ];
  }

  /** 收在折里：展开“更多设置”时，小窗正好不超过 Chromium 允许的 600 高，多一行就要滚了 */
  #diagnostics(): Child[] {
    // CC BY 4.0：用了别人的模型，扩展里也得看得到是谁做的
    const credit = h('p', { class: 'hint' }, [this.#t('credit.sheepdog')]);
    const d = this.#s.diagnostics;
    if (d === null) return [credit];
    if (d === 'none') return [h('p', { class: 'hint' }, [this.#t('diag.none')]), credit];
    return [h('pre', { 'data-testid': 'diagnostics', tabindex: '0', 'aria-label': this.#t('diag.label') }, [
      `fps ${d.fpsTier} ${String(Math.round(d.measuredFps))} · platforms ${String(d.platformCount)} · leases ${String(d.activeDomLeases)} · primary ${String(d.presencePrimary)}\n`,
      ...d.recentEvents.slice(-30).map((e) => `${e.level} ${e.code} ${e.detail}\n`),
    ]), credit];
  }

  // ———————————————— 记忆与诊断 ————————————————

  #localStore(name: OfficialPetName): ReturnType<ReturnType<typeof createStorage>['scoped']> {
    return createStorage(new ExtensionStorageBackend(this.#api.storage.local)).scoped(name, OFFICIAL_PET_CARDS[name].schemaVersion, null);
  }

  /** 说一声做成了没有：先画好，再把字填进去 */
  #say(note: HTMLElement, key: PopupKey | null): void {
    note.textContent = '';
    this.#render();
    if (key !== null) setTimeout(() => {
      note.textContent = this.#t(key);
    }, 50);
  }

  async #export(name: OfficialPetName): Promise<void> {
    const r = await this.#command({ c: 'export', petId: name });
    const json = r.ok && typeof r.data === 'string' ? r.data : await this.#localStore(name).exportBundle();
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const a = h('a', { href: url, download: `pawge-${name}-memory.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 10_000);
  }

  async #import(name: OfficialPetName, file: File): Promise<void> {
    const json = await file.text();
    const r = await this.#command({ c: 'import', petId: name, json });
    const ok = r.tabId !== null ? r.ok : await this.#localStore(name).importBundle(json).catch(() => false);
    // 那一页半路断开了（data 里有话），怪不到文件头上
    this.#say(this.#memoryNote, ok ? 'memory.imported' : r.tabId !== null && r.data !== null ? 'memory.failed' : 'memory.importFailed');
  }

  async #clear(name: OfficialPetName): Promise<void> {
    if (this.#s.confirmClear !== name) {
      this.#s.confirmClear = name;
      this.#render();
      return;
    }
    this.#s.confirmClear = null;
    const r = await this.#command({ c: 'clear', petId: name });
    const ok = r.tabId !== null ? r.ok : await this.#localStore(name).clear().then(() => true, () => false);
    this.#say(this.#memoryNote, ok ? 'memory.cleared' : 'memory.failed');
  }

  async #loadDiagnostics(): Promise<void> {
    const r = await this.#command({ c: 'diagnostics' });
    this.#s.diagnostics = r.ok ? (r.data as PawgeDiagnostics) : 'none';
    this.#render();
  }
}

function start(): void {
  const api = extApi();
  const root = document.getElementById('app');
  if (api && root) void new Popup(api, root).start();
}

start();
