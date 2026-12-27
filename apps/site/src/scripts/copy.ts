/**
 * The copy buttons. Every block of code gets one, and so does a short piece to type somewhere else (`<code data-copy>`: an
 * address that browsers don't let a page link to). Without JavaScript there are none: the code can be selected as ever.
 */

const WORDS = {
  zh: { copy: '复制', done: '已复制', code: '代码', failed: '没能复制成功，不过已经替你选中了，按 Ctrl+C 就行（Mac 上是 Command+C）。', failedByTouch: '没能复制成功，不过已经替你选中了，长按选中的字，再点“复制”或“拷贝”就行。' },
  en: { copy: 'Copy', done: 'Copied', code: 'code', failed: 'That didn’t work, but the code is selected for you, so just press Ctrl+C (or Command+C on a Mac).', failedByTouch: 'That didn’t work, but the code is selected for you, so press and hold it and tap Copy.' },
} as const;
/** The button says so for this long */
const DONE_MS = 2000;

export function startCopy(): void {
  const words = WORDS[document.body.dataset['lang'] === 'en' ? 'en' : 'zh'];
  /** For screen readers; and for everyone when it failed */
  const status = document.createElement('p');
  status.className = 'copy-status';
  status.setAttribute('role', 'status');
  document.querySelector('main')?.append(status);
  let hide = 0;
  const say = (text: string, shown: boolean): void => {
    status.textContent = text;
    status.toggleAttribute('data-shown', shown);
    window.clearTimeout(hide);
    hide = window.setTimeout(() => {
      status.textContent = '';
      status.removeAttribute('data-shown');
    }, shown ? 6000 : DONE_MS);
  };

  /** `what`: which of the many on a page this one copies, for those who hear the buttons one after another */
  const buttonFor = (code: Element, what: string, text = (): string => code.textContent.trim()): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'copy';
    const show = (done: boolean): void => {
      button.textContent = done ? words.done : words.copy;
      button.setAttribute('aria-label', `${button.textContent} ${what}`);
      button.toggleAttribute('data-done', done);
    };
    show(false);
    let back = 0;
    button.addEventListener('click', () => {
      // An async function: where there is no clipboard at all (a page not served over HTTPS), that fails the same way
      (async () => navigator.clipboard.writeText(text()))().then(
        () => {
          show(true);
          say(words.done, false);
          window.clearTimeout(back);
          back = window.setTimeout(() => show(false), DONE_MS);
        },
        () => {
          getSelection()?.selectAllChildren(code);
          say(window.matchMedia('(pointer: coarse)').matches ? words.failedByTouch : words.failed, true);
        },
      );
    });
    return button;
  };

  for (const pre of document.querySelectorAll('main pre')) {
    const code = pre.querySelector('code') ?? pre;
    const head = pre.closest('.code')?.querySelector('.code-head');
    if (head) head.append(buttonFor(code, head.textContent.trim()));
    else pre.prepend(buttonFor(code, words.code));
  }
  for (const code of document.querySelectorAll('code[data-copy]')) code.after(buttonFor(code, code.textContent));
  // The address of this page, for the computer (scripts/tabs.ts): it is shown without its https://, and copied with it
  for (const here of document.querySelectorAll('[data-here]')) here.after(buttonFor(here, here.textContent, () => location.origin + location.pathname));
}
