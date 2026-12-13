# Phase 0 证据归档

| 路径 | 内容 |
| --- | --- |
| [readiness/run-01/](readiness/run-01/) | Kind 节点启动后，多平台 BusyBox 镜像导入失败与清理 |
| [readiness/run-02/](readiness/run-02/) | ARM64 镜像导入成功，采集器遇到空 EndpointSlice 字段后中止；保留已采到的对象流与清理记录 |
| [readiness/run-03/](readiness/run-03/) | 三轮真实 Kubernetes 实验，含对象快照、watch、Events、请求输出、采样时间与组件日志 |
| [readiness/semantic-comparison.log](readiness/semantic-comparison.log) | 从原始观测与模拟输出提取稳态投影的对照结果 |
| [spike/](spike/) | CLI 模拟原始 JSON、Go 测试与原生/Node WASM 重放验证记录 |

公开副本只在三份 `environment.log` 和一份 `verification.log` 中替换本机工作区、临时目录和本地 Go 运行时目录前缀。文件名、时间、测量值、命令、错误和原始采样内容均保留。四份原件及公开前的校验清单保存在本机忽略目录 `.phase00-local/publication-originals/`。隔离集群 kubeconfig 和生成的二进制属于临时工件。

在本目录校验公开证据的 86 个原有文件：

```bash
shasum -a 256 -c SHA256SUMS
```

复现先读 [Kind 基准](../../docs/phase-00/real-system-baseline.md) 和 [Spike 验证](../../docs/phase-00/spike-evaluation.md)。
