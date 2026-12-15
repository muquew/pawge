# Pawge

一只真正生活在网页里、能与页面元素深度互动的数字小生命。
A small digital creature that lives on your web page and plays with what it finds there.

> 本分支 `next` 正在按蓝图从零搭建 1.0，尚未发布。
> This `next` branch is being built from scratch toward 1.0 and is not released yet.

- 规范 / Spec：[`docs/BLUEPRINT_0_TO_1.md`](docs/BLUEPRINT_0_TO_1.md)
- 实施计划 / Plan：[`docs/IMPLEMENTATION_PLAN.md`](docs/IMPLEMENTATION_PLAN.md)

## 开发 / Development

需要 Node 22 与 pnpm 10（`corepack enable`）。

```sh
pnpm install
pnpm check   # 类型、Lint、Lint 禁令夹具、依赖图、单元测试、构建
```

## 许可 / License

Apache-2.0
