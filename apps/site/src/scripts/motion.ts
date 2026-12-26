/**
 * When the page's own things move (how they move is in styles/site.css). Everything here is an extra: without it, or with
 * reduced motion, it all simply lies where it belongs.
 *
 * `[data-reveal]` arrives once, when it comes into view. It is `later` until then, set only on what is still below the
 * window, so nothing anybody has seen is ever put away. `[data-play]` is a drawing that goes through its movement on
 * arriving, and again when touched. `[data-film]` is a still that turns into a little film.
 */

function once(el: Element, when: { rootMargin?: string; threshold?: number }, then: () => void): void {
  const seen = new IntersectionObserver((entries) => {
    if (!entries.some((e) => e.isIntersecting && e.intersectionRatio >= (when.threshold ?? 0))) return;
    seen.disconnect();
    then();
  }, when);
  seen.observe(el);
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

function replayOnTouch(): void {
  for (const el of document.querySelectorAll('[data-play]')) {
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
  // Two in view at once: one after the other
  let turn: Promise<unknown> = Promise.resolve();
  for (const shot of document.querySelectorAll<HTMLElement>('[data-film]')) {
    const still = shot.querySelector('img');
    if (!still) continue;
    const film = document.createElement('video');
    film.muted = true;
    film.playsInline = true;
    film.tabIndex = -1;
    film.setAttribute('aria-hidden', 'true');
    film.preload = 'auto';
    const play = (): Promise<unknown> => {
      const over = new Promise((done) => film.addEventListener('ended', done, { once: true }));
      return film.play().then(() => over, () => film.remove());
    };
    // Only once its first picture is there does it cover the still
    film.addEventListener('loadeddata', () => {
      shot.append(film);
      once(shot, { threshold: 0.7 }, () => {
        turn = turn.then(play);
      });
      shot.addEventListener('pointerenter', () => {
        if (film.paused) void play();
      });
    });
    once(shot, { rootMargin: '40% 0px' }, () => {
      // Not any sooner: a film that knows where it comes from starts fetching
      for (const kind of ['mp4', 'webm']) {
        const source = document.createElement('source');
        source.type = `video/${kind}`;
        source.src = still.src.replace(/\w+$/, kind);
        film.append(source);
      }
    });
  }
}

/** The strip comes off in the hand as the page changes: only the one that was pressed, and only then */
function tearOff(): void {
  document.addEventListener('click', (e) => {
    const strip = e.target instanceof Element ? e.target.closest('[data-tear]') : null;
    strip?.setAttribute('data-tear', 'off');
  });
  // Back again through the browser's memory: it hangs there as before
  window.addEventListener('pageshow', () => {
    for (const strip of document.querySelectorAll('[data-tear]')) strip.setAttribute('data-tear', '');
  });
}

export function startMotion(): void {
  arriveInView();
  replayOnTouch();
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) showFilms();
  tearOff();
}
