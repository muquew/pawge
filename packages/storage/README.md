# @pawge/storage

> Versioned memory and cross-tab roaming for Pawge: IndexedDB, localStorage or memory, with Web Locks presence.

Versioned envelopes over IndexedDB, localStorage or memory, with compare-and-write merges, migrations and validated import; plus Web Locks presence so one pet roams between tabs instead of appearing in each.

Most sites only need [`@pawge/sdk`](https://github.com/muquew/pawge/tree/next/packages/sdk), which bundles this package for you. Install this one directly when you assemble your own runtime or write a pet.

## Install

```sh
npm install @pawge/storage
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## 设计细节（中文）

存储与漫游域（蓝图 6.1、6.2）。只依赖 `@pawge/contracts`；SDK 组装根经 `PawgeRuntimeModules` 注入，内核与宠物都只看见契约。

### 存储

```ts
const backend = createStorageBackend('auto', storageNamespace, { onFallback: (kind) => emit('ERR_STORAGE_FALLBACK', kind) });
const memory = createStorage(backend, { canWriteState: () => presence?.isPrimaryActive ?? true }).scoped(petId, schemaVersion, migrateMemory);
```

| 部分 | 要点 |
| --- | --- |
| 三后端 | `IndexedDbBackend`（库 `pawge`、仓 `envelopes`，比较写入在同一个 readwrite 事务里完成）、`LocalStorageBackend`（JSON 信封）、`MemoryBackend`；`auto` 依次尝试 IndexedDB → localStorage（写探针确认可用）→ 内存。IndexedDB 首次打开失败时自动退到 localStorage，并经 `onFallback` 通知 |
| 命名空间 | `withNamespace` 把物理键前缀成 `<ns>/<key>`，对应站长的 `storageNamespace`，同源多站点互不干扰 |
| 信封与键 | 状态 `pawge:v1:<petId>:state`，条目 `pawge:v1:<petId>:item:<key>`；信封带 `schemaVersion` 与修订号 |
| 比较写入与合并 | 写入一律带期望修订号；冲突时重读、合并后重试（至多 6 次）。合并逐字段递归：以 `count` / `counts` / `total` / `visits` / `times` 结尾的计数字段取较大值，其余取本次写入 |
| 迁移 | 读到低版本信封时经 `migrate` 升级并比较写回；迁移失败保留原文并拒绝后续写入，不丢记忆。读到高于当前版本的记忆时只读不写 |
| 重置防回写 | `clear()` 写入一条空载荷的墓碑；其他标签页里仍在运行的旧实例此后的写入被拒，不会把旧记忆写回来 |
| 多标签写入 | `canWriteState` 为假（非主权页）时 `writeState` 静默跳过；条目（访客偏好、引导状态）不受限制 |
| 载荷校验 | 只接受 null、有限数值、布尔、≤ 64 字符的字符串、数组与普通对象；嵌套 ≤ 8 层、单层 ≤ 4096 项，拒绝 `__proto__` / `constructor` / `prototype` |
| 导入导出 | 格式 `pawge-memory` v1。导入依次校验：整包 ≤ 256 KB、JSON 可解析、载荷规则、键集合精确匹配、格式与版本、`petId` 一致、`schemaVersion` 不高于当前；任何一条不合规整包拒收、原记忆不变。合规后先迁移，再写条目、删多余条目、最后写状态 |

### 漫游

```ts
const presence = createWebPresence(presenceMode, { namespace: storageNamespace });
```

`WebLocksPresenceAdapter`：

- 可见的标签页都在 `navigator.locks` 队列里排队。主权页被关闭或崩溃时浏览器立即释放锁，队首标签页随即接管（e2e 实测 < 50ms）。
- 主权只随“获得焦点”移动，或经 `requestPrimary()`（菜单“叫它过来”）。两次请求至少间隔 3s。主权页让宠物从朝向请求方的边缘走出，把交接包定向发给请求方后释放锁。排在前面的其他标签页拿到锁后发现交接包不是给自己的，会立刻让出。
- 主权页隐藏超过 1s 主动释放；隐藏的标签页不排队。
- 往返缓存友好：不注册 `unload` / `beforeunload`；`pagehide` 时取消排队、释放锁、关闭频道；`pageshow.persisted` 时恢复。
- 交接包在发出与收到时都逐只重建字段，畸形的单只丢弃，不连累同行小队。
- 环境不支持 Web Locks（非安全上下文、旧浏览器）时按独立实例处理。

同一标签页内整页跳转的接力用 `writeSessionRelay` / `takeSessionRelay`：`sessionStorage` 记录 10s 有效、读后即删、逐字段钳制。

### 测试

- `test/backends.test.ts`、`test/scoped.test.ts`：`describeStorageBackendConformance` 与各后端的作用域记忆用例（并发合并、重置防回写、迁移、十种畸形导入）。
- `test/presence.test.ts`：`describePresenceConformance` 加多实例主权用例（同页多个“标签页”替身共用真实的锁与频道）。
- `e2e/presence.spec.ts`：Playwright 真实多标签页。关闭或崩溃主权页后的接管延迟、定向移交、往返缓存资格、IndexedDB 跨标签页共享。

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/next/LICENSE)
