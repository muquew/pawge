/** 词典：所有语言的键集合必须一致；`pet.name` 是宠物的显示名 */
export const LOCALES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  en: {
    'pet.name': '__PET_NAME__',
    'variant.gray': 'Grey box',
    'line.hello.first': 'Hello!',
    'skill.hello-press.name': 'Hello stomp',
  },
  zh: {
    'pet.name': '__PET_NAME__',
    'variant.gray': '灰盒',
    'line.hello.first': '你好！',
    'skill.hello-press.name': '打招呼踩一踩',
  },
};
