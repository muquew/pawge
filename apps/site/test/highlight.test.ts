// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { highlight, kindOf, theme } from '../build/highlight.mjs';

/** 上了色的小段：文字 → class */
const kinds = (code: string, lang: string): Map<string, string | undefined> => new Map(highlight(code, lang).flatMap((group) => group.parts.map((p) => [p.text.trim(), p.kind] as const)));

describe('代码块的颜色', () => {
  it('一个字都不多、不少，换行也在', () => {
    for (const [lang, code] of [
      ['html', '<script src="https://a.b/c.js" data-pets="x,y" async></script>\n'],
      ['tsx', "import { Pawge } from '@pawge/sdk/react';\n\nexport default () => <Pawge pets={['x']} />;"],
      ['vue', '<script setup lang="ts">\nconst n = 1;\n</script>\n\n<template><Pawge :pets="[]" /></template>'],
      ['svelte', "<script>\n  import a from 'a';\n</script>\n<Pawge pets={['x']} />"],
    ] as const) {
      expect(highlight(code, lang).flatMap((g) => g.parts.map((p) => p.text)).join(''), lang).toBe(code);
    }
  });
  it('标签、属性、字符串、关键字各是各的颜色', () => {
    const html = kinds('<script src="a.js" async></script>', 'html');
    expect(html.get('script')).toBe('t-tag');
    expect(html.get('src')).toBe('t-attr');
    expect([...html].find(([text]) => text.includes('a.js'))?.[1]).toBe('t-string');
    expect(kinds("import { a } from 'a';", 'typescript').get('import')).toBe('t-word');
  });
  it('data-…="…" 换行时不从连字符那里拆开', () => {
    const whole = highlight('<script data-storage-namespace="shop" src="a.js"></script>', 'html').filter((g) => g.whole);
    expect(whole.map((g) => g.parts.map((p) => p.text).join(''))).toEqual(['data-storage-namespace="shop"']);
  });
  it('主题里的颜色只是记号：每一个都换得成 class', () => {
    // 没写 scope 的那条是普通的字，Shiki 自己补的
    for (const { scope, settings } of theme.settings ?? []) if (scope) expect(kindOf(settings.foreground), String(scope)).toMatch(/^t-/);
    expect(kindOf('#ffffff')).toBeUndefined();
  });
});
