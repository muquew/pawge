import { createSnapshot, platform } from '@pawge/testkit';
import { describe, expect, it } from 'vitest';
import { ExploreMemory, scorePlatforms } from '../src/index.js';

const PERSONALITY = { curious: 0.5, playful: 0.5, studious: 0.5, social: 0.5, shy: 0.5 } as const;

describe('scorePlatforms', () => {
  it('站上去身子会挡住上面的标题、按钮或字的台面不选；挡不到的照常选', () => {
    const snapshot = createSnapshot({
      viewport: { width: 1000, height: 800 },
      platforms: [
        platform('title', { x: 100, y: 300, width: 200, height: 28 }, { semantic: 'heading' }),
        platform('under-title', { x: 100, y: 340, width: 200, height: 60 }),
        platform('button', { x: 500, y: 300, width: 90, height: 40 }, { semantic: 'control' }),
        platform('under-button', { x: 480, y: 350, width: 160, height: 60 }),
        platform('card', { x: 700, y: 500, width: 200, height: 100 }),
        // 没有外框的一段字（两侧不能爬），下一段紧挨着它
        platform('line', { x: 100, y: 600, width: 300, height: 24 }, { climbLeft: false, climbRight: false }),
        platform('under-line', { x: 150, y: 640, width: 200, height: 24 }, { climbLeft: false, climbRight: false }),
        // 视口底边的地面，正好压着页脚小字
        platform('ground', { x: 0, y: 800, width: 1000, height: 0 }, { semantic: 'edge', walkableSegments: [[400, 600]] }),
        platform('fine-print', { x: 420, y: 770, width: 200, height: 18 }, { climbLeft: false, climbRight: false }),
      ],
    });
    const out = scorePlatforms(snapshot, new ExploreMemory(), {
      personality: PERSONALITY,
      favoriteSemantic: null,
      interests: {},
      here: { x: 500, y: 700 },
      anchorId: null,
      bodyRect: (x, y) => ({ x: x - 20, y: y - 72, width: 40, height: 72 }),
    });
    const ids = out.map((o) => String(o.platform.id).replace(/^e:/, ''));
    expect(ids).toContain('card');
    expect(ids).toContain('title');
    expect(ids).not.toContain('under-title');
    expect(ids).not.toContain('under-button');
    expect(ids).toContain('line');
    expect(ids).not.toContain('under-line');
    expect(ids).not.toContain('ground');
  });
});
