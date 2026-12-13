# 真实 Kubernetes 基准

## 环境选择

| 方案 | 与实验的关系 | 处理 |
| --- | --- | --- |
| Kind | ARM64 主机 CLI、可固定节点镜像、容器节点运行真实 kubelet、控制面、网络代理与容器 | 实测 v0.31.0，单控制平面节点、独立 kubeconfig、API 绑定 127.0.0.1 |
| minikube | 真集群，macOS 上提供容器/虚拟机驱动，多 profile 可隔离 | 合理备选。该场景没有额外驱动需求，未执行 |
| k3d | Docker 内运行 K3s，本机也可使用 | 可作额外实现对照。打包和默认组件不同，未执行 |
| KWOK / SimKube | 真控制面与假 kubelet/节点，擅长对象规模或 trace | 可用于其他问题。首场景需要真实 HTTP 探针和代理，因此使用 Kind |

来源：[Kind Quick Start](https://kind.sigs.k8s.io/docs/user/quick-start/)、[Kind v0.31.0 固定镜像](https://github.com/kubernetes-sigs/kind/releases/tag/v0.31.0)、[minikube](https://minikube.sigs.k8s.io/docs/start/)、[k3d](https://k3d.io/stable/)、[KWOK](https://kwok.sigs.k8s.io/)。

## 实验设计与隔离

2026-12-13 CST，Darwin ARM64，Docker Desktop 29.5.3 ARM64，Kind v0.31.0，Kubernetes v1.35.0 Linux/ARM64，containerd v2.2.0，kube-proxy 为 iptables。清单使用 BusyBox 1.37.0 的 ARM64 镜像，镜像索引、Kind 节点 digest、节点内 CRI image ID 都在 [environment.log](../../evidence/phase-00/readiness/run-03/environment.log)。Kind 二进制使用官方 SHA-256 文件校验。

同一临时集群内，在三个独立命名空间各新建一次 app Pod、observer Pod 与 Service。每轮先观察正常，随后在 app 容器内删除 Readiness 探针的静态资源 `/www/ready`，最终恢复文件。HTTP 业务路径 `/` 和 Liveness `/live` 全程可用。真实清单定义探针周期 2 s，连续失败阈值 2，成功阈值 1。observer 分别向 Pod IP 和固定 ClusterIP 发起新的 BusyBox wget，避开 DNS、长连接复用和外部访问。先检查状态，再对数据面发请求。

每次 Kind 以随机专用名称创建，独立 kubeconfig 在临时目录，以明确 Docker Desktop 本机 socket 和 Kind context 操作。所有运行最终都完成专用 node label 清理检查，临时 kubeconfig 随目录删除。Docker 镜像缓存和 gitignore 排除的本地二进制保留供复跑。实验使用项目自己的临时集群。

## 结果

在三次完整试验中观察到：

| 状态 | Pod 与容器 | EndpointSlice 同 UID 条目 | PodIP 新请求 | ClusterIP 新请求 |
| --- | --- | --- | --- | --- |
| 正常 | Running，Ready=True，0 次重启 | ready=true，serving=true，terminating=false | 返回 body-ok | 返回 body-ok |
| 故障 | 同 UID、Running，Ready=False，0 次重启 | 条目仍存在，ready=false，serving=false | 返回 body-ok | Connection refused |
| 恢复 | 同 UID、Running，Ready=True，0 次重启 | ready=true，serving=true，terminating=false | 返回 body-ok | 返回 body-ok |

三轮 Events 都包含对该 UID 的 `Unhealthy` Readiness HTTP 404 报告。Events 可聚合及延后，计数不是逐探针的精确时间线。控制器和 kube-proxy 日志用于记录组件运行和代理模式，未提供逐事件因果 ID。本地日志中有 `Readiness probe already exists` 的记录，与实验所用的虚拟模拟状态无关；真实请求结果、API 对象和事件以原始采集为准。机制证据来自组合：可控干预、对象 UID 与条件、两个独立入口的请求和固定版本源码。[EndpointSlice v1.35.0 条件生成](https://github.com/kubernetes/kubernetes/blob/v1.35.0/staging/src/k8s.io/endpointslice/utils.go)

### 观测用时

下表是相对于客户端收到操作成功回执后的秒数。每格是轮次 1 / 2 / 3。Pod 和 EndpointSlice 由独立 GET 首次观察到目标值，轮间约 200 ms 休眠并加上 API 调用开销。ClusterIP 用时包括状态判断后执行的 PodIP 请求、exec 调用和客户端等待。

| 操作 | Pod Ready 首次采到 | Slice ready 首次采到 | ClusterIP 首次预期结果 |
| --- | --- | --- | --- |
| 部署正常 | 1.247 / 0.570 / 1.450 | 0.978 / 0.603 / 1.485 | 1.657 / 0.951 / 1.828 |
| 注入故障 | 3.329 / 3.604 / 3.681 | 3.372 / 3.652 / 3.718 | 4.556 / 4.908 / 4.914 |
| 恢复 | 0.626 / 0.612 / 0.638 | 0.660 / 0.650 / 0.680 | 0.847 / 0.820 / 0.874 |

部署第一轮 Slice 首见早于 Pod 首见。两个 GET 是串行采样，可能在两次读取之间发生状态发布与协调，不能以首见相减推导服务内部时序。HTTP 的“首次预期结果”是脚本观察时刻，与代理内部切换时刻有距离。三轮的 ClusterIP 故障采样均首次返回连接拒绝。该配置的稳定语义可对照，精确传播、生产环境延迟、已有连接行为及故障时长分布仍未测量。三轮共用 Kind 集群，不能据此估计跨集群方差。

## 原始证据与复跑

- [运行元数据和清理](../../evidence/phase-00/readiness/run-03/environment.log) · [时间汇总](../../evidence/phase-00/readiness/run-03/summary.json) · [组合验收](../../evidence/phase-00/readiness/semantic-comparison.log)
- 原始 [第一轮](../../evidence/phase-00/readiness/run-03/readiness-1/actions.json)、[第二轮](../../evidence/phase-00/readiness/run-03/readiness-2/actions.json)、[第三轮](../../evidence/phase-00/readiness/run-03/readiness-3/actions.json)。对应目录内有 JSON 对象、Events、原始 watch JSON 流、轮询和 HTTP 输出。
- [kubelet](../../evidence/phase-00/readiness/run-03/kubelet.log)、[kube-controller-manager](../../evidence/phase-00/readiness/run-03/controller-manager.log)、[kube-proxy](../../evidence/phase-00/readiness/run-03/kube-proxy.log)。
- [run-01](../../evidence/phase-00/readiness/run-01/environment.log) 因导入多架构镜像时缺少另一个平台 digest 终止。改为明确保存并导入 ARM64。[run-02](../../evidence/phase-00/readiness/run-02/environment.log) 启动及镜像都正常，采集器遇到早期 API 的 `endpoints: null` 中止。修正为按空列表读取。两个失败都在有效校准试验前发生并保留原记录。

在仓库根目录复跑。需要 macOS ARM64、可访问本机 `desktop-linux` Docker context 的 Docker Desktop、kubectl 和 Python 3。按 [Kind v0.31.0 发布页](https://github.com/kubernetes-sigs/kind/releases/tag/v0.31.0) 下载 ARM64 二进制及 SHA-256 文件，校验后将它作为 `kind` 放入 PATH，或通过 `KIND_BIN` 指定位置。

```bash
docker --context desktop-linux pull kindest/node:v1.35.0@sha256:452d707d4862f52530247495d180205e029056831160e22870e37e3f6c1ac31f
docker --context desktop-linux pull busybox:1.37.0@sha256:a7dbc319b1438115a207e11930dc4bb3e643dcb3ec0bdd694bb36cd8fad289ec
bash experiments/readiness/run.sh evidence/phase-00/readiness/rerun
python3 experiments/readiness/compare.py evidence/phase-00/readiness/rerun evidence/phase-00/spike/scenario-output.json
```

目标目录须是新目录，以保留既有数据。复用本机下载缓存时，可以用 `KIND_BIN=.phase00-local/bin/kind-darwin-arm64` 运行同一脚本。正常完成和失败都会尝试导出必要记录并清理本次创建的节点，具体看环境日志的退出和残留检查。
