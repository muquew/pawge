import { BOOKMARK_LOCALES } from '@pawge/pet-bookmark';
import type { PetPage } from '../data/pets';

export default {
  locales: BOOKMARK_LOCALES,
  name: { zh: ['书签', '精灵'], en: ['Bookmark', 'Sprite'] },
  seeks: { zh: ['找个看一半', '就走的人。'], en: ['Looking for someone who never finishes an article.'] },
  says: {
    zh: [
      '你走开一会儿再回来，我给你刚才看的地方[折个角](fold-corner)。',
      '读完双击我，我在末尾[盖个章](stamp)：“啪！已读。”',
      '去远一点的地方，我有时会[折成纸飞机](paper-plane)飞过去。',
      '困了我就插进卡片里：“这页先夹着，我眯一会儿。”',
    ],
    en: [
      'I [fold a corner](fold-corner) where you left off if you step away for a bit.',
      'Done reading? Double-click me and I [stamp the end](stamp): “Stamp! Read.”',
      'For longer trips I sometimes [fold into a paper plane](paper-plane).',
      'I nap tucked into a box on the page: “Holding this page. Quick nap.”',
    ],
  },
  tricks: { 'stamp': 'text', 'fold-corner': 'card', 'paper-plane': 'card' },
  scene: {
    title: { zh: '明天停水', en: 'No water tomorrow' },
    // 盖章盖在这一段的末尾：“收到请回复”后面正好一个“已读”
    text: { zh: '上午九点停到下午三点，请各家提前接好水。收到请回复。', en: 'It’s off from 9 am to 3 pm. Fill a bucket tonight, and reply once you’ve read this.' },
    card: { zh: ['六楼补充', '上次我接了五桶水，只用了半桶。'], en: ['From the 6th floor', 'Last time I filled five. I used half of one.'] },
  },
  poster: { top: '#ea6b58', paper: '#fff0e9', print: 'halftone' },
  portrait: { share: 40, on: 'floor', alt: { zh: '书签精灵：一张纸片，头上别着回形针，系着红丝带，正朝你挥手', en: 'The Bookmark Sprite: a slip of paper with a paper clip on its head and a red ribbon, waving at you' } },
} satisfies PetPage;
