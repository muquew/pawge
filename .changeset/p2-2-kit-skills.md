---
'@pawge/kit-skills': minor
'@pawge/pet-dummy-box': minor
'@pawge/contracts': minor
'@pawge/core': patch
'@pawge/testkit': patch
---

新增 @pawge/kit-skills：SkillRunner（五阶段可中止协程、就绪表、频率与静默时机、打扰配额排队、印记池）、材质反应表与动词过滤、降级阶梯、createModularPet；dummy-box 改为经 createModularPet 组装；契约补全 G13（emitState.skillEvent，内核据此发出 skill 事件）；技能一致性套件加入种子随机的毫秒级中止时刻。
