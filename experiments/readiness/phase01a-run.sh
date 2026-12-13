#!/usr/bin/env bash
set -euo pipefail
lab_dir="$(cd "$(dirname "$0")" && pwd)"
kind_bin="$(command -v "${KIND_BIN:-kind}")"
evidence="${1:?Provide a new evidence directory}"
mkdir "$evidence"
evidence="$(cd "$evidence" && pwd)"
export DOCKER_CONTEXT=desktop-linux
export KIND_EXPERIMENTAL_PROVIDER=docker
unset DOCKER_HOST
work="$(mktemp -d)"
export KUBECONFIG="$work/kubeconfig"
cluster="cloudkumo-p1a-$(python3 -c 'import secrets; print(secrets.token_hex(6))')"
context="kind-$cluster"
node_image='kindest/node:v1.35.0@sha256:452d707d4862f52530247495d180205e029056831160e22870e37e3f6c1ac31f'
app_digest="busybox@sha256:a7dbc319b1438115a207e11930dc4bb3e643dcb3ec0bdd694bb36cd8fad289ec"
owned=no

cleanup() {
  status=$?
  trap - EXIT
  set +e
  if [ "$owned" = yes ]; then
    if [ "$status" -ne 0 ]; then
      "$kind_bin" export logs "$work/kind-logs" --name "$cluster" >>"$evidence/environment.log" 2>&1
      find "$work/kind-logs" -type f | sed "s|$work/kind-logs/||" >>"$evidence/environment.log"
      for log in kubelet.log kubeadm.log; do
        if [ -f "$work/kind-logs/$cluster-control-plane/$log" ]; then
          tail -n 200 "$work/kind-logs/$cluster-control-plane/$log" >"$evidence/failure-$log"
        fi
      done
    fi
    "$kind_bin" delete cluster --name "$cluster" --kubeconfig "$KUBECONFIG" >>"$evidence/environment.log" 2>&1 || status=1
    remaining="$(docker --context desktop-linux ps -aq --filter "label=io.x-k8s.kind.cluster=$cluster")" || status=1
    printf 'remaining exact-labeled containers: %s\n' "${remaining:-none}" >>"$evidence/environment.log"
    [ -z "$remaining" ] || status=1
  fi
  rm -rf "$work"
  printf 'exit=%s\n' "$status" >>"$evidence/environment.log"
  exit "$status"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

{
  date '+%FT%T%z'
  uname -sm
  printf 'cluster=%s docker_context=%s node_image=%s\n' "$cluster" "$DOCKER_CONTEXT" "$node_image"
  test "$(docker context inspect desktop-linux --format '{{.Endpoints.docker.Host}}')" = "unix://$HOME/.docker/run/docker.sock"
  docker --context desktop-linux version --format '{{.Server.Version}} {{.Server.Arch}}'
  "$kind_bin" version
  kubectl version --client
  test -z "$(docker --context desktop-linux ps -aq --filter "label=io.x-k8s.kind.cluster=$cluster")"
  docker --context desktop-linux image inspect busybox:1.37.0 --format '{{.Id}} {{json .RepoDigests}} {{.Os}}/{{.Architecture}}'
  docker --context desktop-linux image inspect "$node_image" --format '{{.Id}} {{json .RepoDigests}} {{.Os}}/{{.Architecture}}'
  docker --context desktop-linux image inspect busybox:1.37.0 --format '{{json .RepoDigests}}' | grep -F "$app_digest"
  cat > "$work/kind.yaml" <<'CONFIG'
kind: Cluster
apiVersion: kind.x-k8s.io/v1alpha4
networking:
  apiServerAddress: "127.0.0.1"
nodes:
  - role: control-plane
CONFIG
  owned=yes
  "$kind_bin" create cluster --name "$cluster" --kubeconfig "$KUBECONFIG" --config "$work/kind.yaml" --image "$node_image" --wait 150s
  # Docker Desktop may retain a multi-platform index with only one local platform.
  docker --context desktop-linux save --platform linux/arm64 busybox:1.37.0 |
    docker --context desktop-linux exec -i "$cluster-control-plane" ctr --namespace=k8s.io images import --platform linux/arm64 -
  docker --context desktop-linux exec "$cluster-control-plane" crictl inspecti busybox:1.37.0
  kubectl --context "$context" version -o json
  kubectl --context "$context" get nodes -o wide
  python3 "$lab_dir/phase01a-observe.py" "$context" "$lab_dir/phase01a-workload.yaml" "$evidence"
  kubectl --context "$context" -n kube-system logs -l component=kube-controller-manager --tail=60 --timestamps > "$evidence/controller-manager.log" 2>&1 || true
  kubectl --context "$context" -n kube-system logs -l k8s-app=kube-proxy --tail=60 --timestamps > "$evidence/kube-proxy.log" 2>&1 || true
  docker --context desktop-linux exec "$cluster-control-plane" journalctl -u kubelet --no-pager -n 200 > "$evidence/kubelet.log" 2>&1 || true
} >>"$evidence/environment.log" 2>&1
