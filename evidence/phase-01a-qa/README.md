# Phase 1A QA 原始证据

- [模型修复前断言](model-before-fix.log) · [终点修复前对比](terminal-before-fix.json) · [浏览器修复前复现](browser-before-fix.json)
- [独立模型测试与固定种子](model-results.json)
- [Chrome 原始 QA、逐批基准及内存样本](chrome-results.json) · [原生 Safari QA](safari-results.json)
- [性能统计摘要](performance-summary.json) · [干净快照构建日志](build-results.log)
- [SHA-256 校验](SHA256SUMS)

在本目录运行 shasum -a 256 -c SHA256SUMS 可验证采样文件。原始 Chrome 计时保留各批次数据；Safari 测试由实际本机浏览器执行。证据中模型失败日志仅替换本机工作区路径前缀。复现步骤见 [QA 审阅索引](../../docs/phase-01a-qa/README.md)。
