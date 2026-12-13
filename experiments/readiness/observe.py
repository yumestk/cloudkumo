"""Capture three independent Pod/Service readiness trials on the runner's Kind cluster."""

import contextlib
import datetime
import json
import os
import pathlib
import subprocess
import sys
import time

context, manifest, target = sys.argv[1:]
if not context.startswith("kind-cloudkumo-p0-") or not pathlib.Path(os.environ["KUBECONFIG"]).is_file():
    raise SystemExit("Expected the isolated CloudKumo Kind context and kubeconfig")
root = pathlib.Path(target)
base = ["kubectl", "--context", context, "--request-timeout=10s"]
summaries = []


def now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def command(args, check=True):
    result = subprocess.run(args, capture_output=True, text=True, timeout=15)
    if check:
        result.check_returncode()
    return result


def condition(pod):
    return next((c["status"] for c in pod["status"].get("conditions", []) if c["type"] == "Ready"), None)


for trial in range(1, 4):
    namespace = f"readiness-{trial}"
    folder = root / namespace
    folder.mkdir()
    command(base + ["create", "namespace", namespace])
    k = base + ["-n", namespace]
    started = time.monotonic()
    first_uid = None
    stages = []

    def save(name, value):
        (folder / (name + ".json")).write_text(json.dumps(value, indent=2) + "\n")

    def get(*args):
        return json.loads(command(k + ["get", *args, "-o", "json"]).stdout)

    def await_state(label, ready, origin):
        deadline = time.monotonic() + 25
        first_pod, first_slice = None, None
        first_expected = "True" if ready else "False"
        with (folder / "polls.jsonl").open("a") as stream:
            while time.monotonic() < deadline:
                pod = get("pod", "demo")
                pod_at = time.monotonic()
                slices = get("endpointslices", "-l", "kubernetes.io/service-name=demo")
                slice_at = time.monotonic()
                endpoints = [e for s in (slices.get("items") or []) for e in (s.get("endpoints") or [])
                             if e.get("targetRef", {}).get("uid") == pod["metadata"]["uid"]]
                pod_ready = condition(pod)
                endpoint_ready = [e["conditions"].get("ready") for e in endpoints]
                restarts = [c["restartCount"] for c in pod["status"].get("containerStatuses", [])]
                state = dict(stage=label, utc=now(), pod_observed_s=round(pod_at-origin, 3),
                             slice_observed_s=round(slice_at-origin, 3), pod_ready=pod_ready,
                             endpoints_ready=endpoint_ready, phase=pod["status"]["phase"],
                             uid=pod["metadata"]["uid"], restarts=restarts)
                stream.write(json.dumps(state) + "\n")
                if pod_ready == first_expected and first_pod is None:
                    first_pod = state["pod_observed_s"]
                if endpoint_ready == [ready] and first_slice is None:
                    first_slice = state["slice_observed_s"]
                if pod_ready == first_expected and endpoint_ready == [ready]:
                    assert state["phase"] == "Running" and restarts == [0], state
                    save(label + "-pod", pod)
                    save(label + "-slices", slices)
                    save(label + "-service", get("service", "demo"))
                    assert first_uid is None or first_uid == state["uid"], state
                    return state | {"pod_first_s": first_pod, "slice_first_s": first_slice}
                time.sleep(0.2)
        raise RuntimeError(f"{label}: desired readiness was not observed")

    def requests(label, state, ready, origin):
        pod_ip = json.loads((folder / (label + "-pod.json")).read_text())["status"]["podIP"]
        cluster_ip = json.loads((folder / (label + "-service.json")).read_text())["spec"]["clusterIP"]
        candidates = [("PodIP", pod_ip, True), ("Service", cluster_ip, ready)]
        attempts = []
        try:
            for target_name, address, expected in candidates:
                deadline = time.monotonic() + 20
                while True:
                    result = command(k + ["exec", "observer", "--", "wget", "-T", "2", "-O-",
                                          f"http://{address}:8080/"], check=False)
                    observed = result.returncode == 0 and result.stdout.strip() == "body-ok"
                    expected_failure = (result.returncode == 1 and not result.stdout.strip()
                                        and "command terminated with exit code 1" in result.stderr
                                        and "wget:" in result.stderr)
                    # A Kubernetes exec/transport or DNS failure cannot establish dataplane evidence.
                    endpoint_failure = expected_failure and any(
                        marker in result.stderr.lower() for marker in ("connection refused", "timed out"))
                    attempts.append(dict(target=target_name, at_s=round(time.monotonic()-origin, 3),
                                         rc=result.returncode, stdout=result.stdout, stderr=result.stderr))
                    if (expected and observed) or (not expected and endpoint_failure):
                        state[target_name] = attempts[-1]["at_s"]
                        break
                    if time.monotonic() >= deadline:
                        raise RuntimeError(f"{label}: {target_name} did not yield expected HTTP outcome")
                    time.sleep(0.3)
        finally:
            save(label + "-http", attempts)

    with contextlib.ExitStack() as stack:
        watchers = []
        for resource in ("pods", "endpointslices", "events"):
            output = stack.enter_context((folder / (resource + "-watch.jsonstream")).open("w"))
            errors = stack.enter_context((folder / (resource + "-watch.stderr")).open("w"))
            p = subprocess.Popen(k[:-3] + ["--request-timeout=0", "-n", namespace, "get", resource,
                                           "-w", "--output-watch-events", "-o", "json"],
                                 stdout=output, stderr=errors)
            watchers.append(p)

            def stop(watcher):
                if watcher.poll() is None:
                    watcher.terminate()
                    try:
                        watcher.wait(timeout=4)
                    except subprocess.TimeoutExpired:
                        watcher.kill()
                        watcher.wait()

            stack.callback(stop, p)

        actions = []

        def action(label, args):
            before, start_utc = time.monotonic(), now()
            result = command(k + args)
            end = time.monotonic()
            actions.append(dict(action=label, start_utc=start_utc, acknowledged_utc=now(),
                                start_s=round(before-started, 3), ack_s=round(end-started, 3),
                                stdout=result.stdout, stderr=result.stderr))
            save("actions", actions)
            return end

        origin = action("apply", ["apply", "-f", manifest])
        normal = await_state("normal", True, origin)
        first_uid = normal["uid"]
        command(k + ["wait", "--for=condition=Ready", "pod/observer", "--timeout=8s"])
        requests("normal", normal, True, origin)
        stages.append(normal)
        for label, args, ready in [
            ("fault", ["rm", "/www/ready"], False),
            ("recovery", ["sh", "-c", "echo ready >/www/ready"], True),
        ]:
            origin = action(label, ["exec", "demo", "--", *args])
            state = await_state(label, ready, origin)
            requests(label, state, ready, origin)
            stages.append(state)
        save("events", get("events"))
        (folder / "app.log").write_text(command(k + ["logs", "demo", "--timestamps"]).stdout)
        for watcher in watchers:
            assert watcher.poll() is None, "observation stream stopped early"

    summaries.append(dict(trial=trial, normal=stages[0], fault=stages[1], recovery=stages[2]))
    (root / "summary.json").write_text(json.dumps(summaries, indent=2) + "\n")
    print(f"trial {trial}: completed", flush=True)
