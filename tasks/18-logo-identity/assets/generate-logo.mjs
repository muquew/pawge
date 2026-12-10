// Pawge logo generator — hand-authored SVG geometry, no dependencies.
// Usage: node generate-logo.mjs [output-dir]
// Mark: a generic pet peeking over a browser bar ("a pet lives on your page").
// Brand colors: ink #3C3633, coral #EA6B58, cream #FEF1E9, paper #FFF9F2.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';

const INK = '#3C3633', CORAL = '#EA6B58', CREAM = '#FEF1E9', PAPER = '#FFF9F2';

function logo({ bg, pet, barFill, barStroke, eye, dot }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<rect width="100" height="100" rx="23" fill="${bg}"/>
<path d="M28.5 59 Q26.5 42 35 35.5 L32.8 23.5 Q32.6 20.4 36 22.2 L44.8 30.2 Q50 28.6 55.2 30.2 L64 22.2 Q67.4 20.4 67.2 23.5 L65 35.5 Q73.5 42 71.5 59 Q71.5 65 50 65 Q28.5 65 28.5 59 Z" fill="${pet}"/>
<ellipse cx="42.8" cy="50.5" rx="2.7" ry="4" fill="${eye}"/><ellipse cx="57.2" cy="50.5" rx="2.7" ry="4" fill="${eye}"/>
<rect x="13" y="60" width="74" height="24" rx="8" fill="${barFill}" stroke="${barStroke}" stroke-width="3.4"/>
<circle cx="22.5" cy="70" r="2.8" fill="${CORAL}"/>
<circle cx="31.5" cy="70" r="2.8" fill="${dot}"/>
<circle cx="40.5" cy="70" r="2.8" fill="${dot}"/>
<path d="M33.5 60 v6.5 a5.25 5.25 0 0 0 10.5 0 V60 z" fill="${pet}"/>
<path d="M56 60 v6.5 a5.25 5.25 0 0 0 10.5 0 V60 z" fill="${pet}"/>
</svg>
`;
}

const variants = {
  'pawge-logo-dark.svg':  { bg: INK,   pet: PAPER, barFill: INK,   barStroke: PAPER, eye: INK,   dot: '#6B6560' },
  'pawge-logo-cream.svg': { bg: CREAM, pet: INK,   barFill: PAPER, barStroke: INK,   eye: PAPER, dot: '#CFC8C0' },
  'pawge-logo-coral.svg': { bg: CORAL, pet: PAPER, barFill: PAPER, barStroke: PAPER, eye: INK,   dot: '#E8D9CF' },
};

const outDir = process.argv[2] || '.';
mkdirSync(outDir, { recursive: true });
for (const [name, opts] of Object.entries(variants)) {
  writeFileSync(join(outDir, name), logo(opts));
  console.log('wrote', join(outDir, name));
}
