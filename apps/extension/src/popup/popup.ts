/**
 * Popup 控制台（蓝图 7.7 第 4、5 条）：宠物选择与美术方案、静音、活跃度、效果深度、在本站三选一（出现 / 这次关掉 / 一直关掉）、
 * 站点规则、记忆导出 / 导入 / 清零、诊断面板（与 getDiagnostics() 同源）。
 * 设置写进 storage.local，正在运行的标签页经 storage.onChanged 即时生效；记忆与诊断经后台转给宠物所在的标签页，
 * 宠物不在任何标签页运行时直接读写扩展存储。
 */
import type { DomEffectsPolicy, PawgeDiagnostics, SkillFrequency } from '@pawge/contracts';
import { OFFICIAL_PET_CARDS, OFFICIAL_PET_NAMES, type OfficialPetName } from '@pawge/sdk/cards';
import { createStorage } from '@pawge/storage';
import { extApi, type ExtApi } from '../shared/ext-api.js';
import { popupLocale, translator, type PopupKey, type PopupLocale } from '../shared/i18n.js';
import type { PageStatus, PopupRequest, TabCommand, TabStatusReply } from '../shared/protocol.js';
import { normalizeHost, ruleFor, sanitizeSettings, SESSION_OFF_KEY, SETTINGS_KEY, withRule, type ExtensionSettings, type SiteRule } from '../shared/settings.js';
import { ExtensionStorageBackend } from '../shared/storage-backend.js';

const ALL_SITES = ['<all_urls>'];
const FREQS: ReadonlyArray<SkillFrequency> = ['off', 'rare', 'normal', 'lively'];
const FX: ReadonlyArray<DomEffectsPolicy> = ['full', 'composite-only', 'overlay-only', 'off'];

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
/** Whether the pet shows up on this site: yes, not until the browser closes, or never (a site rule) */
type SitePresence = 'on' | 'session' | 'off';
const SITE_PRESENCE: ReadonlyArray<SitePresence> = ['on', 'session', 'off'];

function switchRow(label: string, key: string, on: boolean, change: (on: boolean) => void): HTMLElement {
  return h('label', { class: 'row switch' }, [
    h('span', { class: 'row-label' }, [label]),
    h('input', { type: 'checkbox', role: 'switch', 'data-key': key, checked: on, onchange: (e) => {
      change((e.target as HTMLInputElement).checked);
    } }),
  ]);
}

interface PopupState {
  tabId: number | null;
  settings: ExtensionSettings;
  tab: TabStatusReply | null;
  allSites: boolean;
  sessionOff: ReadonlyArray<string>;
  note: string;
  confirmClear: OfficialPetName | null;
  diagnostics: PawgeDiagnostics | null | 'none';
  ruleDraft: string;
  /** Site rules, memory and diagnostics are folded away under “More” */
  moreOpen: boolean;
}

class Popup {
  readonly #api: ExtApi;
  readonly #locale: PopupLocale;
  readonly #t: (key: PopupKey) => string;
  readonly #root: HTMLElement;
  readonly #s: PopupState;

  constructor(api: ExtApi, root: HTMLElement) {
    this.#api = api;
    const locale = popupLocale(navigator.language);
    document.documentElement.lang = locale;
    this.#locale = locale;
    this.#t = translator(locale);
    this.#root = root;
    this.#s = { tabId: null, settings: sanitizeSettings(null), tab: null, allSites: false, sessionOff: [], note: '', confirmClear: null, diagnostics: null, ruleDraft: '', moreOpen: false };
  }

  async start(): Promise<void> {
    const q = new URLSearchParams(location.search).get('tab');
    const fromQuery = q !== null && /^\d+$/.test(q) ? Number(q) : null;
    this.#s.tabId = fromQuery ?? (await this.#api.tabs.query({ active: true, currentWindow: true }))[0]?.id ?? null;
    this.#api.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && SETTINGS_KEY in changes) {
        this.#s.settings = sanitizeSettings(changes[SETTINGS_KEY].newValue);
        this.#render();
      }
    });
    await this.#refresh();
  }

  async #refresh(): Promise<void> {
    const [stored, allSites, session, tab] = await Promise.all([
      this.#api.storage.local.get(SETTINGS_KEY).catch(empty),
      this.#api.permissions.contains({ origins: ALL_SITES }).catch(() => false),
      this.#api.storage.session?.get(SESSION_OFF_KEY).catch(empty) ?? Promise.resolve(empty()),
      this.#s.tabId === null ? Promise.resolve(null) : (this.#ask({ t: 'popup', op: 'tab-status', tabId: this.#s.tabId }) as Promise<TabStatusReply | null>),
    ]);
    this.#s.settings = sanitizeSettings(stored[SETTINGS_KEY]);
    this.#s.allSites = allSites;
    const so = session[SESSION_OFF_KEY];
    this.#s.sessionOff = Array.isArray(so) ? so.filter((x): x is string => typeof x === 'string') : [];
    this.#s.tab = tab;
    this.#render();
  }

  #ask(req: PopupRequest): Promise<unknown> {
    return this.#api.runtime.sendMessage(req).catch(() => null);
  }

  async #command(cmd: TabCommand): Promise<{ ok: boolean; data: unknown; tabId: number | null }> {
    if (this.#s.tabId === null) return { ok: false, data: 'no-runtime', tabId: null };
    const r = (await this.#ask({ t: 'popup', op: 'command', tabId: this.#s.tabId, cmd })) as { ok: boolean; data: unknown; tabId: number | null } | null;
    return r ?? { ok: false, data: 'no-runtime', tabId: null };
  }

  async #save(next: ExtensionSettings): Promise<void> {
    this.#s.settings = next;
    await this.#api.storage.local.set({ [SETTINGS_KEY]: next });
    this.#render();
  }

  get #page(): PageStatus | null {
    return this.#s.tab?.page ?? null;
  }

  #statusText(): string {
    const page = this.#page;
    const tab = this.#s.tab;
    if (!page) return this.#t(tab?.elsewhere ? 'state.elsewhere' : 'state.unavailable');
    if (page.state === 'off') return this.#t(`state.off.${page.reason}` as PopupKey);
    if (page.state === 'yielded') return this.#t('state.yielded');
    if (page.state === 'running') return this.#t('state.running');
    if (tab?.elsewhere) return this.#t('state.elsewhere');
    return this.#t('state.idle');
  }

  #render(): void {
    const focusKey = document.activeElement instanceof HTMLElement ? document.activeElement.dataset['key'] : undefined;
    const t = this.#t;
    const s = this.#s;
    const page = this.#page;
    this.#root.replaceChildren(
      h('header', {}, [
        h('img', { class: 'logo', src: '../icons/icon-48.png', alt: '', width: '32', height: '32' }),
        h('div', { class: 'brand' }, [
          h('h1', {}, [t('title')]),
          h('p', { class: 'status', 'data-testid': 'status', 'data-state': page?.state ?? 'none' }, [this.#statusText()]),
        ]),
      ]),
      this.#petsSection(),
      // Only offered when it can do something: when the pet is already here, or the site turned it off, the status says so
      ...(s.tabId !== null && page?.state !== 'running' && page?.state !== 'off' && page?.state !== 'yielded'
        ? [h('div', { class: 'actions' }, [h('button', { class: 'primary', 'data-key': 'summon', onclick: () => void this.#summon() }, [t('action.summon')])])]
        : []),
      this.#siteSection(),
      this.#behaviorSection(),
      h('details', { class: 'more', open: s.moreOpen, ontoggle: (e) => {
        s.moreOpen = (e.target as HTMLDetailsElement).open;
      } }, [
        h('summary', { 'data-key': 'more' }, [t('section.more')]),
        this.#rulesSection(),
        this.#memorySection(),
        this.#diagnosticsSection(),
      ]),
    );
    if (focusKey) this.#root.querySelector<HTMLElement>(`[data-key="${CSS.escape(focusKey)}"]`)?.focus();
  }

  #petsSection(): HTMLElement {
    const t = this.#t;
    const st = this.#s.settings;
    const styled = OFFICIAL_PET_NAMES.filter((name) => OFFICIAL_PET_CARDS[name].variants.length > 1);
    return h('section', { class: 'pets' }, [
      h('h2', {}, [t('section.pets')]),
      h('div', { class: 'pet-grid' }, OFFICIAL_PET_NAMES.map((name) => {
        const card = OFFICIAL_PET_CARDS[name];
        return h('label', { class: 'pet' }, [
          // popup/pets/<name>.png, copied as it is by build/build.mjs; two pixels in the file to one on the screen
          h('span', { class: 'pet-art' }, [h('img', { srcset: `./pets/${name}.png 2x`, alt: '' })]),
          h('span', { class: 'pet-name' }, [card.name[this.#locale]]),
          h('span', { class: 'pet-line' }, [card.line[this.#locale]]),
          h('input', { type: 'checkbox', 'data-key': `pet-${name}`, checked: st.pets.includes(name), onchange: (e) => {
            const checked = (e.target as HTMLInputElement).checked;
            const pets = checked ? OFFICIAL_PET_NAMES.filter((n) => n === name || st.pets.includes(n)) : st.pets.filter((n) => n !== name);
            void this.#save({ ...st, pets });
          } }),
        ]);
      })),
      ...styled.map((name) => {
        const current = st.variants[name] ?? OFFICIAL_PET_CARDS[name].defaultVariant;
        return h('div', { class: 'row' }, [
          h('label', { for: `variant-${name}` }, [`${OFFICIAL_PET_CARDS[name].name[this.#locale]} · ${t('label.variant')}`]),
          h('select', { id: `variant-${name}`, 'data-key': `variant-${name}`, onchange: (e) => {
            const v = (e.target as HTMLSelectElement).value;
            void this.#save({ ...st, variants: { ...st.variants, [name]: v } });
          } }, OFFICIAL_PET_CARDS[name].variants.map((v) => h('option', { value: v.id, selected: v.id === current }, [v.name[this.#locale]]))),
        ]);
      }),
    ]);
  }

  #behaviorSection(): HTMLElement {
    const t = this.#t;
    const s = this.#s;
    const st = s.settings;
    return h('section', {}, [
      h('h2', {}, [t('section.behavior')]),
      switchRow(t('label.allSites'), 'all-sites', s.allSites, (on) => void this.#setAllSites(on)),
      switchRow(t('label.muted'), 'muted', st.muted, (on) => void this.#save({ ...st, muted: on })),
      h('div', { class: 'row stack' }, [
        h('span', { class: 'row-label', id: 'freq-label' }, [t('label.activity')]),
        h('div', { class: 'seg', role: 'radiogroup', 'aria-labelledby': 'freq-label' }, FREQS.map((f) => h('label', {}, [
          h('input', { type: 'radio', name: 'freq', value: f, 'data-key': `freq-${f}`, checked: f === st.skillFrequency, onchange: () => void this.#save({ ...st, skillFrequency: f }) }),
          h('span', {}, [t(`freq.${f}`)]),
        ]))),
      ]),
      h('div', { class: 'row' }, [
        h('label', { class: 'row-label', for: 'fx' }, [t('label.effects')]),
        h('select', { id: 'fx', 'data-key': 'fx', onchange: (e) => void this.#save({ ...st, domEffects: (e.target as HTMLSelectElement).value as DomEffectsPolicy }) }, FX.map((f) => h('option', { value: f, selected: f === st.domEffects }, [t(`fx.${f}`)]))),
      ]),
    ]);
  }

  #siteSection(): HTMLElement {
    const t = this.#t;
    const host = this.#page?.host ? normalizeHost(this.#page.host) : null;
    if (host === null) return h('section', {}, [h('h2', {}, [t('section.site')]), h('p', { class: 'hint' }, [t('site.unknown')])]);
    const st = this.#s.settings;
    const rule: SiteRule = ruleFor(st, host) ?? { host, off: false, reduced: false, muted: false, allowAppPages: false };
    const own: SiteRule = rule.host === host ? rule : { ...rule, host };
    const toggle = (key: 'reduced' | 'allowAppPages', label: PopupKey): HTMLElement =>
      switchRow(t(label), `site-${key}`, rule[key], (on) => void this.#save(withRule(st, { ...own, [key]: on })));
    const sessionOff = this.#s.sessionOff.includes(host);
    // Off for now and always off are one choice with three answers, not two switches that look alike
    const presence: SitePresence = rule.off ? 'off' : sessionOff ? 'session' : 'on';
    const choose = async (next: SitePresence): Promise<void> => {
      if ((next === 'off') !== rule.off) await this.#save(withRule(st, { ...own, off: next === 'off' }));
      if ((next === 'session') !== sessionOff) await this.#sessionOff(host, next === 'session');
    };
    const labels: Readonly<Record<SitePresence, PopupKey>> = { on: 'site.on', session: 'site.sessionOff', off: 'site.off' };
    // One mute switch only (under Behavior): a site rule that mutes is still honoured and listed under More
    return h('section', {}, [
      h('h2', {}, [t('section.site'), h('span', { class: 'host' }, [host])]),
      // The section heading already names the site, so the choice carries its name for screen readers only
      h('div', { class: 'row stack' }, [
        h('div', { class: 'seg three', role: 'radiogroup', 'aria-label': t('site.presence'), 'aria-describedby': 'presence-hint' }, SITE_PRESENCE.map((p) => h('label', {}, [
          h('input', { type: 'radio', name: 'presence', value: p, 'data-key': `site-${p}`, checked: p === presence, onchange: () => void choose(p) }),
          h('span', {}, [t(labels[p])]),
        ]))),
        h('p', { class: 'hint', id: 'presence-hint' }, [t('site.sessionHint')]),
      ]),
      toggle('reduced', 'site.reduced'),
      toggle('allowAppPages', 'site.allowApp'),
    ]);
  }

  #rulesSection(): HTMLElement {
    const t = this.#t;
    const st = this.#s.settings;
    const describe = (r: SiteRule): string => [r.off && t('site.off'), r.reduced && t('site.reduced'), r.muted && t('site.muted'), r.allowAppPages && t('site.allowApp')].filter(Boolean).join(' · ');
    const input = h('input', { type: 'text', 'data-key': 'rule-input', placeholder: t('rules.placeholder'), 'aria-label': t('rules.placeholder'), value: this.#s.ruleDraft });
    const add = (): void => {
      const host = normalizeHost(input.value);
      if (host === null) {
        this.#s.ruleDraft = input.value;
        this.#note(t('rules.invalid'));
        return;
      }
      this.#s.ruleDraft = '';
      void this.#save(withRule(st, { ...(ruleFor(st, host)?.host === host ? ruleFor(st, host) : null) ?? { host, reduced: false, muted: false, allowAppPages: false }, host, off: true }));
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') add();
    });
    return h('section', {}, [
      h('h2', {}, [t('section.rules')]),
      st.siteRules.length === 0
        ? h('p', { class: 'hint' }, [t('rules.empty')])
        : h('ul', { class: 'rules' }, st.siteRules.map((r) => h('li', {}, [
          h('span', {}, [`${r.host} — ${describe(r)}`]),
          h('button', { 'data-key': `rule-remove-${r.host}`, 'aria-label': `${t('rules.remove')} ${r.host}`, onclick: () => void this.#save({ ...st, siteRules: st.siteRules.filter((x) => x.host !== r.host) }) }, [t('rules.remove')]),
        ]))),
      h('div', { class: 'row' }, [input, h('button', { 'data-key': 'rule-add', onclick: add }, [t('rules.add')])]),
    ]);
  }

  #memorySection(): HTMLElement {
    const t = this.#t;
    return h('section', {}, [
      h('h2', {}, [t('section.memory')]),
      ...OFFICIAL_PET_NAMES.map((name) => {
        const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, 'data-key': `import-file-${name}`, onchange: (e) => {
          const f = (e.target as HTMLInputElement).files?.[0];
          if (f) void this.#import(name, f);
        } });
        return h('div', { class: 'row' }, [
          h('label', {}, [OFFICIAL_PET_CARDS[name].name[this.#locale]]),
          h('button', { 'data-key': `export-${name}`, onclick: () => void this.#export(name) }, [t('memory.export')]),
          h('button', { 'data-key': `import-${name}`, onclick: () => { file.click(); } }, [t('memory.import')]),
          file,
          h('button', { 'data-key': `clear-${name}`, onclick: () => void this.#clear(name) }, [this.#s.confirmClear === name ? t('memory.confirmClear') : t('memory.clear')]),
        ]);
      }),
      h('p', { class: 'note', 'data-testid': 'note', role: 'status' }, [this.#s.note]),
    ]);
  }

  #diagnosticsSection(): HTMLElement {
    const t = this.#t;
    const d = this.#s.diagnostics;
    return h('section', {}, [
      h('h2', {}, [t('section.diagnostics')]),
      h('button', { 'data-key': 'diag', onclick: () => void this.#loadDiagnostics() }, [t('diag.show')]),
      d === 'none' ? h('p', { class: 'hint' }, [t('diag.none')]) : null,
      d && d !== 'none'
        ? h('pre', { 'data-testid': 'diagnostics' }, [
          `fps ${d.fpsTier} ${String(Math.round(d.measuredFps))} · platforms ${String(d.platformCount)} · leases ${String(d.activeDomLeases)} · primary ${String(d.presencePrimary)}\n`,
          ...d.recentEvents.slice(-30).map((e) => `${e.level} ${e.code} ${e.detail}\n`),
        ])
        : null,
    ]);
  }

  #note(text: string): void {
    this.#s.note = text;
    this.#render();
  }

  async #summon(): Promise<void> {
    if (this.#s.tabId === null) return;
    await this.#ask({ t: 'popup', op: 'summon', tabId: this.#s.tabId });
    setTimeout(() => void this.#refresh(), 600);
  }

  async #setAllSites(on: boolean): Promise<void> {
    // 必须在用户手势内直接请求权限
    const ok = on ? await this.#api.permissions.request({ origins: ALL_SITES }).catch(() => false) : await this.#api.permissions.remove({ origins: ALL_SITES }).catch(() => false);
    if (ok) this.#s.allSites = on;
    this.#render();
  }

  async #sessionOff(host: string, off: boolean): Promise<void> {
    await this.#ask({ t: 'popup', op: 'session-off', host, off });
    await this.#refresh();
  }

  #localStore(name: OfficialPetName): ReturnType<ReturnType<typeof createStorage>['scoped']> {
    return createStorage(new ExtensionStorageBackend(this.#api.storage.local)).scoped(name, OFFICIAL_PET_CARDS[name].schemaVersion, null);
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
    this.#note(this.#t(ok ? 'memory.imported' : 'memory.importFailed'));
  }

  async #clear(name: OfficialPetName): Promise<void> {
    if (this.#s.confirmClear !== name) {
      this.#s.confirmClear = name;
      this.#render();
      return;
    }
    this.#s.confirmClear = null;
    const r = await this.#command({ c: 'clear', petId: name });
    if (r.tabId === null) await this.#localStore(name).clear();
    this.#note(this.#t('memory.cleared'));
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
