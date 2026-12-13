# 生态与相邻产品

访问窗口为 2026-12-13 17:16–17:28 CST（UTC+08:00）。Git 项目尽量固定到当时 HEAD 或选定 release，许可证从对应源码核对。没有公开可验证版本的产品，用访问日的官方页面快照结论。功能边界来自公开文档或下列文件的静态走读；除本地 Kind 外，本阶段没有跑其他项目的工作负载。扩展成本是基于架构的判断。

## 工具能力比较

| 项目 / 目标用户 | 模拟粒度、架构、时间 | 故障、可视化及验证方式 | 扩展成本与 CloudKumo 用法 |
| --- | --- | --- | --- |
| Breakscale · 系统设计学习者 | 独立 TS 离散事件引擎，HTTP 调用、队列、缓存、重试等抽象组件；最小堆按时间、入队序排序，使用 RNG，支撑模拟故障结束事件 | 浏览器与 VS Code 画布、指标、场景挑战，支持注入故障；引擎有边界、故障和校验测试。源码走读未见首场景的 kubelet 至 EndpointSlice 的真实验证 | 复用种子、重放、隔离核心、任务式学习与级联预算思路。把 Kubernetes 控制面语义塞进现有通用组件模型需要新增大量规则。MIT |
| kube-scheduler-simulator · 调度开发者/研究者 | 真实 kube-scheduler 的插件封装，接 KWOK 和真实 API；运行调度队列、插件 filter/score/bind；依赖集群的时间和状态 | 可在 Web 或 API 创建资源形成不可调度条件；结果附在 Pod annotation。真实插件减少算法重写，依赖 fake node 和集群，未见教材式仿真时间 | 调度场景的实际参照，届时复用插件输出作对照。Apache-2.0 |
| SimKube · 平台工程、升级/规模实验 | Rust tracer、driver、controller + KWOK；录制真实 API trace，driver 按时间差和速度睡眠，驱动仿真集群的控制面 | 可在隔离环境复现集群负载、版本和调度变化。xray 检查 trace，文档区分 fake node；其记录重放不等于单线程确定性重算 | 可借鉴真实数据档案与 trace 校验。小型浏览器实验若引入整套需要额外集群。MIT |
| KWOK · 集群规模与控制面测试 | 真 API/控制组件可配 fake Node/Pod 生命周期，Stage 条件、状态 patch、延迟及 heartbeat 构造对象状态 | 修改 Stage/状态注入场景，由 kubectl/API 观测；更适合控制面规模验证，fake Pod 不执行真实业务 HTTP | 将来做数千对象的调度/控制器语义基准时复用。当前用真实 Kind 验证探针。Apache-2.0 |
| Virtual Kubelet · 云运行时集成者 | kubelet 接口的 provider 适配，虚拟 Node 由外部后端承载；Go provider 与真实 API 协作 | 故障与状态由 provider 实现和真实环境驱动，生命周期从 API/日志观察；用途主要是运行时接入 | 新 provider 依赖外部后端契约，不必开发 fake provider 来完成首个教学场景。Apache-2.0 |
| Kind · Kubernetes 开发者与学习者 | Docker 容器内真实 Linux 节点、kubeadm 控制面、kubelet 和网络；wall clock | 可部署真实应用并安全篡改本实验的探针响应；kubectl watch、Events、组件日志及 HTTP 验证 | 直接复用为基准与回归实验工具。机器/镜像成本与异步差异，让它适合证据采集而非用户教学内核。Apache-2.0 |
| Killercoda · K8s 学习与动手练习 | 浏览器远端真实 Kubernetes 环境，真实时间，步骤和终端 | 按练习指引配置或破坏资源、执行验证。能重置练习；分析因果依赖操作指导及 kubectl | 借鉴分步提示、可复现初态、即时验收。服务端引擎和场景仓库的授权未确认，未复制内容 |
| SimPy · 离散事件研究与运筹 | Python generator、事件和共享资源，虚拟时间可按事件手动 step；同刻依次处理 | 通过进程和事件定义故障，无内置 Kubernetes UI/语义验证 | 可用于独立参考模型，需自行开发领域规则和呈现。当前 Go stdlib 堆已能覆盖首场景。MIT |

## 直接重合的学习产品

| 项目 | 观察到的重合 | 证据与比较 |
| --- | --- | --- |
| k8wiz | 浏览器模拟集群、Readiness 与 Service 无端点故障、练习反馈 | 官方场景页面明确覆盖首题和 kube-proxy/EndpointSlice 练习。未核实源码、许可、虚拟时钟或可导出事件级因果及 Kind 证据。它是同题流程和学习耗时的直接对照 |
| k8sgames | 浏览器视觉沙箱、ReadinessProbeFailure、关联事故、节点/Pod/Deployment 模拟 | 源码 `SimulationTick` 接收 deltaTime 按组件推进，`IncidentEngine` 可见 Date.now、Math.random 和 setTimeout。该路径与固定种子的可复现实验有差异。复用其开源项目或贡献一节课仍是合理对照，Apache-2.0 |
| Strigus（Beta） | 云原生视觉建模、动画流量、故障、YAML 与学习挑战 | 官方页有 OOMKilled、CrashLoopBackOff、Pod Eviction 等。未确认底层模型、重放语义、源码版本和许可证。广度与图形界面已经构成直接竞争 |
| Kubernetes Traffic & NetworkPolicy Lab | 可视化 Readiness、Service 新请求和路由日志，支持动手切换状态 | 固定源码显示一次请求直接按当前 ready Pod 列表选路由。适合解释哪只 Pod 能被选中，探针阈值、端点控制器与数据面同步在该源码中未实现。MIT |

## 版本化来源

| 项目 | 版本或 HEAD | 官方或源码入口 |
| --- | --- | --- |
| Breakscale | `5700323dbe045476a38f8791049517e4b2783734` | [README](https://github.com/workersio/breakscale/blob/5700323dbe045476a38f8791049517e4b2783734/README.md) · [引擎](https://github.com/workersio/breakscale/blob/5700323dbe045476a38f8791049517e4b2783734/src/sim/engine.ts) · [队列](https://github.com/workersio/breakscale/blob/5700323dbe045476a38f8791049517e4b2783734/src/sim/heap.ts) · [许可证](https://github.com/workersio/breakscale/blob/5700323dbe045476a38f8791049517e4b2783734/LICENSE) |
| kube-scheduler-simulator | `e55795dfbad65357a6353621bfa560a0ed652aab` | [架构与插件](https://github.com/kubernetes-sigs/kube-scheduler-simulator/blob/e55795dfbad65357a6353621bfa560a0ed652aab/simulator/docs/how-it-works.md) · [Kubernetes 项目介绍](https://kubernetes.io/blog/2025/04/07/introducing-kube-scheduler-simulator/) · [许可证](https://github.com/kubernetes-sigs/kube-scheduler-simulator/blob/e55795dfbad65357a6353621bfa560a0ed652aab/LICENSE) |
| SimKube | `8793324108ec8e347432f368c5a743db4489882b` | [文档](https://next.simkube.dev/documentation/) · [driver](https://github.com/acrlabs/simkube/blob/8793324108ec8e347432f368c5a743db4489882b/sk-driver/src/runner.rs) · [许可证](https://github.com/acrlabs/simkube/blob/8793324108ec8e347432f368c5a743db4489882b/LICENSE) |
| KWOK | `8f3901d9b51bcab6abdfe10d4d713a030f60831e` | [README](https://github.com/kubernetes-sigs/kwok/tree/8f3901d9b51bcab6abdfe10d4d713a030f60831e) · [Stage 文档](https://kwok.sigs.k8s.io/docs/user/stages-configuration/) · [许可证](https://github.com/kubernetes-sigs/kwok/blob/8f3901d9b51bcab6abdfe10d4d713a030f60831e/LICENSE) |
| Virtual Kubelet | `0ebb6bc4f01cdd9ac31eb2305fd136b95416b800` | [README 与 provider](https://github.com/virtual-kubelet/virtual-kubelet/tree/0ebb6bc4f01cdd9ac31eb2305fd136b95416b800) · [许可证](https://github.com/virtual-kubelet/virtual-kubelet/blob/0ebb6bc4f01cdd9ac31eb2305fd136b95416b800/LICENSE) |
| Kind | `v0.31.0` | [release](https://github.com/kubernetes-sigs/kind/releases/tag/v0.31.0) · [quick start](https://kind.sigs.k8s.io/docs/user/quick-start/) · [许可证](https://github.com/kubernetes-sigs/kind/blob/v0.31.0/LICENSE) |
| Killercoda | 场景 `7aa5b409ef6fe257e45eaf1671388d1c04cf15d3`，站点用访问日 | [平台介绍](https://killercoda.com/about) · [场景](https://github.com/killercoda/scenarios-kubernetes/tree/7aa5b409ef6fe257e45eaf1671388d1c04cf15d3) |
| SimPy | `4.1.1` 文档和包 | [调度](https://simpy.readthedocs.io/en/4.1.1/topical_guides/time_and_scheduling.html) · [包/许可证](https://pypi.org/project/simpy/4.1.1/) |
| k8wiz / Strigus | 官方访问日页面 | [k8wiz 场景总表](https://www.k8wiz.com/playground) · [Strigus 官网](https://strigus.io/) |
| k8sgames | `af5dbc19b3a41dcb42822572dd766bdf225a1860` | [tick](https://github.com/rohitg00/k8sgames/blob/af5dbc19b3a41dcb42822572dd766bdf225a1860/js/engine/SimulationTick.js) · [incident](https://github.com/rohitg00/k8sgames/blob/af5dbc19b3a41dcb42822572dd766bdf225a1860/js/engine/IncidentEngine.js) · [许可证](https://github.com/rohitg00/k8sgames/blob/af5dbc19b3a41dcb42822572dd766bdf225a1860/LICENSE) |
| Traffic & NetworkPolicy Lab | `290b23157dd3beb1ba6d4a994f422f9a27e97d7c` | [作者页面](https://something-a-beginning.vercel.app/projects/k8s_traffic_lab) · [路由源码](https://github.com/something-official/K8s_Traffic_Lab/blob/290b23157dd3beb1ba6d4a994f422f9a27e97d7c/app.js) · [许可证](https://github.com/something-official/K8s_Traffic_Lab/blob/290b23157dd3beb1ba6d4a994f422f9a27e97d7c/LICENSE) |

## 对五个问题的结论

1. **有可检验的差异化空间。** 同题已有商品化或开源教学产品。阶段空间在于可重复的参数反事实、可沿事件追溯的原因、可核对的版本化真实证据。产品价值须由同题对照验证。
2. **生态覆盖的强项不同。** 真实练习平台教操作，Kind 校验真实语义，KWOK/SimKube 解决对象规模和控制面策略复放，scheduler simulator 解释调度，Breakscale 与 SimPy 提供通用仿真方法。
3. **值得自行实现的部分。** 面向学习的少量领域状态转换、状态与证据对齐、计划与故障共用的虚拟时钟规则，以及单事件因果阅读。
4. **直接复用。** 用 Kind、kubectl 和版本固定的工具链采集基准；调度阶段使用现成插件调试视图；复用 Go 标准库队列。对比同题 UI、复用测试思想与公开语义，未引入第三方源码或素材。
5. **重大重合需要设门禁。** k8wiz 和 Traffic Lab 已能交付一部分同题价值，k8sgames 与 Strigus 抬高扩充场景的门槛。现有取证没有识别出同时对齐上述三项差异的案例；竞争产品仍可能有未公开或未试玩的能力。同题验证失败时应调整目标或贡献给已有项目。
