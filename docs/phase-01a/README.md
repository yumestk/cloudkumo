# Phase 1A 审阅索引

Phase 0 审阅基线为 `5ae2b6f7581f0d52d72b6bfc17b86b95aded459e`。当前阶段完成了 Readiness 单场景交互原型、两个 Worker 候选的实际浏览器对照，以及真实 Kind 补证。判定为 **CONDITIONAL CONTINUE**。

## 启动与体验

需要 Node.js 20+、Go 1.27 和 Python 3。在仓库根目录执行：

```bash
npm --prefix prototypes/web-readiness ci && npm --prefix prototypes/web-readiness start
```

本地访问 [http://127.0.0.1:4173](http://127.0.0.1:4173)。默认 TypeScript Worker，可用 [Go/WASM 体验入口](http://127.0.0.1:4173/?engine=go) 对照。先做预测，再运行故障和恢复，选择失败采样追查原因。浏览器原型运行无需集群。

## 推荐阅读顺序

| 顺序 | 内容 |
| --- | --- |
| 1 | [阶段判定](phase-01a-verdict.md) · [候选 ADR](../adr/0002-phase-01a-runtime-recommendation.md) |
| 2 | [原型设计](prototype-design.md) · [原型评估](prototype-evaluation.md) · [浏览器实拍](../../evidence/phase-01a/chrome-prototype.png) |
| 3 | [运行契约](runtime-contract.md) · [浏览器对照](runtime-comparison.md) · [测量方法与复跑](benchmark-methodology.md) |
| 4 | [Kind 补证](additional-real-baseline.md) · [原始实验目录](../../evidence/phase-01a/kind/) |
| 5 | [验收与修复记录](acceptance-report.md) · [证据说明及校验](../../evidence/phase-01a/README.md) |
| 6 | [学习者首轮试点](learner-test-guide.md) · [参考答案，体验后阅读](learner-test-answers.md) |

[Phase 0 原始归档](../phase-00/README.md)
