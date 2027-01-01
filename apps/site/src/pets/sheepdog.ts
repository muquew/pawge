import { SHEEPDOG_LOCALES } from '@pawge/pet-sheepdog';
import type { PetPage } from '../data/pets';

export default {
  locales: SHEEPDOG_LOCALES,
  name: { zh: ['牧羊犬'], en: ['Sheepdog'] },
  seeks: { zh: ['找个', '想安静待会儿的人。'], en: ['Looking for someone who likes it quiet.'] },
  says: {
    zh: [
      '我不会什么把戏。你忙你的，我在旁边坐着，坐累了就趴下。',
      '摸摸我，我会蹲下来蹭你的手，尾巴摇个不停。',
      '看到新鲜的东西，我会歪着头看一会儿。你要是吓着我，刘海一扬，就能看见我的眼睛。',
      '困了我自己会睡。醒来先伸个大懒腰，再慢慢走到你那边去。',
    ],
    en: [
      'I don’t do tricks. You get on with your work, and I’ll sit beside you, or lie down when I’m tired of sitting.',
      'Pet me and I’ll crouch down under your hand, tail wagging.',
      'When something is new, I tilt my head at it. Startle me and my fringe flies up: that’s when you can see my eyes.',
      'I fall asleep by myself. When I wake up I have a good long stretch, and then I walk over to you.',
    ],
  },
  tricks: {},
  scene: {
    title: { zh: '今天没什么事', en: 'Nothing on today' },
    text: { zh: '水烧好了，窗户开着，外面有点风。书看到第三章，不着急。', en: 'The kettle has boiled, the window is open, and there is a bit of wind outside. Chapter three, no hurry.' },
  },
  poster: { top: '#e9b872', paper: '#a9cbe8', print: 'halftone' },
  portrait: { share: 50, on: 'floor', alt: { zh: '一只毛茸茸的牧羊犬坐着，奶油色的身子，深棕色的耳朵和刘海，吐着舌头', en: 'A shaggy sheepdog sitting down, cream-coloured with dark brown ears and fringe, its tongue out' } },
  credit: {
    zh: '牧羊犬的模型和动作改自 Blender Studio 的游戏 DOGWALK，谢谢他们。(CC) Blender Foundation | studio.blender.org，CC BY 4.0。',
    en: 'The sheepdog’s model and movements are adapted from DOGWALK, a game by Blender Studio. Thank you! (CC) Blender Foundation | studio.blender.org, CC BY 4.0.',
  },
} satisfies PetPage;
