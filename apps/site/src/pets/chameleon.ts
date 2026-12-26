import { CHAMELEON_LOCALES } from '@pawge/pet-chameleon';
import type { PetPage } from '../data/pets';

export default {
  locales: CHAMELEON_LOCALES,
  name: { zh: ['像素', '变色龙'], en: ['Pixel', 'Chameleon'] },
  seeks: { zh: ['找个不嫌', '我捣乱的人。'], en: ['Looking for someone who doesn’t mind a bit of mischief.'] },
  says: {
    zh: [
      '在鲜艳的卡片上待久了，我会[变成卡片的颜色](camouflage)。嘘，“……我是背景。”',
      '鼠标停在我旁边？“那个会动的……是虫子吗？”[舌头跟着就伸过去](cursor-catch)。',
      '标题里的字，我偶尔[卷走一个](tongue-glyph)，玩一会儿就还。',
      '你把我点醒？“我没睡！我在伪装！”鼻涕泡不算。',
    ],
    en: [
      'After a while on a bright card I [turn the same color](camouflage). Shh: “...I’m the background.”',
      'Your pointer, resting beside me? “That moving thing... is it a bug?” [Out comes the tongue](cursor-catch).',
      'Now and then I [snatch a letter](tongue-glyph) out of a heading. I play with it, then I put it back.',
      'You woke me with a tap? “I wasn’t asleep! I was camouflaged!” The snot bubble doesn’t count.',
    ],
  },
  tricks: { 'camouflage': 'note', 'cursor-catch': 'pointer', 'tongue-glyph': 'title' },
  scene: {
    title: { zh: '叶子怎么变黄的', en: 'How leaves turn yellow' },
    text: { zh: '天一冷，绿色先走。黄色一直都在，只是轮到它了。', en: 'When it gets cold, the green goes first. The yellow was there all along.' },
    note: { zh: '记得捡一片回来。', en: 'Bring one home.' },
  },
  poster: { top: '#30b173', paper: '#f89cc0', print: 'dither' },
  portrait: { share: 46, on: 'letters', alt: { zh: '像素变色龙站在自己的名字上：绿身子，粉冠子，半睁着眼，舌头正粘着旁边的字', en: 'The Pixel Chameleon standing on its own name: green, with a pink crest and half-closed eyes, its tongue on the letters beside it' } },
  pixels: true,
  lost: { zh: '再看看眼前的卡片：变色龙睡着以后，会慢慢变成卡片的颜色。', en: 'Then look closely at the cards. Asleep, the chameleon slowly turns the color of the one it’s on.' },
  credit: { zh: '变色龙的像素画来自 Pixel Frog 的《Pixel Adventure 2》（CC0）。', en: 'The chameleon’s pixel art is by Pixel Frog, from Pixel Adventure 2 (CC0).' },
} satisfies PetPage;
