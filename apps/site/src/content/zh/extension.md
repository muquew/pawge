## 权限逐项说明

| 权限 | 用来做什么 |
| --- | --- |
| `storage` | 保存你的设置、按站点规则和宠物记忆，都只在本机 |
| `scripting` | 把一个很小的引导脚本放进你允许的网页；完整运行时只在宠物所在的那一个标签页加载 |
| `activeTab` | 你在控制台里点“叫它到这一页”时，临时进入当前标签页 |
| 访问所有网站（可选） | 只有你点“在所有网站启用”并在浏览器的确认框里同意后才会申请；随时可以在浏览器的扩展设置里收回 |

扩展**不**申请 `tabs`、`history`、`cookies`、`webRequest`、`clipboardRead`，不含远程代码，也不联网。

## 控制台

<figure class="shot">
  <picture>
    <source srcset="/images/extension-popup-dark.png" media="(prefers-color-scheme: dark)" />
    <img src="/images/extension-popup.png" alt="Pawge 扩展控制台：顶部是宠物当前状态，下面是两只宠物的立绘卡片、静音与活跃度、以及这个网站的开关" width="360" height="780" loading="lazy" />
  </picture>
  <figcaption>控制台：宠物在哪儿、谁在场、这个网站怎么待它，一眼看完。</figcaption>
</figure>

点工具栏图标打开控制台：换宠物和画法、静音、按站点关闭、导出或清零记忆。

## 按站点规则

可以按域名关闭宠物、降低效果深度或静音。网站自己的 `<meta name="pawge" content="off">` 同时生效，取更保守的一方。规则只包含你亲手添加的主机名。

## 与站长宠物共存

- **站长优先**：网页已经用 Pawge SDK 放了宠物时，无论谁先到，扩展都在这一页让位。
- **子框架不重复**：扩展只进入顶层页面，`<iframe>` 里不会出现第二只。
- **一次只在一处**：宠物同一时刻只在一个标签页，你切换标签页后约 3 秒它会跟过来。
