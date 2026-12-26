/**
 * What on the pets page depends on which pets there are. The CSP allows no style attributes, so it comes as a stylesheet
 * of its own: the inks and proportions of every poster, from its data file, and which of the notices on the pin is on top.
 */
import { PETS, posterLayout } from '../data/pets';
import { LANGS } from '../i18n/ui';

const posters = PETS.flatMap((p, i) => [
  `#${p.id} { --top: ${p.poster.top}; --paper-ink: ${p.poster.paper}; --z: ${String(PETS.length - i)}; }`,
  ...LANGS.map((lang) => {
    const at = posterLayout(p, lang);
    const n = (v: number): string => String(Math.round(v * 100) / 100);
    return `:lang(${lang}) #${p.id} { --size: ${n(at.size)}; --lines: ${n(at.lines)}; --share: ${n(at.share)}; --tall: ${n(at.tall)}; --up: ${n(at.up)}; --under: ${n(at.under)}; --drop: ${n(at.drop)}; }`;
  }),
]);

/**
 * Chosen: the i-th. Those before it have been turned up over the pin, those after it wait underneath, an edge or two of
 * them showing. How they get there is in site.css (.notice); browsers without :has() show them all, one after the other.
 */
const turns = PETS.flatMap((p, i) => {
  const chosen = `.deck:has(#pick-${p.id}:checked)`;
  return [
    `${chosen} { --stage: ${p.poster.top}; }`,
    `${chosen} .specimen:not([data-of="${p.id}"]) { visibility: hidden; }`,
    ...(i > 0 ? [`${chosen} .notice:nth-child(-n + ${String(i)}) { --turn: perspective(1800px) rotateX(90deg); --turn-ease: var(--lift-off); --sheet: hidden; --sheet-goes: var(--turn-time); }`] : []),
    `${chosen} .notice:nth-child(n + ${String(i + 2)}) { --words: hidden; --bare: visible; --words-go: var(--turn-time); }`,
    `${chosen} .notice:nth-child(n + ${String(i + 4)}) { --sheet: hidden; --sheet-goes: var(--turn-time); }`,
  ];
});

export const GET = (): Response => new Response(`${posters.join('\n')}\n@supports selector(:has(*)) {\n${turns.join('\n')}\n}\n`, { headers: { 'content-type': 'text/css; charset=utf-8' } });
