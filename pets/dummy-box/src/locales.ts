/** 灰盒词典：只覆盖它会说的话；所有语言的键集合必须一致（蓝图 7.5） */
export const LOCALES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  en: {
    'pet.name': 'Grey box',
    'variant.box': 'Grey box',
    'line.hello.first': "Hi! I'm a test box.",
    'line.wake': 'Box online.',
    'line.sleep': 'Box sleeping.',
    'line.thrown.dizzy': 'Box spinning...',
    'line.privacy.cover': "I'm not looking.",
  },
  zh: {
    'pet.name': '灰盒',
    'variant.box': '灰盒',
    'line.hello.first': '你好，我是测试用的盒子。',
    'line.wake': '盒子上线。',
    'line.sleep': '盒子休眠。',
    'line.thrown.dizzy': '盒子在转……',
    'line.privacy.cover': '我不看。',
  },
};
