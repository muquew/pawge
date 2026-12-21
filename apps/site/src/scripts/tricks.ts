/**
 * Skill buttons (`button[data-skill][data-pet]`, optional `data-target` selector): the home page's tricks and the pet
 * pages' demos. Pressing one asks that pet to walk over and perform on the target; `#skill-status` narrates it.
 * Buttons start disabled in the HTML and are enabled once the pet they belong to is on the page.
 */
import type { PawgeSdkInstance } from '@pawge/sdk';
import { whenSitePawge } from './site-pawge';

const MESSAGES = {
  zh: { start: '开始表演：', complete: '表演完成：', aborted: '表演被打断：', busy: '它正忙着，等一下再试。', away: '它在别的标签页里玩，切回来就好。', gone: '先在下面把它请回页面。' },
  en: { start: 'Playing: ', complete: 'Finished: ', aborted: 'Interrupted: ', busy: 'It’s busy. Try again in a moment.', away: 'It’s playing in another tab. Come back to this one.', gone: 'Bring it back to the page first, below.' },
} as const;

export function startTricks(): void {
  const lang = document.body.dataset['lang'] === 'zh' ? 'zh' : 'en';
  const m = MESSAGES[lang];
  const status = document.getElementById('skill-status');
  const say = (text: string): void => {
    if (status) status.textContent = text;
  };
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('button[data-skill][data-pet]')];
  if (buttons.length === 0) return;
  for (const el of document.querySelectorAll<HTMLElement>('.js-only')) el.hidden = false;
  // Home page: three tricks per pet up front, the rest open in place behind “More”
  for (const more of document.querySelectorAll<HTMLButtonElement>('button[data-more]')) {
    const list = more.closest('ul');
    const label = more.textContent;
    more.addEventListener('click', () => {
      const open = more.getAttribute('aria-expanded') !== 'true';
      more.setAttribute('aria-expanded', String(open));
      for (const li of list?.querySelectorAll<HTMLElement>('li[data-extra]') ?? []) li.hidden = !open;
      more.textContent = open ? (more.dataset['less'] ?? label) : label;
    });
  }

  void whenSitePawge().then((inst) => {
    let primary = true;
    /**
     * Skills asked for from this page and not yet finished, and whether ours has started: only these are narrated, not
     * what the pets do on their own. The same skill the pet was already doing by itself ends as ours begins; that end
     * is not ours to report.
     */
    const asked = new Map<string, boolean>();
    const slotOf = (petId: string | undefined): string | undefined => inst.getStatus().slots.find((s) => s.petId === petId)?.slotId;
    const sync = (): void => {
      for (const b of buttons) b.disabled = slotOf(b.dataset['pet']) === undefined;
    };
    const busy = (petId: string, skillId: string | null): void => {
      for (const b of buttons) {
        if (b.dataset['pet'] !== petId) continue;
        if (b.dataset['skill'] === skillId) b.setAttribute('aria-busy', 'true');
        else b.removeAttribute('aria-busy');
      }
    };
    /**
     * Pet pages: the card's still picture steps aside while the real pet performs on the card's element. The rest of
     * the time a card is a keep-clear area (`data-pawge-avoid`), so the live pet never wanders in next to the picture
     * of itself. After the trick the card stays open while it is on screen: the pet is still standing in it, and
     * closing the card under its feet would drop it through the cards below. Once the card scrolls away (the pet goes
     * with it) the picture comes back.
     */
    const setCard = (card: HTMLElement, on: boolean): void => {
      card.toggleAttribute('data-playing', on);
      card.toggleAttribute('data-pawge-avoid', !on);
    };
    const linger =
      'IntersectionObserver' in window
        ? new IntersectionObserver((entries) => {
            for (const e of entries) {
              if (e.isIntersecting) continue;
              linger?.unobserve(e.target);
              if (e.target instanceof HTMLElement && e.target.hasAttribute('data-lingering')) {
                e.target.removeAttribute('data-lingering');
                setCard(e.target, false);
              }
            }
          })
        : null;
    const cardOf = (skillId: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-skill-card="${CSS.escape(skillId)}"]`);
    const playing = (skillId: string, on: boolean): void => {
      const card = cardOf(skillId);
      if (!card) return;
      card.removeAttribute('data-lingering');
      linger?.unobserve(card);
      setCard(card, on);
    };
    const finished = (skillId: string): void => {
      const card = cardOf(skillId);
      if (!card) return;
      if (!linger) {
        setCard(card, false);
        return;
      }
      card.setAttribute('data-lingering', '');
      linger.observe(card);
    };
    const nameOf = (skillId: string): string => buttons.find((b) => b.dataset['skill'] === skillId)?.dataset['name'] ?? buttons.find((b) => b.dataset['skill'] === skillId)?.textContent.trim() ?? skillId;
    // Pet pages label their buttons “Play”: name the skill from its card heading instead
    for (const b of buttons) {
      const heading = document.getElementById(`skill-${b.dataset['skill'] ?? ''}`)?.firstChild?.textContent?.trim();
      if (heading) b.dataset['name'] = heading;
    }

    sync();
    inst.on('petLoaded', sync);
    inst.on('petRemoved', sync);
    inst.on('presence', (e) => {
      primary = e.primary;
    });
    inst.on('skill', (e) => {
      const key = `${e.petId}:${e.skillId}`;
      if (e.stage === 'start') {
        busy(e.petId, e.skillId);
        if (asked.has(key)) {
          asked.set(key, true);
          say(m.start + nameOf(e.skillId));
        }
      } else {
        busy(e.petId, null);
        if (asked.get(key) === true) {
          asked.delete(key);
          finished(e.skillId);
          say((e.stage === 'complete' ? m.complete : m.aborted) + nameOf(e.skillId));
        }
      }
    });

    for (const b of buttons) {
      b.addEventListener('click', () => {
        cast(inst, b);
      });
    }

    function cast(pawge: PawgeSdkInstance, b: HTMLButtonElement): void {
      const slotId = slotOf(b.dataset['pet']);
      if (slotId === undefined) {
        say(m.gone);
        return;
      }
      if (!primary) {
        say(m.away);
        return;
      }
      const sel = b.dataset['target'];
      const target = sel ? (document.querySelector(sel) ?? undefined) : undefined;
      // Marked before casting: the start event may fire while castSkill is still running
      const key = `${b.dataset['pet'] ?? ''}:${b.dataset['skill'] ?? ''}`;
      asked.set(key, false);
      const skillId = b.dataset['skill'] ?? '';
      playing(skillId, true);
      if (!pawge.director.castSkill(skillId, { slotId, ...(target ? { target } : {}) })) {
        asked.delete(key);
        playing(skillId, false);
        say(m.busy);
        return;
      }
      // Never got going (the pet was picked up on the way, say): put the still picture back
      window.setTimeout(() => {
        if (asked.get(key) === false) playing(skillId, false);
      }, 8000);
    }
  });
}
