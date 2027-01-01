// @vitest-environment node
import { createBookmark as create } from '@pawge/pet-bookmark';
import { createChameleon as peer } from '@pawge/pet-chameleon';
import { describeBehaviourConformance } from '@pawge/testkit';

/** 书签精灵和变色龙同在一页，挨个状态、挨个状况走一遍：不能有说不通的举动 */
describeBehaviourConformance('bookmark', { create, peer });
