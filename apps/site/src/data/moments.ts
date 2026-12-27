/**
 * The two little films on the home page (build/moment-shots.mjs). Only what every pet does: the page speaks of pets in general, and a
 * visitor may take home any of them. Which pet plays in which film is chosen in that script.
 */
import type { Lang } from '../i18n/ui';

type Bi = Readonly<Record<Lang, string>>;

export const MOMENTS: ReadonlyArray<{ readonly id: string; readonly text: Bi; readonly alt: Bi }> = [
  {
    id: 'wake',
    text: { zh: '到了半夜宠物会自己睡着，你点它一下，它就醒了。', en: 'Late at night pets fall asleep, and a poke wakes them up.' },
    alt: { zh: '夜里，一只在卡片上睡觉的宠物被鼠标点醒了，说：“我没睡！我在伪装！”', en: 'At night, a pet sleeping on a card is woken by a click and says “I wasn’t asleep! I was camouflaged!”' },
  },
  {
    id: 'cover',
    text: { zh: '你输密码的时候，宠物会自觉把眼睛捂上。', en: 'Your pet covers its eyes while you type a password.' },
    alt: { zh: '登录框正在输入密码，一只宠物站在上面捂住眼睛，说：“我不看，我不看”', en: 'A password being typed into a sign-in form while a pet covers its eyes and says “I’m not looking, I promise.”' },
  },
];
