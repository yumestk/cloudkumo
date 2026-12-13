# Phase 1A 证据

- [Chrome 基准](chrome-benchmark.json) 和 [Safari 基准](safari-benchmark.json) 保留每次测量、运行向量、三个探针序列投影和原型冒烟结果。[汇总](benchmark-summary.json) 从原始报告和实际构建尺寸计算。
- [Chrome 完整交互](chrome-ui.json)、[桌面截图](chrome-prototype.png) 与 [窄屏截图](chrome-mobile.png) 来自实际 Chrome。Safari 基准来自本机 Safari 页面。保留 [未接受的协调回归向量报告](chrome-rejected-fixture.json)；修复前后的判定见 [验收](../../docs/phase-01a/acceptance-report.md)。
- [Kind 原始目录](kind/) 保留探针 HTTP 状态、Pods/EndpointSlice/Events watch、请求结果、环境与清理日志，另有 [独立投影核对](kind/semantic-comparison.json)。归档只替换 [环境日志](kind/environment.log) 的本机临时路径前缀，原件留在 Git 忽略目录，集群配置未纳入。
- [文件完整性](SHA256SUMS) 可在本目录运行 `shasum -a 256 -c SHA256SUMS` 校验。

复现入口见 [Phase 1A 审阅索引](../../docs/phase-01a/README.md)。
