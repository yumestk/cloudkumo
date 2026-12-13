# Phase 0 阶段判定

**CONDITIONAL CONTINUE** · 2026-12-13 · 项目负责人审阅点

在 macOS ARM64 上完成了真实 Kind v0.31.0 / Kubernetes v1.35.0 三轮试验和独立 Go CLI Spike。正常、故障、恢复的稳态投影一致，技术上有条件以一个场景交付端到端产品。相邻工具已经覆盖首场景的部分或全部题目，差异化与教学有效性仍需用户证据。Go/WASM 的相同轨迹在 Node 跑通，实际浏览器运行选择还需对照。

## 按验收条件复查

| 检查项 | 审阅结论 |
| --- | --- |
| 产品差异化 | 可检验假设。已有 k8wiz 同题、可视化沙箱与 Traffic Lab 的即时路由实验。真正的验证目标是同题情况下，学习者能否借助因果步骤和 Kind 证据独立作出更准确的预测或说明。证据见[生态研究](landscape-research.md) |
| MVP 范围 | 通过范围复查。单应用 Pod + 单 Service，基准中的 observer 仅用于采样。正常、短故障、持续故障与恢复共用模型和控件。见 [MVP](mvp-scope.md) |
| 质量属性 | 有可操作判据。CLI 确定性、输出因果和基准首场景已验，教师/学习者验证、浏览器易用性与交互开销待验。见[质量属性](quality-attributes.md) |
| 关键架构决策 | 离散事件 + 显式状态转换获 Spike 支持。浏览器 Worker 的运行形态是候选，Go/WASM 与 TS 的浏览器对照待做。见[架构比较](architecture-options.md) |
| 模拟引擎可行性 | 通过单模型验证。5 组 Go 测试，go vet、原生重放、Node WASM 与原生逐字节一致。见 [Spike](spike-evaluation.md) |
| 模型可信度 | 三轮 Kind 使用固定源码和环境，并从原始 API 对象、HTTP 与 Events 校验各稳态。采样时差不代表组件精确传播延迟。短故障仅有模型和源码证据。见[真实基准](real-system-baseline.md) |
| 真实与模拟差异 | 已把观测、模型假设和模拟输出标注，给出默认选择器、非终止端点、探针相位和已有连接的边界。见[语义](simulation-semantics.md) |
| 风险及未知 | 产品重合、教学反馈、浏览器选择、版本外推、数据面与日志规模有具体退出条件。见[风险](risks-and-limitations.md) |
| 避免过度设计 | Go 标准库、一个时间队列、一个显式场景、独立 CLI。完整 Kubernetes、插件系统、正式 Web、账号及云部署均不属于已完成范围 |
| 下一阶段端到端 | 固定拓扑和一节 Readiness 课可以完整串起用户预测、暂停单步、故障与恢复、因果导航、真实证据和导出重放。见[交互低保真](interaction-design.md) |

这是按交付证据做的内部审阅，尚无外部学习者或团队审查。Phase 0 交付后停在此处。

## 进入正式 Phase 1 的前置事项

1. 负责人审阅本报告，确认只做首个 Readiness 场景，并确认差异化假设值得验证。
2. 正式开发前用低保真或一次性可点击验证稿做目标用户试点，建议至少 3 名，含 k8wiz 同题对照。逐人保留预测、错误原因及迁移题证据。重复核心误解需要先改动交互并重测；若可解释性价值无法观察，调整为更具体的教学目标或暂缓。
3. 用同一个 scenario JSON 和状态投影，对比 Go/WASM Worker 与 TS Worker，至少实测 macOS ARM64 的目标 Chrome、Safari。记录设备/版本、冷启动到首事件、消息与暂停行为。通过后用证据更新 [ADR](../adr/0001-phase-00-engine-candidate.md)，选一个正式实现。两者都不能使首场景顺畅运行时先调整运行形态。

## Phase 1 候选与退出标准

| 顺序 | 候选任务 | 最小验收 |
| --- | --- | --- |
| 1 | 定义场景和命令、状态、日志精简契约 | JSON 有 schema/model 版本、种子、有限参数及输入顺序。阈值、默认值与不支持行为可读；无效配置有验证反馈 |
| 2 | 构建单场景引擎和固定页面 | 两个参数、一个故障、一个恢复动作；稳定状态满足 Kind 投影；播放/暂停/单步/重置可用，插入事件后重新播放轨迹一致 |
| 3 | 因果导航与结果显示 | 失败请求可沿路由 → EndpointSlice → Pod Ready → 探针 → 输入动作回溯；相应状态各有独立可读标记，展示可选端点数 |
| 4 | 可移植重放与真实证据入口 | 导出后在干净浏览器重载重放同一模型，所得投影可比较；真实数据、模拟假设、版本和现场时间在页面可辨识 |
| 5 | 端到端验收与复测 | 目标 Chrome、Safari 的无集群全流程通过。用从干净环境打开到完成实验的数据复核易用性；参与者独立解释 Running/Ready/流量和阈值，并完成改参数的迁移题 |

## 交付索引

| 任务 | 资料 |
| --- | --- |
| A 同类调研 | [生态](landscape-research.md) · [产品发现](product-discovery.md) |
| B 需求与范围 | [需求池](requirements.md) · [质量属性](quality-attributes.md) · [MVP](mvp-scope.md) |
| C 架构 | [方案比较](architecture-options.md) · [语义定义](simulation-semantics.md) · [候选 ADR](../adr/0001-phase-00-engine-candidate.md) |
| D Kubernetes 实验 | [基准与原始证据导航](real-system-baseline.md) · [运行脚本](../../experiments/readiness/run.sh) |
| E 模拟 Spike | [Spike 验证](spike-evaluation.md) · [原型代码](../../spikes/readiness/main.go) · [语义对照](../../evidence/phase-00/readiness/semantic-comparison.log) |
| F 交互 | [流程、信息架构及线框](interaction-design.md) |
