# 单场景运行契约

配置对象由 `format: 1`、`model: "readiness/v2"`、`seed`、`horizon_ms`、`period_ms`、`jitter_ms`、`failure_threshold`、`success_threshold`、`slice_delay_ms`、`route_delay_ms`、`budget` 和 `actions` 组成。整数范围分别见[共享校验](../../prototypes/web-readiness/src/contract.ts)。种子为 uint32，0 以 0x6d2b79f5 替代，执行一次 xorshift32（左移 13、右移 17、左移 5），按 `jitter_ms+1` 取模得到第一探针的相位。其余探针为固定周期。v2 不兼容 Phase 0 的 PCG 种子和动作格式。

- 开始/重置发送 `init`，建立空状态并安排 t=0 的容器启动。每次 `step` 处理至多 count 个事件，范围 1–128。播放和倍速只改变主线程发送 `step` 的节奏。暂停停止派发，等待至多一个在途步结束；取消终止 Worker，重置创建新 Worker 且拒收旧会话响应。
- 故障、恢复及双路径请求采样通过 `act` 在暂停状态记录到当前事件游标。导出记录 `{after, kind}`，after 为已处理的事件数。导入时在处理下一事件前重放该游标的所有输入。导入录制动作消费前禁止加入新动作。参数应用时开启新会话并清除旧输入。
- 队列按整数虚拟毫秒、优先级、入队 ID 排序。同刻启动在先、故障与恢复其次、探针与协调随后、采样最后。同一优先级按 ID。新输入只能影响待处理事件，无法覆盖已提交的处理前缀。ID 表示入队顺序，数组表示处理顺序。
- 返回版本化配置之下的事件，含 id、index、at_ms、kind、reason、before、after、causes 及请求结果。因果引用分别标记 trigger、read、health、previous_probe、initial。协调会读取当时的最新状态，触发它的事件可以与所读状态来源不同。初次同步前的采样追溯到初始路由为空的启动事件。
- 用已执行 ID 校验因果引用和运行不变量。执行终点包含 horizon_ms。超预算返回已执行的前缀与错误，UI 暂停并显示原因；游标无法到达的动作报错。输入有文件大小、动作数量、取值和严格字段限制。
- TypeScript 与 Go 返回结构化等价数据。比较规范化 JSON 时仅忽略对象字段顺序与 Worker 外层的测量计时和请求编号。事件数组顺序、种子、原因码、完整快照、父引用角色与请求结果均须一致。

源语义沿用 [Phase 0](../phase-00/simulation-semantics.md)。模型时间、优先级与传播延迟为教学设定，真实 Kubernetes 证据另行呈现。
