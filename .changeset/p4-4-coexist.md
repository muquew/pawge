---
"@pawge/stage": patch
"@pawge/core": patch
"@pawge/contracts": patch
---

P4.4：舞台 WebGL 画布池（换皮复用上下文，销毁时撤掉监听并交还上下文）；分配 webgl2 画布时立即取上下文，拿不到即以 ERR_SURFACE_UNAVAILABLE 失败，
内核换皮按旧方案重建、加载新宠按挂载失败处理，不再出现“切换成功但躯体空白”。
