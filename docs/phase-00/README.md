# Phase 0 审阅索引

CloudKumo 的探索与可行性研究已归档，当前暂停在项目负责人审阅点。阶段判定为 **CONDITIONAL CONTINUE**。Phase 1 尚未启动。

## 推荐阅读顺序

| 顺序 | 文档 | 审阅用途 |
| --- | --- | --- |
| 1 | [阶段判定](phase-00-verdict.md) | 查看证据、进入正式开发的前置事项和 Phase 1 候选验收标准 |
| 2 | [产品探索](product-discovery.md) · [生态调研](landscape-research.md) | 确认谁需要该工具、已有工具覆盖到哪里、差异化如何验证 |
| 3 | [候选需求](requirements.md) · [MVP 范围](mvp-scope.md) · [质量属性](quality-attributes.md) | 确认首场景、范围边界和可操作验收方法 |
| 4 | [架构候选](architecture-options.md) · [首场景语义](simulation-semantics.md) · [候选 ADR](../adr/0001-phase-00-engine-candidate.md) | 区分原型的已验证设计、模型简化与待决定的正式架构 |
| 5 | [真实 Kubernetes 基准](real-system-baseline.md) · [Spike 验证](spike-evaluation.md) | 核对三轮实验、两次失败记录、原始观测及可重放结果 |
| 6 | [交互低保真设计](interaction-design.md) · [风险与限制](risks-and-limitations.md) | 审阅教学流程、待验证假设和后续风险 |

## 架构状态

- **Phase 0 已采用且验证。** Kind 作为独立的真实系统基准。Go CLI Spike 用离散事件和显式状态转换实现首场景，并验证了该模型的稳态及确定性重放。有效范围是固定的单 Pod Readiness 场景。
- **正式架构候选。** 离散事件配合显式状态转换是推荐方向。浏览器 Worker 是候选运行形态，Go/WASM 和 TypeScript 均待实际浏览器对照。ADR 保持 Proposed。

## 证据与复现入口

- 真实系统：[运行脚本](../../experiments/readiness/run.sh) · [应用清单](../../experiments/readiness/workload.yaml) · [三轮原始观测](../../evidence/phase-00/readiness/run-03/) · [首次镜像导入失败](../../evidence/phase-00/readiness/run-01/environment.log) · [第二次采集失败](../../evidence/phase-00/readiness/run-02/environment.log)
- 模拟：[Spike 源码](../../spikes/readiness/main.go) · [测试](../../spikes/readiness/main_test.go) · [场景输入](../../spikes/readiness/scenario.json) · [模拟输出](../../evidence/phase-00/spike/scenario-output.json) · [验证日志](../../evidence/phase-00/spike/verification.log)
- 对照与完整性：[语义对照脚本](../../experiments/readiness/compare.py) · [语义对照结果](../../evidence/phase-00/readiness/semantic-comparison.log) · [证据归档说明](../../evidence/phase-00/README.md) · [SHA-256 清单](../../evidence/phase-00/SHA256SUMS)
