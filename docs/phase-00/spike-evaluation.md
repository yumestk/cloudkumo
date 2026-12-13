# 最小引擎 Spike 验证

[独立 Go 模块](../../spikes/readiness/go.mod)用标准库堆和显式状态规则，无外部依赖。通过 CLI 输出按事件处理顺序排列的 JSON，支持修改场景参数、种子、故障与恢复时刻。入口位置独立于未来正式项目。

```bash
cd spikes/readiness
go run . -scenario scenario.json
go test -v ./...
bash verify.sh
```

最后一条使用 Go 1.27 的 wasm 辅助工具与 Node。原始 [模拟输出](../../evidence/phase-00/spike/scenario-output.json)、[实测日志](../../evidence/phase-00/spike/verification.log) 和 [与真实状态的对照](../../evidence/phase-00/readiness/semantic-comparison.log) 可独立复验。

| 验证 | 结果 |
| --- | --- |
| 正常、单次失败、持续失败、恢复 | 虚拟时刻 1500、5500、8000、12000 ms 的服务采样为成功、成功、失败、成功；PodIP 全部成功 |
| 时间推进、故障、因果 | 输入在 3500 ms 注入，第 2 次失败在 6215 ms 使 Pod Ready=false；EndpointSlice 在 6315 ms 更新；服务路由在 6465 ms 更新。事件 ID 与父 ID 可逆向检查 |
| 边界 | 同一时刻输入先执行、采样后执行；虚拟时限包含边界时刻；超事件预算报错；非法 action 和零传播延迟拒绝 |
| 回归 | 协调延迟期间 Pod 已恢复时，端点协调读取当前值并保留触发与观察来源；一个失败样本不足以撤销已就绪 |
| 重放 | 同配置与种子两次原生运行逐字节相同，与 Node v18.20.8 执行 Go/JS WASM 的 JSON 也相同。换种子时第一探针相位变化 |
| 真实语义 | 真集群三轮的正常、故障、恢复均通过独立稳态预期，并与模拟投影一致。对照脚本从原始 Pod/Slice/请求/Event 文件读取数据 |

WASM 产物 4,645,077 bytes，gzip 为 1,292,693 bytes，Go JS runtime 原件 16,992 bytes。这里测量的是 Go 1.27.1 同一 CLI 的产物尺寸。浏览器网络启动、Worker 传输和渲染的结果仍未知。Node 运行只验证 JS/WASM 目标的同输入可执行性。样本配置为单 Pod，未来正式引擎可废弃该实现。

真实探针连续失败的阈值来自清单和 v1.35.0 源码。实际采集无法精确定位每次探针发布及数据面应用时间。短故障和竞态用例在模拟测试覆盖，真实校验侧覆盖可独立复现的三种稳态。详见[模型假设](simulation-semantics.md)和[真实采样口径](real-system-baseline.md)。
