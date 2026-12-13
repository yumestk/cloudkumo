# 首场景语义

版本 `readiness-spike/v1`。测试范围为单 Pod、单容器、普通 selector 命中的单 EndpointSlice 和单 ClusterIP。固定为非终止状态，`publishNotReadyAddresses=false`，容器在虚拟时间 0 启动，`/` 和 `/live` 健康，用户只改变 `/ready`。

| 机制 | 版本化真实语义依据 | 模拟选择与边界 |
| --- | --- | --- |
| Readiness | kubelet worker 连续结果计数达到阈值后发布结果。Readiness 失败不触发容器重启。未就绪期间探针可比声明周期更频繁 | 即时成功或失败，PCG 种子控制首探针相位，后续固定周期。Pod Ready 在探针处理事件内更新，合并了 kubelet status publish 的延迟。忽略 startup/readiness gate、多容器、实际初始调度、HTTP timeout 及 liveness 失败 |
| EndpointSlice | Kubernetes v1.35.0 `podToEndpoint` 由 Pod Ready 生成 serving，默认 `ready=serving && !terminating`。Pod 事件使控制器对 Service 重新协调 | 单一已选端点，分别记录 Pod Ready 与 endpoint ready。正延迟后读取当时最新 Pod 状态。忽略 informer 缓存滞后、批处理和 APIServer 冲突，快速翻转时中间状态可能被合并 |
| Service 数据面 | 默认可用端点驱动新连接。控制面变更与代理应用规则是不同步骤 | 正延迟再把当前 EndpointSlice ready 写入“是否可选”。请求采样输出布尔，无真实流量或错误码。忽略已建连、conntrack、多个端点、拓扑策略及 termination fallback |
| 时间 | Kind 观测的时差随探针相位、控制器、kube-proxy、宿主调度与采集方式变化 | 场景中探针 2000 ms 与清单同参数。首相位 0–250 ms、端点 100 ms、数据面 150 ms 都是 **教学设定**。观测耗时单独呈现 |

依据：[Kubernetes 探针文档](https://kubernetes.io/docs/concepts/workloads/pods/probes/)、[v1.35.0 kubelet worker](https://github.com/kubernetes/kubernetes/blob/v1.35.0/pkg/kubelet/prober/worker.go)、[EndpointSlice 文档 v1.35](https://v1-35.docs.kubernetes.io/docs/concepts/services-networking/endpoint-slices/)、[v1.35.0 Endpoint 函数](https://github.com/kubernetes/kubernetes/blob/v1.35.0/staging/src/k8s.io/endpointslice/utils.go)、[v1.35.0 EndpointSlice 控制器](https://github.com/kubernetes/kubernetes/blob/v1.35.0/pkg/controller/endpointslice/endpointslice_controller.go)。

## 时钟、事件与因果

- 单线程推进；整数毫秒时钟仅在取出事件时跳转。最小堆键为「时间、优先级、入队序号」。同刻依次是容器启动、输入故障/恢复、探针/协调/路由同步、请求采样；同类按入队顺序。该优先级是教学策略，同刻跨 Kubernetes 组件没有这项保证。
- 根事件来自启动和输入脚本；异步事件携带触发 ID，实际读取比触发更新的 Pod 或端点时另记当前状态来源。探针连接上一探针及健康动作，请求事件连接已应用的路由。事件 ID 即入队序号，与执行序号不同。JSON 按处理顺序输出前后快照、模型原因和父事件。
- 输入参数、种子和有序动作完整进入日志。种子仅控制首相位，不能用于推断真实探针分布。重放从同初态重新计算，经比较校验输出。未来页面速度只控制消费展示的节奏，暂停期间不改变虚拟时间。
- 运行时检查时间单调、父事件已执行、连续计数不同时为正、容器保持运行且重启恒为 0。特意允许 Pod Ready、端点、路由在传播窗口内短暂不一致。正探针周期和传播延迟、场景终点、事件预算阻止异常循环。预算耗尽以错误退出，后续正式入口应将错误与相关事件暴露给用户。
- 首始状态、固定拓扑和 seed 参数限制了可推论范围。参考采集中的对象/Event 属于**真实观测**；表中的简化和排序属于**模型假设**；原型事件均标为 **simulation**。用[语义对照](../../evidence/phase-00/readiness/semantic-comparison.log)校验稳态投影。
