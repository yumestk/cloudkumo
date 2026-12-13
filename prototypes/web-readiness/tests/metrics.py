"""Summarize local browser reports and candidate bundle sizes without editing evidence."""
import gzip
import json
from pathlib import Path
import statistics
import sys

dist, evidence = map(Path, sys.argv[1:])
shared = [dist / "prototypes/web-readiness/src" / name for name in ("client.js", "contract.js", "worker.js")]
candidates = {
    "ts": [dist / "spikes/runtime-typescript/engine.js"],
    "go": [dist / "prototypes/web-readiness/src" / name for name in ("runtime.wasm", "wasm_exec.js")],
}


def sizes(files):
    contents = [path.read_bytes() for path in files]
    return {"raw_bytes": sum(map(len, contents)), "gzip_bytes": sum(len(gzip.compress(c, mtime=0)) for c in contents)}


def stats(values):
    return {"n": len(values), "min": round(min(values), 3), "median": round(statistics.median(values), 3),
            "max": round(max(values), 3)} if values else {"n": 0}


summary = {"shared_assets": sizes(shared), "candidate_assets": {k: sizes(v) for k, v in candidates.items()},
           "browsers": {}}
for browser in ("chrome", "safari"):
    report = json.loads((evidence / f"{browser}-benchmark.json").read_text())
    assert report["parity"], (browser, report.get("error"))
    rows = {}
    for engine, measurement in report["measurements"].items():
        rows[engine] = {
            "new_worker_first_event_ms": stats(report["start_ms"][engine]),
            "first_sample_ms": round(report["start_ms"][engine][0], 3),
            "warm_init_and_step_ms": stats([a["rtt"] + b["rtt"] for a, b in zip(measurement["reset"], measurement["step"])]),
            "step_rtt_ms": stats([x["rtt"] for x in measurement["step"]]),
            "batch64_rtt_ms": stats([x["rtt"] for x in measurement["batch64"]]),
            "batch64_compute_ms": stats([x["compute"] for x in measurement["batch64"]]),
            "batch64_noncompute_ms": stats([max(0, x["rtt"] - x["compute"]) for x in measurement["batch64"]]),
            "batch64_reply_bytes": stats([x["bytes"] for x in measurement["batch64"]]),
            "terminate_inflight_ms": stats(measurement["cancellation_ms"]),
            "heartbeat_gap_ms": stats(measurement["heartbeat_gaps_ms"]),
            "frame_gap_ms": stats(measurement["frame_gaps_ms"]),
            "application_smoke": report["ui_smoke"][engine],
        }
    summary["browsers"][browser] = rows
print(json.dumps(summary, indent=2, ensure_ascii=False))
