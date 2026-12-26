/** The inks of every pet's poster, from its data file: the CSP allows no style attributes, so they come as a stylesheet of their own */
import { PETS } from '../data/pets';

export const GET = (): Response =>
  new Response(
    PETS.map((p) => `#${p.id} { --top: ${p.poster.top}; --paper-ink: ${p.poster.paper}; --share: ${String(p.portrait.share)}cqi; }`).join('\n') + '\n',
    { headers: { 'content-type': 'text/css; charset=utf-8' } },
  );
