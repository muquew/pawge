import type { PetModule } from '@pawge/contracts';

/** 面板上给人看的动作名：动作 id 只在找不到译名时露出来 */
const ACTION_ZH: Readonly<Record<string, string>> = {
  idle: '发呆',
  walk: '散步',
  run: '奔跑',
  jump: '起跳',
  fall: '下落',
  land: '落地',
  climb: '攀爬',
  hang: '挂着',
  sit: '坐着',
  lie: '躺着',
  sleep: '睡觉',
  dragged: '被拎着',
  thrown: '被扔出去',
  dizzy: '晕乎乎',
  peek: '探头',
  coverEyes: '捂眼',
  turnAway: '扭头',
  interrupted: '被打断',
  wave: '挥手',
  cheer: '欢呼',
  stretch: '伸懒腰',
  look: '张望',
  read: '看书',
  shrug: '摊手',
  windup: '蓄力',
  stomp: '跺脚',
  press: '按下',
  push: '推',
  pull: '拉',
  grab: '抓',
  carry: '搬运',
  toss: '抛',
  catch: '接住',
  kick: '踢',
  lick: '舔',
  // 牧羊犬自己的几个，不是表演
  'x-rest': '趴着',
  'x-wake': '醒来伸懒腰',
  'x-snuggle': '蹭蹭',
};

const PET_ZH: Readonly<Record<string, string>> = {
  'dummy-box': '方块宠物',
};

/** 宠物的显示名：优先宠物包自带的中文名 */
export function petName(petId: string, pet?: PetModule): string {
  return pet?.meta.locales?.['zh']?.['pet.name'] ?? PET_ZH[petId] ?? petId;
}

/** 技能的显示名：宠物词典里的 nameKey，找不到时退回技能 id */
export function skillName(pet: PetModule | undefined, skillId: string, nameKey?: string): string {
  const zh = pet?.meta.locales?.['zh'];
  return (nameKey === undefined ? undefined : zh?.[nameKey]) ?? zh?.[`skill.${skillId}.name`] ?? skillId;
}

/** 目标不合适的原因：用宠物词典里的话（引擎文案已并入），不把原因键直接摆出来 */
export function reasonText(pet: PetModule | undefined, reasonKey: string): string {
  return pet?.meta.locales?.['zh']?.[reasonKey] ?? '这个目标不合适';
}

/** 私有动作（x- 开头）多半是技能里的表演段落，没有自己名字的统一叫“表演中” */
export function actionName(action: string): string {
  return ACTION_ZH[action] ?? (action.startsWith('x-') ? '表演中' : action);
}

export const STAGE_ZH: Readonly<Record<'start' | 'complete' | 'aborted', string>> = { start: '开始', complete: '完成', aborted: '中止' };

/** 技能检视台底下那一行：上一次施放的结果，说成一句话 */
export function lastSkillLine(name: string, stage: 'start' | 'complete' | 'aborted'): string {
  if (stage === 'start') return `正在施放：${name}`;
  if (stage === 'complete') return `刚放完：${name}`;
  return `${name}被打断了`;
}
