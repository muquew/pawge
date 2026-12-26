/** The inks and proportions of every pet's poster, from its data file: the CSP allows no style attributes, so they come as a stylesheet of their own */
import { PETS, posterLayout } from '../data/pets';
import { LANGS } from '../i18n/ui';

const rules = PETS.flatMap((p) => [
  `#${p.id} { --top: ${p.poster.top}; --paper-ink: ${p.poster.paper}; }`,
  ...LANGS.map((lang) => {
    const at = posterLayout(p, lang);
    const n = (v: number): string => String(Math.round(v * 100) / 100);
    return `:lang(${lang}) #${p.id} { --size: ${n(at.size)}; --lines: ${n(at.lines)}; --share: ${n(at.share)}cqi; --tall: ${n(at.tall)}cqi; --up: ${n(at.up)}; --under: ${n(at.under)}cqi; --drop: ${n(at.drop)}cqi; }`;
  }),
]);

export const GET = (): Response => new Response(`${rules.join('\n')}\n`, { headers: { 'content-type': 'text/css; charset=utf-8' } });
