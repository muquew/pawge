---
'@pawge/studio': patch
---

新增宣传短片布景 `film.html` 与渲染脚本 `scripts/render-film.mjs`：假时钟加固定随机种子逐帧推进真实宠物，镜头、字幕、片尾写在代码里，输出 1920 × 1080 MP4、README 循环动图与四张静帧；`render-promo.mjs` 的头图改用短片静帧并顺带重拍 Studio 截图。旧的录屏脚本 `record-demo.mjs` 与 `demo.html` 删除。
