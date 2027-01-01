/**
 * When the page's own things move (how they move is in styles/site.css). Everything here is an extra: without it, or with
 * reduced motion, it all simply lies where it belongs.
 *
 * `[data-reveal]` arrives once, when it comes into view. It is `later` until then, set only on what is still below the
 * window, so nothing anybody has seen is ever put away. `[data-play]` is a drawing that goes through its movement when it is
 * reached, one after the other, and again when touched. `[data-film]` is a still that turns into a little film.
 */

function once(el: Element, when: { rootMargin?: string; threshold?: number }, then: () => void): void {
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting && e.intersectionRatio >= (when.threshold ?? 0))) return;
    seen.disconnect();
    then();
  }, when);
  seen.observe(el);
}

/** At once, or as soon as the tab is looked at */
function whenSeen(then: () => void): void {
  if (!document.hidden) then();
  else document.addEventListener('visibilitychange', then, { once: true });
}

function arriveInView(): void {
  const seen = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        seen.unobserve(target);
        target.setAttribute('data-reveal', 'now');
      }
    },
    { rootMargin: '0px 0px -8% 0px' },
  );
  const waiting = [...document.querySelectorAll('[data-reveal]')].filter((el) => el.getBoundingClientRect().top >= window.innerHeight);
  // Its entrance began with the page: taken off and put back on, it stands at the very start
  for (const el of waiting) el.setAttribute('data-reveal', 'off');
  document.body.getBoundingClientRect();
  for (const el of waiting) {
    el.setAttribute('data-reveal', 'later');
    seen.observe(el);
  }
}

/** One drawing begins this long after the one before it: all at once, there is nowhere to look */
const PLAY_GAP_MS = 650;
/** By now the pets have looked out from behind the window, stood up and said hello (3.3 s, then a bubble of about 4) */
const PETS_FIRST_MS = 8000;
/** A film that hasn't begun by now (a file that is missing or doesn't come) is given up: the still stays */
const FILM_BEGINS_MS = 5000;

function playInTurn(): void {
  let next = 0;
  for (const el of document.querySelectorAll('[data-play]')) {
    el.removeAttribute('data-play');
    once(el, { threshold: 0.6 }, () => {
      const now = performance.now();
      next = Math.max(now, next + PLAY_GAP_MS);
      window.setTimeout(() => el.setAttribute('data-play', ''), next - now);
    });
    el.addEventListener('pointerenter', () => {
      if (el.getAnimations({ subtree: true }).some((a) => a.playState === 'running')) return;
      el.removeAttribute('data-play');
      // Measuring makes the browser notice that the attribute was gone: the movement starts over
      el.getBoundingClientRect();
      el.setAttribute('data-play', '');
    });
  }
}

/**
 * `[data-film]` holds a still, the last picture of a little film that lies beside it (`fold-zh.webp`, `fold-zh.mp4`). It is
 * fetched as the reader gets near, plays once when most of it is in view, and again when pointed at. If it can't be
 * played, the still is what there is.
 */
function showFilms(): void {
  /** In view and not played yet, by where they stand on the page */
  const waiting = new Map<number, () => void>();
  /** The one that is playing */
  let running: Promise<void> | null = null;
  // In view as the page opens, they wait for the first scroll, or for the pets that have just turned up to have said hello:
  // until then there is somebody else to look at
  let open = scrollY > 0;
  /** Two in view at once: one after the other, the upper one (or the one before it in the row) first */
  const next = (): void => {
    if (!open || running) return;
    waiting.get(Math.min(...waiting.keys()))?.();
  };
  if (!open) {
    const go = (): void => {
      open = true;
      next();
    };
    addEventListener('scroll', go, { once: true, passive: true });
    // In a tab nobody looks at, the pets haven't come yet either: it counts from when it is looked at
    const wait = (): void => {
      whenSeen(() => {
        setTimeout(() => {
          if (document.hidden) wait();
          else go();
        }, PETS_FIRST_MS);
      });
    };
    wait();
  }
  for (const [place, shot] of [...document.querySelectorAll<HTMLElement>('[data-film]')].entries()) {
    const still = shot.querySelector('img');
    if (!still) continue;
    const film = document.createElement('video');
    film.muted = true;
    film.playsInline = true;
    film.tabIndex = -1;
    film.setAttribute('aria-hidden', 'true');
    film.preload = 'auto';
    let works = true;
    // Doesn't wait for its pictures: a phone may fetch none before it is asked to play. Until the first one is there, the
    // still shows through
    const play = async (): Promise<void> => {
      if (!works || !film.paused) return;
      const over = new Promise((done) => film.addEventListener('ended', done, { once: true }));
      // Without a file that works `play` neither begins nor fails. Paused, it fails
      const late = setTimeout(() => {
        film.pause();
      }, FILM_BEGINS_MS);
      try {
        await film.play();
        clearTimeout(late);
        await over;
      } catch {
        works = false;
        film.remove();
      }
    };
    const start = (): void => {
      waiting.delete(place);
      running = play().finally(() => {
        running = null;
        next();
      });
    };
    const fetchFilm = (): void => {
      for (const kind of ['mp4', 'webm']) {
        const source = document.createElement('source');
        source.type = `video/${kind}`;
        source.src = still.src.replace(/\w+$/, kind);
        film.append(source);
      }
    };
    // Not any sooner: a film that knows where it comes from starts fetching
    once(shot, { rootMargin: '40% 0px' }, () => {
      fetchFilm();
      // Firefox: a film that begins to arrive just as somebody leaves keeps the next page “loading” for ever. It is let go, and
      // fetched again if they come back
      addEventListener('pagehide', () => {
        if (film.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) return;
        film.replaceChildren();
        film.load();
        addEventListener('pageshow', fetchFilm, { once: true });
      });
      // Before it plays, too: its first picture over the still, which would give the ending away
      shot.append(film);
      once(shot, { threshold: 0.7 }, () => {
        // Pointed at in the meantime, it has been seen
        if (film.played.length === 0) waiting.set(place, start);
        // The other one may have come into view in the same frame, and be told only after this one
        setTimeout(next);
      });
      // Not over another one: then it has its turn after that, if it is still pointed at
      shot.addEventListener('pointerenter', () => {
        // Whoever points at a film is looking at the films already
        open = true;
        if (running === null) start();
        else if (film.paused && !waiting.has(place))
          waiting.set(place, () => {
            if (shot.matches(':hover')) {
              start();
              return;
            }
            waiting.delete(place);
            next();
          });
      });
    });
  }
}

/** Large letters are printed through a picture of specks. A mask that isn't there yet, or never comes, would hide them: it is put on when it has arrived */
function inkLetters(): void {
  const href = document.querySelector<HTMLLinkElement>('link[data-ink]')?.href;
  if (href === undefined) return;
  const specks = new Image();
  specks.crossOrigin = 'anonymous';
  specks.addEventListener('load', () => document.documentElement.setAttribute('data-inked', ''));
  specks.src = href;
}

export function startMotion(): void {
  inkLetters();
  arriveInView();
  playInTurn();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) showFilms();
}
