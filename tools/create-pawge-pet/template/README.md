# __PET_NAME__

一只 [Pawge](https://github.com/muquew/pawge) 宠物，由 `create-pawge-pet` 生成。

```sh
npm install
npm test          # @pawge/testkit 一致性套件
npm run studio    # 在 Pet Studio 里看它：试验场、技能检视台、混沌注入器
npm run build     # 输出 dist/
```

## 从灰盒起步

| 文件 | 是什么 | 下一步 |
| --- | --- | --- |
| `src/character.ts` | 角色规格（身高、色板、姿态与表情词表、美术方案）与性格五维 | 定下你的角色 |
| `src/gray/` | 灰盒躯体与渲染管线：一个会摆姿态的圆角盒子 | 换成 `@pawge/kit-render-2d` 或 `@pawge/kit-render-3d` 的躯体后端 |
| `src/pet.ts` | 组装：灰盒躯体 + `kit-motion` 运动 + `kit-brain` 大脑 + 技能 | 按需替换任一插拔件 |
| `src/skills.ts` | 一个示例技能（踩一踩） | 写你的招牌技能 |
| `src/locales.ts` | 词典，所有语言的键必须一致 | 写台词 |

每换一层都跑一次 `npm test`：一致性套件会告诉你哪里还没接好。

## 给站长用

```ts
import { createPawge } from '@pawge/sdk';
import { __PET_FACTORY__ } from '__PACKAGE_NAME__';

const pawge = createPawge({ pet: __PET_FACTORY__() });
await pawge.mount();
```
