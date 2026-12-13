# 真实 Kubernetes 补证

2026-12-13，单节点 Kind v0.31.0 / Kubernetes v1.35.0 ARM64，沿用 Phase 0 固定镜像、临时 kubeconfig、回环 API 和显式本地 Docker context。两轮使用不同实验命名空间。每轮的同一 Pod 运行业务路径、健康的 Liveness 和独立 Readiness CGI。

Readiness CGI 按每次 kubelet 探针消费预设响应序列。F 为 HTTP 503，S 为 HTTP 200；脚本逐次记录节点 epoch 秒、实际返回码与剩余序列。Pod 失败阈值 2，成功阈值 1，声明周期 2 s。选定序列关注实际探针次数，墙钟脉冲长度不用于推断计数。

| 序列 | 独立预期 | 两轮实际观察 |
| --- | --- | --- |
| FS | 单次失败未到阈值 | Pod Ready 与端点均保持 true；Pod IP、ClusterIP 观测请求均成功 |
| FFS | 达阈值后转 False，下一次成功恢复 | 两轮 Pod 和 EndpointSlice watch 均显示 False → True；ClusterIP 采样分别发现 1 次、0 次非零退出 |
| FFSSFFS | 两组连续失败之间恢复 | 两轮 Pod 和 EndpointSlice watch 均出现两次 False → True；ClusterIP 采样分别发现 2 次、1 次非零退出 |

同一轮的 Pod UID 稳定、重启次数 0，Pod IP 业务请求全成功。HTTP 记录用 BusyBox wget，非零退出表示所采样的新请求失败，日志不能区分每次失败的原因。端点恢复后最后采集的 ClusterIP 请求成功。

**采样边界。** 两个对象的 GET 加探针日志读取是顺序采样，周期附加约 130 ms 的休眠；poll 没捕获到 unready，而 watch 捕获了短翻转。多个 probe 和 Pod condition 处于同一个 epoch 秒；真实 kubelet 可能加快未 Ready 的探测，模型使用固定周期。Pod watch 有条件时间，EndpointSlice watch 无对应的服务器内部执行时刻。ClusterIP 请求来自独立循环，超时最多 1 s，节点记录到秒。各流可对照状态顺序，无法从这些样本确定代理精确切换时间，或将失败逐毫秒绑定到某个中间状态。

[实测摘要](../../evidence/phase-01a/kind/summary.json) · [交叉对照](../../evidence/phase-01a/kind/semantic-comparison.json) · [环境与清理](../../evidence/phase-01a/kind/environment.log) · [第一轮探针](../../evidence/phase-01a/kind/readiness-p1a-1/probes.log) · [第二轮探针](../../evidence/phase-01a/kind/readiness-p1a-2/probes.log)

## 复跑

先按 [Phase 0 真实基准](../phase-00/real-system-baseline.md) 准备相同的 Kind、Docker Desktop、kubectl、Python 和镜像。然后在仓库根目录执行：

```bash
mkdir -p .phase00-local
bash experiments/readiness/phase01a-run.sh .phase00-local/phase01a-kind-rerun
python3 experiments/readiness/phase01a-compare.py \
  .phase00-local/phase01a-kind-rerun evidence/phase-01a/chrome-benchmark.json \
  .phase00-local/phase01a-kind-comparison.json
```

比较脚本用每个序列的第一条实际探针响应到最后一条响应后一秒限定 Pod 条件时间范围，使用独立预期及浏览器对照中的模拟投影。逐轮检查端点变化顺序、直连结果和最终 ClusterIP 请求。实测集群已删除，环境日志确认没有匹配实验标签的节点残留。
