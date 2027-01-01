// @vitest-environment node
import { createBookmark as peer } from '@pawge/pet-bookmark';
import { createSheepdogFrom, loadSheepdogModel } from '@pawge/pet-sheepdog';
import { describeBehaviourConformance } from '@pawge/testkit';
import { thinned } from '../../../pets/sheepdog/test/thinned.js';

/** 看的是它去哪儿、做什么，不是它画成什么样（那归 pets/sheepdog/test）：整副身子要一帧一帧算上百万遍，光算它就要十几分钟 */
const model = thinned(await loadSheepdogModel());

/** 牧羊犬和书签精灵同在一页，挨个状态、挨个状况走一遍：不能有说不通的举动 */
describeBehaviourConformance('sheepdog', { create: () => createSheepdogFrom(model), peer, hides: false });
