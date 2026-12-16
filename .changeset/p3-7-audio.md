---
'@pawge/audio': minor
---

新增零外链程序化微音效总线：唯一 `AudioContext` 惰性创建（用户手势激活且需要发声时）与卸载时 `close()`、九个合成配方、-18 dBFS 天花板、4 复音、60ms 重触发间隔、±4% 音高抖动、四重静音（转入静音当帧淡出并挂起）、宠物音色（pitch / brightness）。
