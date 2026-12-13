# 候选需求

复杂度是相对首场景的工程判断。低意味着现有模型可用少量状态表达，中意味着新增协调或时间边界，高意味着需要多个控制器、数据面或资源模型。每新增一个场景，都要先用真实环境定义可观察结果和独立验收预期。

| 候选与阶段 | 学习问题与必保语义 | 可简化项 | 状态、事件、依赖和架构要求 | 真实验证 | 复杂度 |
| --- | --- | --- | --- | --- | --- |
| Pod 生命周期 · MVP 子集 | Running 与 Ready 有何差别。Phase、容器运行与条件相互独立 | 固定一个已启动的容器，后续再开放 Pending、终止和容器退避 | Pod phase、容器运行、Ready；探针发布条件，待后续引入 scheduler/kubelet 生命周期 | Pod JSON 的 phase、conditions、containerStatuses，加 UID 与 restartCount | 低（子集），高（完整） |
| Deployment / ReplicaSet · 后续 | 谁观察期望副本并创建、删除 Pod。保留 owner、desired/observed、协调延迟 | 单世代与单 selector 起步 | Deployment、RS、Pod、控制器 work queue、观察滞后及幂等协调 | 缩放与删除一个 Pod，看 ownerReference、状态和 Events | 中高 |
| 调度和资源约束 · 后续 | 为什么 Pending、哪台节点可用。requests 与 allocatable 的可行性，绑定后归属 | 首版只用 CPU/内存和明确 tie-break，后验再加 score 插件 | Pod pending、节点账本、filter/schedule/bind/retry，候选排序及释放事件 | 两节点制造不可调度和资源释放，用调度 Events、nodeName、scheduler simulator 注解 | 中 |
| Readiness / Liveness · MVP 仅 Readiness | 连续阈值与流量资格；Liveness 达阈值的重启属于另一实验 | 固定 HTTP 即时响应、单容器，Liveness 在真实基准稳定通过 | 计数、探针周期、Pod condition 发布、重启要另有生命周期依赖 | 控制两个 HTTP 路径，观测 Pod Ready、Unhealthy 和 restartCount | 中 |
| Service / EndpointSlice · MVP 子集 | selector 选中不等于端点可路由；数据面异步读取端点 | 固定 selector 命中、单 ClusterIP、单非终止端点 | endpoint 存在、ready、路由可选分离，controller 与数据面独立协调 | 同 UID EndpointSlice 条件、PodIP 与 ClusterIP 新 HTTP 请求 | 中 |
| 滚动更新 · 后续 | 探针如何卡住 rollout，maxSurge/maxUnavailable 如何限界 | 两世代、固定副本数，无回滚和 termination 竞态首版 | Deployment、两套 RS、availableReplicas、minReadySeconds、版本与预算不变量 | 更换镜像，注入 readiness 失败，watch rollout、RS/Pod 数量 | 高 |
| 节点故障及恢复 · 后续 | 节点失联、NotReady 与 Pod 替换何时发生 | 固定心跳、单故障模型，清楚列出 feature gate 和容忍参数 | node Lease、Ready/Unknown、taints、toleration、evict、控制器补副本 | 仅隔离双节点 Kind，停止专用 worker VM/容器，观察 Node、Lease、Pod | 高 |
| HPA · 后续 | 为什么流量上升后副本仍不变。采样、缺失指标、容忍和稳定窗 | 可注入指标序列，先固定单 CPU 指标 | metrics 样本、周期控制回路、目标/期望副本、stabilization | 固定请求和资源，隔离集群使用 Metrics Server 与固定负载，保留原样本 | 高 |
| CPU / 内存 · 后续 | requests、limits、限流与 OOM 如何区分 | 使用可说明的利用率或容量模型，分开 CPU 与内存 | 资源账本、需求时间序列、限流/OOM、容器退出和重启 | Kind Linux cgroup 指标、CPU quota、container terminated reason，记录平台 | 高 |
| 网络故障 · 后续 | 延迟、丢包、拒绝、超时如何呈现不同重试结果 | 先用抽象链路和可控延迟分布 | 请求队列、在途连接、timeout/retry、种子和分别统计失败原因 | 专用隔离网络及客户端，固定超时，留连接结果和实验规则 | 高 |
| 网关 / 负载均衡 · 后续 | 路由匹配、后端资格和分发策略有何影响 | 单 HTTP route、有限策略，固定实现和上下游拓扑 | Gateway/Route 条件、规则版本、request/attempt、后端选择 | Kind 中启用明确版本的 Gateway 实现，检查状态和 HTTP 响应 | 高 |

明确非目标包括 API 兼容服务器、生产诊断或容量预测、真实集群管理、任意 YAML 执行、容器运行时、网卡/iptables 仿真、多租户协作、云计费、LLM 助教、发布或公网部署。完整 Kubernetes 行为属于持续的分场景研究。各候选的启动顺序受 [MVP](mvp-scope.md) 与阶段审阅控制。

参考语义入口：[Pod 生命周期](https://kubernetes.io/docs/concepts/workloads/pods/pod-lifecycle/)、[Deployment](https://kubernetes.io/docs/concepts/workloads/controllers/deployment/)、[调度框架](https://kubernetes.io/docs/concepts/scheduling-eviction/scheduling-framework/)、[Node](https://kubernetes.io/docs/concepts/architecture/nodes/)、[HPA](https://kubernetes.io/docs/tasks/run-application/horizontal-pod-autoscale/)、[资源管理](https://kubernetes.io/docs/concepts/configuration/manage-resources-containers/)、[NetworkPolicy](https://kubernetes.io/docs/concepts/services-networking/network-policies/)、[Gateway API](https://gateway-api.sigs.k8s.io/docs/concepts/api-overview/)。
