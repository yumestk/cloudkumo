"""Compare independently expected stable states in raw Kubernetes and simulator captures."""

import json
import pathlib
import sys

real = pathlib.Path(sys.argv[1])
simulation = pathlib.Path(sys.argv[2])
expected = {"normal": (True, True, True, True), "fault": (False, False, True, False),
            "recovery": (True, True, True, True)}


def read(path):
    return json.loads(path.read_text())


def require(actual, target, description):
    if actual != target:
        raise SystemExit(f"{description}: observed {actual!r}, expected {target!r}")


trials = read(real / "summary.json")
require([t["trial"] for t in trials], [1, 2, 3], "observed trials")
for t in trials:
    folder = real / f'readiness-{t["trial"]}'
    uid = read(folder / "normal-pod.json")["metadata"]["uid"]
    for stage, expected_state in expected.items():
        pod = read(folder / f"{stage}-pod.json")
        require((pod["metadata"]["uid"], pod["status"]["phase"],
                 pod["status"]["containerStatuses"][0]["restartCount"]), (uid, "Running", 0),
                f"{folder.name}/{stage} pod identity")
        ready, = [c["status"] == "True" for c in pod["status"]["conditions"] if c["type"] == "Ready"]
        endpoint, = [e["conditions"] for s in read(folder / f"{stage}-slices.json")["items"]
                     for e in s["endpoints"] if e["targetRef"]["uid"] == uid]
        require(endpoint["terminating"], False, f"{folder.name}/{stage} endpoint terminating")
        require(endpoint["serving"], endpoint["ready"], f"{folder.name}/{stage} endpoint serving")
        http = read(folder / f"{stage}-http.json")
        direct = [a for a in http if a["target"] == "PodIP"][-1]
        service = [a for a in http if a["target"] == "Service"][-1]
        success = lambda a: a["rc"] == 0 and a["stdout"].strip() == "body-ok"
        if stage == "fault":
            require((service["rc"], service["stdout"].strip(), "connection refused" in service["stderr"].lower()
                     or "timed out" in service["stderr"].lower()), (1, "", True), f"{folder.name} Service fault")
        observed = ready, endpoint["ready"], success(direct), success(service)
        require(observed, expected_state, f"{folder.name}/{stage}")
    events = read(folder / "events.json")["items"]
    require(any(e["involvedObject"].get("uid") == uid and e["reason"] == "Unhealthy"
                and "readiness probe failed" in e["message"].lower() and "404" in e["message"] for e in events),
            True, f"{folder.name} readiness Event")
    print(f"{folder.name}: stable states and HTTP matched; same Running Pod, zero restarts, readiness 404 Event")

report = read(simulation)
require(report["source"], "simulation", "model provenance")
samples = {e["at_ms"]: e for e in report["events"] if e["kind"] == "request_sample"}
for (stage, expected_state), sample_ms in zip(expected.items(), (1500, 8000, 12000)):
    event = samples[sample_ms]
    state = event["after"]
    require((state["running"], state["restarts"]), (True, 0), f"simulation/{stage} pod identity")
    require((state["pod_ready"], state["endpoint_ready"], event["pod_http_ok"], event["service_http_ok"]),
            expected_state, f"simulation/{stage}")
print("simulation: all three stable state projections agreed; virtual and observed times were not compared")
