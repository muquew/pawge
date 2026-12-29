import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeOldAddresses } from '../build/old-addresses.mjs';

describe('旧地址的跳转页', () => {
  it('旧站首页与预览的每一页都带到现在的位置，404 与站点自己的页面不动', async () => {
    const dist = await mkdtemp(join(tmpdir(), 'pawge-site-'));
    try {
      for (const f of ['index.html', '404.html', 'zh/index.html', 'zh/docs/reference/index.html']) {
        await mkdir(dirname(join(dist, f)), { recursive: true });
        await writeFile(join(dist, f), f);
      }
      const first = await writeOldAddresses(dist);
      expect(first.sort()).toEqual(['apps/site/index.html', 'next/index.html', 'next/zh/docs/reference/index.html', 'next/zh/index.html']);
      // 再跑一遍也不会给跳转页自己再套一层
      expect((await writeOldAddresses(dist)).sort()).toEqual(first);

      const base = 'https://example.test/pawge/';
      const target = async (from: string): Promise<string | undefined> => {
        const html = await readFile(join(dist, from, 'index.html'), 'utf8');
        const [, to] = /<a href="([^"]*)"/.exec(html) ?? [];
        expect(html).toContain(`content="0; url=${to ?? ''}"`);
        const [, script] = /<script src="([^"]*)"/.exec(html) ?? [];
        expect(new URL(script ?? '', base + from).href).toBe(`${base}old-address.js`);
        return new URL(to ?? '', base + from).href;
      };
      expect(await target('apps/site/')).toBe(base);
      expect(await target('next/')).toBe(base);
      expect(await target('next/zh/')).toBe(`${base}zh/`);
      expect(await target('next/zh/docs/reference/')).toBe(`${base}zh/docs/reference/`);
      expect(await readFile(join(dist, 'zh/index.html'), 'utf8')).toBe('zh/index.html');
    } finally {
      await rm(dist, { recursive: true, force: true });
    }
  });
});
