"""Project captured Kind watch events and browser pulse fixtures onto independently expected states."""
from datetime import datetime
import json
from pathlib import Path
import sys

root, benchmark, result = map(Path, sys.argv[1:])
fixture = json.loads(benchmark.read_text())
assert fixture["parity"], "The browser comparison did not pass"
cases = {"single-failure": ("FS", []), "quick-recovery": ("FFS", [False, True]),
         "repeated": ("FFSSFFS", [False, True, False, True])}
report = []


def objects(path):
    for line in path.read_text().splitlines():
        yield json.loads(line)["object"]


for trial in sorted(root.glob("readiness-p1a-*")):
    pod = json.loads((trial / "final-pod.json").read_text())
    uid = pod["metadata"]["uid"]
    transitions = []
    for obj in objects(trial / "pods-watch.jsonstream"):
        if obj["metadata"]["name"] != "demo":
            continue
        assert obj["metadata"]["uid"] == uid
        assert all(c["restartCount"] == 0 for c in obj.get("status", {}).get("containerStatuses", []))
        for condition in obj.get("status", {}).get("conditions", []):
            if condition["type"] == "Ready":
                when = datetime.fromisoformat(condition["lastTransitionTime"]).timestamp()
                item = (when, condition["status"] == "True")
                if not transitions or transitions[-1] != item:
                    transitions.append(item)
    endpoint_changes = []
    for obj in objects(trial / "endpointslices-watch.jsonstream"):
        for endpoint in obj.get("endpoints") or []:
            assert endpoint["targetRef"]["uid"] == uid
            value = endpoint["conditions"]["ready"]
            if not endpoint_changes or endpoint_changes[-1] != value:
                endpoint_changes.append(value)
    assert endpoint_changes == [True, False, True, False, True, False, True]
    row = {}
    for name, (pattern, expected) in cases.items():
        outcome = json.loads((trial / f"{name}-outcome.json").read_text())
        assert outcome["verified"] == pattern
        times = [int(line.split()[0]) for line in outcome["probe_log"]]
        # Probe and Pod condition times have second precision. Ordered transitions have independent watchers.
        lower, upper = times[0], times[-1] + 1
        changes = [value for ts, value in transitions if lower <= ts <= upper]
        assert changes == expected, (trial, pattern, changes, expected)
        assert fixture["pulse_projection"][pattern]["transitions"] == expected
        requests = [line.split(maxsplit=3) for line in (trial / f"{name}-http.log").read_text().splitlines()]
        pod_ip = pod["status"]["podIP"]
        direct = [int(line[2]) for line in requests if line[1] == pod_ip]
        via = [int(line[2]) for line in requests if line[1] != pod_ip]
        assert direct and not any(direct) and via and via[-1] == 0
        if name == "single-failure":
            assert not any(via)
        row[name] = {"observed_probes": pattern, "kind_pod_ready_changes": changes,
                     "simulated_pod_ready_changes": expected, "pod_ip_requests": len(direct),
                     "service_requests": len(via), "service_nonzero_exit": sum(code != 0 for code in via)}
    report.append({"trial": trial.name, "endpoint_ready_sequence": endpoint_changes, "patterns": row})

assert len(report) == 2
result.write_text(json.dumps(report, indent=2) + "\n")
print("2 Kind repetitions matched independent probe/Pod Ready semantics and both candidate runtimes.")
