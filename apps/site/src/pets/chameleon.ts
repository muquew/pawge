import { CHAMELEON_LOCALES } from '@pawge/pet-chameleon';
import type { PetPage } from '../data/pets';

export default {
  locales: CHAMELEON_LOCALES,
  name: { zh: ['像素', '变色龙'], en: ['Pixel', 'Chameleon'] },
  seeks: { zh: ['找个', '眼神好的人。'], en: ['Looking for someone with sharp eyes.'] },
  says: {
    zh: [
      '在彩色卡片上站久了，我会[变成卡片的颜色](camouflage)：“……我是背景。”',
      '你把鼠标停在我旁边，我会[伸舌头去够](cursor-catch)：“那个会动的……是虫子吗？”',
      '我有时会从标题里[卷走一个字](tongue-glyph)，玩一会儿再还回去。',
      '我睡着了被你点醒，也不会承认：“我没睡！我在伪装！”',
    ],
    en: [
      'After a while on a colorful part of the page I [turn the same color](camouflage): “...I’m the background.”',
      'Rest your pointer near me and I [reach for it with my tongue](cursor-catch): “That moving thing... is it a bug?”',
      'Sometimes I [take a letter](tongue-glyph) from a heading, play with it, and put it back.',
      'If you wake me up, I’ll deny everything: “I wasn’t asleep! I was camouflaged!”',
    ],
  },
  tricks: { 'camouflage': 'note', 'cursor-catch': 'pointer', 'tongue-glyph': 'title' },
  scene: {
    // 舌头卷走的是标题第一个字：卷完就成了“会下雨”，英文成了 “old brew”
    title: { zh: '不会下雨', en: 'Cold brew, half price' },
    text: { zh: '明天多云，最高 22 度，可以晒被子，不过傍晚会起风。', en: 'It’s on every day this week from 3 to 5 pm, and the ice is free if you bring your own cup.' },
    note: { zh: '伞还是带着吧。', en: 'Made fresh every morning. Really.' },
  },
  poster: { top: '#30b173', paper: '#f89cc0', print: 'dither' },
  portrait: { share: 46, on: 'letters', alt: { zh: '像素变色龙站在自己的名字上：绿身子，粉冠子，半睁着眼，舌头正粘着旁边的字', en: 'The Pixel Chameleon standing on its own name: green, with a pink crest and half-closed eyes, its tongue on the letters beside it' } },
  pixels: true,
  lost: { zh: ['找不到变色龙', '变色龙睡着以后，会慢慢变成卡片的颜色，你凑近一点找找看。'], en: ['Can’t find the chameleon', 'When the chameleon falls asleep, it slowly turns the color of whatever it’s on, so you’ll have to look closely.'] },
  credit: { zh: '变色龙的像素画来自 Pixel Frog 的《Pixel Adventure 2》（CC0）。', en: 'The chameleon’s pixel art is by Pixel Frog, from Pixel Adventure 2 (CC0).' },
} satisfies PetPage;
