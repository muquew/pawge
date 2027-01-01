# Pawge 浏览器扩展（MV3）

> To use the extension, [download it and follow the steps](https://muquew.github.io/pawge/en/install/#browser). This page is for developers.
>
> 只想用扩展的话，去[官网下载，照着步骤装](https://muquew.github.io/pawge/zh/install/#browser)。这一页写给开发者。

访客自己的宠物：住在你浏览的网页上，跟着你在不同网站的标签页之间走动（蓝图 7.6、7.7）。

## 构建

```sh
pnpm --filter @pawge/extension build
```

产物：

| 目录 | 浏览器 | 安装方式 |
| --- | --- | --- |
| `dist/chromium` | Chrome、Edge 等 Chromium 内核 | 打开 `chrome://extensions`，开启“开发者模式”，点“加载未打包的扩展程序”（Edge 里叫“加载解压缩的扩展”），选这个目录 |
| `dist/firefox` | Firefox 142+ | 打开 `about:debugging#/runtime/this-firefox`，点“临时载入附加组件”，选目录里的 `manifest.json` |
| `dist/safari` | Safari 16.4+ | 在 macOS 上运行 `pnpm --filter @pawge/extension safari:wrap` 生成 Xcode 工程（`dist/safari-xcode`），用 Xcode 运行后在 Safari 设置里启用 |

## 权限

只申请 `storage`、`scripting`、`activeTab`。默认只在你点 Popup 里的“叫它到这一页”时进入当前页面；
打开“在所有网站出现”并同意后才请求访问全部网站。扩展不读标签页的地址与标题，不联网，不含远程代码。

## 测试

```sh
pnpm --filter @pawge/extension e2e
```

依次：构建（含只供测试的 `dist/chromium-e2e`）、Firefox `web-ext lint` 冒烟、Playwright 加载 Chromium 扩展的端到端用例。

## 谢谢

牧羊犬的模型和动作改自 Blender Studio 的游戏 DOGWALK：(CC) Blender Foundation | [studio.blender.org](https://studio.blender.org)，[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)（[改了什么](../../pets/sheepdog/art/CREDITS.md)）。
