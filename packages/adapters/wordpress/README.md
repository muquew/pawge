# Pawge WordPress 插件 (`packages/adapters/wordpress/`)

零代码、零外部请求的 WordPress 官方薄壳适配插件。内置仓储构建产出的 `pawge.min.js` 与默认书签精灵宠物包，激活即可全站运行，停用即彻底无痕。

## 下载安装

从 [GitHub Releases](https://github.com/muquew/pawge/releases) 下载
`pawge-wordpress-<版本>.zip`，在 WordPress 后台「插件 → 安装插件 →
上传插件」上传启用即可。本插件以 Apache-2.0 开源（与 GPLv3 兼容），
目前手动上传是官方分发方式，尚未上架 wordpress.org 目录。

## 构建产物

在仓库根目录执行：

```bash
npm run build
```

生成目录与可分发压缩包：

- `packages/adapters/wordpress/dist/pawge/`（标准 WordPress 插件目录）
- `packages/adapters/wordpress/dist/pawge.zip`（可直接上传至 WordPress 后台「插件 → 安装插件 → 上传插件」）

## 包含特性

- **零外部请求**：`pawge.min.js` 与 `bookmark.petpack.json` 全部随插件本地打包。
- **原生后台设置（设置 → Pawge）**：支持全站开关、默认/自定义宠物包 URL、自主生活开关、出生位置与展示尺寸；所有读写通过 WordPress Options API 与 `sanitize_callback` 严格校验及转义。
- **永久纪律项**：敏感输入禁区（密码/支付/验证码）避让、打字让位与拖拽让位永久生效，不暴露关闭开关。
- **停用零残留**：停用插件后前台不再注入脚本或节点；删除插件时通过 `uninstall.php` 清理 `pawge_options`。
