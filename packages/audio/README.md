# @pawge/audio

> Procedural sound for Pawge pets: one lazy AudioContext, nine synthesized recipes, no audio files.

Every sound is synthesized: no files, no requests. One lazily created `AudioContext`, nine recipes, global volume and polyphony limits, four layers of muting etiquette and a per-pet voice.

Most sites only need [`@pawge/sdk`](https://github.com/muquew/pawge/tree/main/packages/sdk), which bundles this package for you. Install this one directly when you assemble your own runtime or write a pet.

## Install

```sh
npm install @pawge/audio
```

## Learn more

- [Pawge](https://github.com/muquew/pawge#readme)

## 设计细节（中文）

零外链程序化微音效总线（蓝图 6.3）。只依赖 `@pawge/contracts`；组装根以 `createSynthAudio()` 实现 `PawgeRuntimeModules.createAudio`，内核按槽位分发 `AudioBus`。

```ts
const audio = createSynthAudio();
audio.setSignals({ muted, pageVisible, reducedMotion, mediaPlaying }); // 内核每次信号变化时同步
audio.busFor(slotId).playPreset('chirp', { pitch: 1.25, brightness: 0.8 }); // 宠物音色
await audio.dispose(); // 全量卸载：close() 归还系统音频线程
```

### 生命周期

- 唯一的 `AudioContext` 只在两件事同时成立时创建：页面已获用户手势激活（`navigator.userActivation.hasBeenActive`，旧浏览器用一次性被动监听补足），且此刻确实要发声（未静音）。之后所有槽位共享它。
- 默认静音：收到第一次 `setSignals` 之前一律不发声。
- 四重静音：`muted`、页面不可见、`prefers-reduced-motion`、宿主正在播放音视频，任一成立即 `effectiveSilent`。转入静音时当帧淡出所有在响的声音（15ms）并挂起上下文，恢复时再继续。
- 环境不支持 Web Audio 时静默降级，只尝试一次。

### 声音设计

九个配方全部由振荡器与噪声源实时合成（`step` `hop` `land` `pop` `chirp` `purr` `rustle` `tongue` `stamp`），配方、时长与默认音量按蓝图表格实现。

| 约束 | 实现 |
| --- | --- |
| 峰值 ≤ -18 dBFS | 主输出链：主增益 → 压缩器 → 软削波天花板 `C·tanh(x/C)`，任何叠加都不会越过 |
| 同时至多 4 个 | 多出的请求直接丢弃 |
| 同一音效间隔 ≥ 60ms | 跨槽位共享 |
| 单个音效 ≤ 400ms | `playTone` 也钳到 400ms；`purr` 例外：抚摸期间续长，单次至多 2s |
| ±4% 音高抖动 | 每次触发随机 |
| 宠物音色 | `pitch` 缩放振荡频率与噪声滤波中心，`brightness` 缩放滤波截止频率。书签精灵 1.0 / 1.2，变色龙 1.25 / 0.8，牧羊犬 0.72 / 0.4，灰盒 1.0 / 1.0 |

`tongue` 在同一槽位上交替伸出与收回（收舌反向下滑）。

### 测试

`test/audio.test.ts` 用 `OfflineAudioContext` 顶替唯一上下文，逐样本断言每个配方的峰值与时长、四声满音量叠加不破天花板、抖动与音色的频率变化、呼噜续长封顶；另有复音、重触发间隔、静音真值表、惰性创建、静音挂起与 `close()` 的用例。

## License

[Apache-2.0](https://github.com/muquew/pawge/blob/main/LICENSE)
