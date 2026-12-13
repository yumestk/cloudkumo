# ADR 0002 — 首个教学场景的浏览器运行形态

**Accepted · 2026-12-13 · 项目负责人已批准运行架构。** 保留 [ADR 0001](0001-phase-00-engine-candidate.md) 的原始候选记录。

批准 TypeScript + Dedicated Web Worker 作为唯一正式模拟引擎的运行架构。沿用离散事件、显式状态转换、可验证因果与配置重放契约。Kind 独立基准和教学边界继续作为语义验收依据。Phase 1A 的 Go/WASM 保留为对照 Spike。批准范围仅为运行架构。Phase 1B 的开工和产品发布须单独获得负责人批准；人工学习体验仍待验收。

依据按优先级排列：

1. Chrome 与 Safari 实测中，两候选的状态、事件、种子和因果引用一致。真实 Kind 的补充响应序列和独立预期吻合。
2. 两候选均在两款目标浏览器通过 Worker 测试和原型冒烟。完整交互流在 Chrome 通过。两者均可返回同一粒度的解释和观测数据。
3. 对该负载，TypeScript 新建 Worker 到首条事件更快。TS Worker 和 UI 共用类型及源调试，交付可采用静态 JS，减少 Go、WASM 编译、工具链配套以及跨边界 JSON 转换。
4. Go/WASM 的价值在复用并保留 Go 模型规则。当前约 1.24 MB 的候选 gzip 资产、额外初始化及调试边界未带来正确性或交互上的可测收益。未来若出现原生复用契约或明确的模型性能缺口，可另立 ADR 重新比较。

[浏览器实测](../phase-01a/runtime-comparison.md) · [基准方法](../phase-01a/benchmark-methodology.md) · [状态语义对照](../phase-01a/additional-real-baseline.md)
