import { BOOKMARK_LOCALES } from '@pawge/pet-bookmark';
import type { PetPage } from '../data/pets';

export default {
  locales: BOOKMARK_LOCALES,
  name: { zh: ['书签', '精灵'], en: ['Bookmark', 'Sprite'] },
  seeks: { zh: '找个看文章想有伴的人。', en: 'Looking for someone who’d like company while they read.' },
  says: {
    zh: [
      '你读完一节，双击我，我就在末尾[盖个章](stamp)：“啪！已读。”',
      '你上次读到哪儿，我[折个角](fold-corner)帮你认着。',
      '要去的地方太远，我有时把自己[折成纸飞机](paper-plane)飞过去。',
      '天黑以后我越来越困，找张卡片把自己插进去：“这页先夹着，我眯一会儿。”',
    ],
    en: [
      'When you finish a section, double-click me and I [stamp the page](stamp): “Stamp! Read.”',
      'I [fold a corner](fold-corner) to mark where you stopped.',
      'When I have far to go, I sometimes [fold myself into a plane](paper-plane) and fly.',
      'After dark I get sleepier and sleepier, then tuck myself into a card: “Holding this page. Quick nap.”',
    ],
  },
  tricks: { 'stamp': 'text', 'fold-corner': 'card', 'paper-plane': 'card' },
  scene: {
    title: { zh: '书页的一生', en: 'The life of a page' },
    text: { zh: '每一本被翻开的书里，都夹着一点没读完的时间。', en: 'Every open book holds a little unread time.' },
    card: { zh: ['纸张会记住折痕', '折过的角即使抚平，也会留下一道浅浅的线。'], en: ['Paper remembers', 'A smoothed-out fold still leaves a faint line.'] },
  },
  poster: { top: '#ea6b58', paper: '#fff0e9', print: 'halftone' },
  portrait: { share: 40, on: 'floor', alt: { zh: '书签精灵：一张纸片，头上别着回形针，系着红丝带，正朝你挥手', en: 'The Bookmark Sprite: a slip of paper with a paper clip on its head and a red ribbon, waving at you' } },
} satisfies PetPage;
