"""Measure readiness probe response sequences in the new Phase 1A Kind cluster."""
import datetime
import contextlib
import json
import os
from pathlib import Path
import subprocess
import sys
import time

context, manifest, destination = sys.argv[1:]
if not context.startswith("kind-cloudkumo-p1a-") or not Path(os.environ["KUBECONFIG"]).is_file():
    raise SystemExit("Expected an isolated Phase 1A Kind context")
root = Path(destination)
base = ["kubectl", "--context", context]
patterns = {"single-failure": "FS", "quick-recovery": "FFS", "repeated": "FFSSFFS"}


def run(args):
    return subprocess.run(args, check=True, capture_output=True, text=True, timeout=28).stdout


def save(path, data):
    path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=3)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def observe(trial):
    namespace = f"readiness-p1a-{trial}"
    folder = root / namespace
    folder.mkdir()
    run(base + ["create", "namespace", namespace])
    k = base + ["-n", namespace]

    def get(*args):
        return json.loads(run(k + ["get", *args, "-o", "json"]))

    def pod_sample():
        pod = get("pod", "demo")
        uid = pod["metadata"]["uid"]
        ready = next((c["status"] for c in pod["status"].get("conditions", []) if c["type"] == "Ready"), "")
        restarts = [c["restartCount"] for c in pod["status"].get("containerStatuses", [])]
        slices = get("endpointslices", "-l", "kubernetes.io/service-name=demo")
        ends = [e["conditions"]["ready"] for sl in (slices.get("items") or []) for e in (sl.get("endpoints") or [])
                if e["targetRef"]["uid"] == uid]
        return {"uid": uid, "running": pod["status"]["phase"] == "Running", "restarts": restarts,
                "ready": ready, "endpoints": ends}

    def probes():
        return run(k + ["exec", "demo", "--", "cat", "/tmp/probes"]).splitlines()

    with contextlib.ExitStack() as stack:
        for resource in ("pods", "endpointslices", "events"):
            out = stack.enter_context((folder / f"{resource}-watch.jsonstream").open("w"))
            errors = stack.enter_context((folder / f"{resource}-watch.stderr").open("w"))
            watcher = subprocess.Popen(k + ["get", resource, "-w", "--output-watch-events", "-o", "json"],
                                       stdout=out, stderr=errors)
            stack.callback(stop, watcher)

        run(k + ["apply", "-f", manifest])
        run(k + ["wait", "pod/demo", "pod/observer", "--for=condition=Ready", "--timeout=20s"])
        pod_ip = get("pod", "demo")["status"]["podIP"]
        service_ip = get("svc", "demo")["spec"]["clusterIP"]
        first = pod_sample()
        results = {}

        for name, pattern in patterns.items():
            before = len(probes())
            start_utc = datetime.datetime.now(datetime.timezone.utc).isoformat()
            origin = time.monotonic()
            run(k + ["exec", "demo", "--", "sh", "-ec",
                     'printf %s "$1" >/tmp/plan-next; mv /tmp/plan-next /tmp/readiness-plan', "sh", pattern])
            ack_ms = round((time.monotonic() - origin) * 1000)
            rows = []
            data = []
            # Independent requests record wall time and exit codes throughout the pulse.
            command = ('for i in $(seq 1 110); do '
                       'for ip in "$1" "$2"; do '
                       'body=$(wget -T 1 -qO- "http://$ip:8080/" 2>&1); rc=$?; '
                       'printf "%s %s %s %s\\n" "$(date +%s)" "$ip" "$rc" "$body"; '
                       'done; sleep .16; done')
            output = stack.enter_context((folder / f"{name}-http.log").open("w"))
            errors = stack.enter_context((folder / f"{name}-http.stderr").open("w"))
            sampler = subprocess.Popen(k + ["exec", "observer", "--", "sh", "-c", command,
                                             "sh", pod_ip, service_ip], stdout=output, stderr=errors)
            stack.callback(stop, sampler)
            while time.monotonic() - origin < 24:
                at_ms = round((time.monotonic() - origin) * 1000)
                state = pod_sample()
                raw = probes()[before:]
                data = [entry for entry in raw if entry.split()[2] != "default"]
                with (folder / f"{name}-polls.jsonl").open("a") as log:
                    row = dict(at_ms=at_ms, observed_ms=round((time.monotonic()-origin)*1000),
                               state=state, responses=data)
                    log.write(json.dumps(row) + "\n")
                    rows.append(row)
                if len(data) == len(pattern) and state["ready"] == "True" and state["endpoints"] == [True]:
                    break
                time.sleep(0.13)
            else:
                raise RuntimeError(f"{name}: probe plan did not complete within the observation window")
            time.sleep(1.25)  # Capture post-recovery new requests as the proxy converges.
            stop(sampler)
            actual = "".join("F" if line.split()[1] == "503" else "S" for line in data)
            if actual != pattern:
                raise RuntimeError(f"Probe program {pattern} yielded {actual}")
            save(folder / f"{name}-outcome.json",
                 {"program": pattern, "verified": actual, "utc": start_utc, "ack_ms": ack_ms,
                  "last_sample_ms": rows[-1]["observed_ms"], "probe_log": data})
            results[name] = {
                "verified": actual, "uid_stable": all(r["state"]["uid"] == first["uid"] for r in rows),
                "running": all(r["state"]["running"] for r in rows),
                "zero_restarts": all(r["state"]["restarts"] == [0] for r in rows),
                "unready_samples": sum(r["state"]["ready"] == "False" for r in rows),
                "slice_unready_samples": sum(r["state"]["endpoints"] == [False] for r in rows),
                "mixed_samples": sum((r["state"]["ready"] == "True") != (r["state"]["endpoints"] == [True])
                                     for r in rows),
                "elapsed_ms": rows[-1]["observed_ms"],
            }
        (folder / "probes.log").write_text("\n".join(probes()) + "\n")
        save(folder / "final-pod.json", get("pod", "demo"))
        save(folder / "final-slices.json", get("endpointslices", "-l", "kubernetes.io/service-name=demo"))
        save(folder / "events.json", get("events"))
        return results


results = []
for trial in (1, 2):
    results.append(observe(trial))
    save(root / "summary.json", results)
