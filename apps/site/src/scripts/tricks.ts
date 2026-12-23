/**
 * Skill buttons (`button[data-skill][data-pet]`, optional `data-target` selector): the home page's tricks and the pet
 * pages' demos. Pressing one asks that pet to walk over and perform on the target; `#skill-status` narrates it.
 * Buttons are disabled in the HTML, for visitors without JavaScript. public/early-press.js enables them as soon as the
 * page is parsed and keeps what is pressed before the pets are here; from `data-tricks-ready` on, it is up to this file.
 * “More” opens there too.
 */
import type { PawgeSdkInstance } from '@pawge/sdk';
import { callOffIntro, introRunning } from './intro';
import { whenSitePawge } from './site-pawge';

const MESSAGES = {
  zh: { start: '开始表演：', complete: '表演完成：', aborted: '表演被打断：', busy: '它正忙着，等一下再试。', away: '它在别的标签页里玩，切回来就好。', gone: '先在下面把它请回页面。' },
  en: { start: 'Playing: ', complete: 'Finished: ', aborted: 'Interrupted: ', busy: 'It’s busy. Try again in a moment.', away: 'It’s playing in another tab. Come back to this one.', gone: 'Bring it back to the page first, below.' },
} as const;

/** How long a demo card is open before the pet is asked to perform in it: long enough for it to take in the card */
const CARD_OPEN_MS = 350;
/** A smooth scroll that brings a demo's stage into view is over by then */
const SCROLL_SETTLE_MS = 550;
/** Turned down (its target has just scrolled in, the pet is being carried): ask again a few times before saying it's busy */
const RETRY_MS = 400;
const RETRIES = 5;
/** How long the page has to stand still before the card in front of the reader comes alive */
const READ_SETTLE_MS = 200;
/** Room the pet needs between the page header and the top of a demo's stage: it stands on things near the stage's top */
const STAGE_HEADROOM_PX = 48;

function headerHeight(): number {
  return Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 68;
}

/**
 * Bring what the pet performs on into view first, and say whether that took a scroll.
 * - Pet pages on a phone: the button is under the card's text, so by the time you press it the stage above is half
 *   scrolled away under the page header, and the pet has no room to stand on the thing it performs on: the whole stage.
 * - Home page on a phone: the trick buttons sit under the sample page, so its paragraph, card or code is above the
 *   screen when you press one, and the pet would perform out of sight: the sample page window if it fits on screen,
 *   otherwise just the element, in the middle.
 */
function showStage(card: HTMLElement | null, target: Element | undefined): boolean {
  const stage = card?.querySelector<HTMLElement>('.scene') ?? target?.closest<HTMLElement>('[data-trick-stage]') ?? null;
  if (!stage) return false;
  const top = headerHeight() + STAGE_HEADROOM_PX;
  const r = stage.getBoundingClientRect();
  const fits = r.height <= window.innerHeight - top;
  const shown = fits ? stage : (target ?? stage);
  const sr = shown.getBoundingClientRect();
  if (sr.top >= top && sr.bottom <= window.innerHeight) return false;
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  shown.scrollIntoView({ block: fits ? 'nearest' : 'center', behavior: smooth ? 'smooth' : 'auto' });
  return true;
}

export function startTricks(): void {
  const lang = document.body.dataset['lang'] === 'zh' ? 'zh' : 'en';
  const m = MESSAGES[lang];
  const status = document.getElementById('skill-status');
  const say = (text: string): void => {
    if (status) status.textContent = text;
  };
  const buttons = [...document.querySelectorAll<HTMLButtonElement>('button[data-skill][data-pet]')];
  if (buttons.length === 0) return;
  void whenSitePawge().then((inst) => {
    let primary = true;
    /**
     * Skills asked for from this page and not yet finished, and whether ours has started: only these are narrated, not
     * what the pets do on their own. The same skill the pet was already doing by itself ends as ours begins; that end
     * is not ours to report.
     */
    const asked = new Map<string, boolean>();
    /** The last press for each pet */
    const latest = new Map<string, { readonly key: string }>();
    /** Skills being performed right now, asked for or not */
    const running = new Set<string>();
    /** The button lit up for each pet, from the press to the end of the trick: the pet may take a moment to get going */
    const lit = new Map<string, string>();
    /** Pressed during the opening flight: performed again, for the visitor, once that is over */
    const again = new Map<string, HTMLButtonElement>();
    /** Pressed a second time during the trick itself: performed again only if that one gets cut short */
    const encore = new Map<string, HTMLButtonElement>();
    const slotOf = (petId: string | undefined): string | undefined => inst.getStatus().slots.find((s) => s.petId === petId)?.slotId;
    const sync = (): void => {
      for (const b of buttons) b.disabled = slotOf(b.dataset['pet']) === undefined;
    };
    const light = (petId: string, skillId: string | null): void => {
      if (skillId === null) lit.delete(petId);
      else lit.set(petId, skillId);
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
    /**
     * Pet pages, reading down the cards: the card you stop at comes alive. Its still picture steps aside and the live
     * pet, whose own spot at the top of the page has scrolled away, comes to stand in it, so it keeps you company
     * and is already there when you press Play. One card at a time, only once the scroll has settled, and never while the
     * pet can still be seen where it was. The card goes back to its picture once it scrolls away, as after a trick.
     */
    const readAlong = (petId: string): void => {
      const cards = [...document.querySelectorAll<HTMLElement>('[data-skill-card]')];
      const home = document.querySelector<HTMLElement>('.pet-stage');
      if (cards.length === 0 || !linger || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      const settle = (): void => {
        if (!primary || slotOf(petId) === undefined) return;
        const top = headerHeight();
        if (home && home.getBoundingClientRect().top > top) return;
        const scenes = cards.map((card) => ({ card, r: (card.querySelector('.scene') ?? card).getBoundingClientRect() }));
        if (scenes.some(({ card, r }) => card.hasAttribute('data-playing') && r.bottom > top + r.height / 2 && r.top < window.innerHeight)) return;
        const middle = (top + window.innerHeight) / 2;
        const inView = scenes.filter(({ r }) => r.top >= top && r.bottom <= window.innerHeight);
        inView.sort((a, b) => Math.abs((a.r.top + a.r.bottom) / 2 - middle) - Math.abs((b.r.top + b.r.bottom) / 2 - middle));
        const skillId = inView[0]?.card.dataset['skillCard'];
        if (skillId === undefined) return;
        playing(skillId, true);
        finished(skillId);
      };
      let timer = 0;
      const later = (): void => {
        window.clearTimeout(timer);
        timer = window.setTimeout(settle, READ_SETTLE_MS);
      };
      window.addEventListener('scroll', later, { passive: true });
      // Reloaded, or come back to, part-way down the page: nothing scrolls, but there is a card in front of the reader
      window.addEventListener('pageshow', later);
      inst.on('petLoaded', later);
      later();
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
        running.add(key);
        // A button lights up for the visitor who pressed it, not for what the pets do on their own
        if (asked.has(key)) {
          light(e.petId, e.skillId);
          asked.set(key, true);
          say(m.start + nameOf(e.skillId));
        }
      } else {
        running.delete(key);
        const next = again.get(key) ?? (e.stage === 'complete' ? undefined : encore.get(key));
        encore.delete(key);
        if (next) {
          again.delete(key);
          // not from inside the event: the pet is still putting the old trick away
          window.setTimeout(() => {
            cast(inst, next);
          });
          return;
        }
        if (asked.get(key) === true) {
          asked.delete(key);
          // another button may have been pressed for this pet meanwhile: that one stays lit
          if (lit.get(e.petId) === e.skillId) light(e.petId, null);
          finished(e.skillId);
          say((e.stage === 'complete' ? m.complete : m.aborted) + nameOf(e.skillId));
        }
      }
    });

    const cardPet = document.querySelector<HTMLElement>('[data-skill-card] button[data-pet]')?.dataset['pet'];
    if (cardPet !== undefined) readAlong(cardPet);

    for (const b of buttons) {
      b.addEventListener('click', () => {
        cast(inst, b);
      });
    }
    // Pressed while the pets were still loading: that one now, unless the reader has moved on (it would pull the page back)
    document.documentElement.setAttribute('data-tricks-ready', '');
    for (const b of buttons) {
      if (!b.hasAttribute('data-pressed')) continue;
      b.removeAttribute('data-pressed');
      b.removeAttribute('aria-busy');
      const r = b.getBoundingClientRect();
      if (r.bottom > 0 && r.top < window.innerHeight) cast(inst, b);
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
      // Sent away with “Hide for now” in the pet menu: asking one to perform calls them back
      if (!pawge.getStatus().visible) pawge.setVisible(true);
      const sel = b.dataset['target'];
      const target = sel ? (document.querySelector(sel) ?? undefined) : undefined;
      const petId = b.dataset['pet'] ?? '';
      const skillId = b.dataset['skill'] ?? '';
      const key = `${petId}:${skillId}`;
      light(petId, skillId);
      callOffIntro(petId);
      // Already at it for this button: it carries on. Breaking off and starting over looked like the press had stopped it.
      // Back at the button, the reader may have scrolled the show off the screen: bring it back, and if that has cut
      // the trick short, it is performed again
      if (running.has(key) && asked.get(key) === true) {
        encore.set(key, b);
        showStage(cardOf(skillId), target);
        return;
      }
      // The opening flight is the same trick, but not the one asked for (it may be all but over): that one comes next
      if (running.has(key) && introRunning.has(key)) {
        again.set(key, b);
        return;
      }
      for (const waiting of [again, encore]) for (const k of waiting.keys()) if (k.startsWith(`${petId}:`)) waiting.delete(k);
      const press = { key };
      latest.set(slotId, press);
      const card = cardOf(skillId);
      // A card that was closed opens first, and the pet gets a moment to see what's in it (the floor it stands on)
      const opening = card !== null && !card.hasAttribute('data-playing');
      /** It never got to perform: a card opened for this goes back to its picture, one it already stands in stays open */
      const giveUp = (): void => {
        if (lit.get(petId) === skillId) light(petId, null);
        if (opening) playing(skillId, false);
        else finished(skillId);
      };
      const go = (left = RETRIES): void => {
        // Marked just before casting: the start event may fire while castSkill is still running. Not any sooner: while
        // the card opens the pet may set off on the same trick by itself, and that one ends as ours begins
        asked.set(key, false);
        if (!pawge.director.castSkill(skillId, { slotId, ...(target ? { target } : {}) })) {
          if (left > 0) {
            window.setTimeout(() => {
              // Another button for this pet was pressed meanwhile: that one counts
              const now = latest.get(slotId);
              if (now === press) go(left - 1);
              else if (now?.key !== key) asked.delete(key);
            }, RETRY_MS);
            return;
          }
          asked.delete(key);
          giveUp();
          say(m.busy);
          return;
        }
        // Never got going (the pet was picked up on the way, say): put the still picture back
        window.setTimeout(() => {
          if (asked.get(key) === false) giveUp();
        }, 8000);
      };
      playing(skillId, true);
      const wait = Math.max(opening ? CARD_OPEN_MS : 0, showStage(card, target) ? SCROLL_SETTLE_MS : 0);
      if (wait > 0) window.setTimeout(() => {
        // pressed again, or another button, in the meantime: that press counts
        if (latest.get(slotId) === press) go();
      }, wait);
      else go();
    }
  });
}
