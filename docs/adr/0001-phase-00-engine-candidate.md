# ADR 0001 — 首个场景的引擎候选

状态：Proposed，等待 Phase 0 负责人审阅与运行形态对照。

采用离散事件 + 显式状态转换作为首个候选。真实 Kind、版本化源码和原始 trace 用于模型语义验收。领域模型必须从可控输入重算状态，产出有版本的事件、快照及因果引用。

候选主运行形态是静态分发的浏览器 Worker，以 Go/WASM 先验证，同一语义用例对照 TypeScript Worker 后再决定。阶段内 Node 的 Go/WASM 与原生 CLI 等价只作为可执行性证据。浏览器冷启动、Safari 兼容、Worker 消息/取消、性能感受仍需候选验证。保留 CLI 的证据复验能力，正式版可以废弃原型。

[统一比较维度](../phase-00/architecture-options.md) · [判定和前置事项](../phase-00/phase-00-verdict.md)
