package main

import (
	"encoding/json"
	"os"
	"reflect"
	"strings"
	"testing"
)

func fixture(t *testing.T) Inputs {
	t.Helper()
	b, err := os.ReadFile("scenario.json")
	if err != nil {
		t.Fatal(err)
	}
	var cfg Inputs
	if err := json.Unmarshal(b, &cfg); err != nil {
		t.Fatal(err)
	}
	return cfg
}

func samples(r Report) []Record {
	var out []Record
	for _, e := range r.Events {
		if e.Kind == request {
			out = append(out, e)
		}
	}
	return out
}

func TestNormalFaultRecovery(t *testing.T) {
	r, err := run(fixture(t), 4096)
	if err != nil {
		t.Fatal(err)
	}
	checks := samples(r)
	var visible []bool
	for _, e := range checks {
		if !*e.PodHTTP || e.After.Restarts != 0 || e.After.PodReady != e.After.EndpointReady {
			t.Fatalf("unexpected stable state: %+v", e)
		}
		visible = append(visible, *e.SvcHTTP)
	}
	if want := []bool{true, true, false, true}; !reflect.DeepEqual(visible, want) {
		t.Fatalf("Service results = %v, want %v", visible, want)
	}
	var loss []kind
	for _, e := range r.Events {
		if (e.Before.PodReady && !e.After.PodReady) ||
			(e.Before.EndpointReady && !e.After.EndpointReady) ||
			(e.Before.ServiceRoute && !e.After.ServiceRoute) {
			loss = append(loss, e.Kind)
		}
	}
	if want := []kind{probe, slice, route}; !reflect.DeepEqual(loss, want) {
		t.Fatalf("loss sequence = %v, want %v", loss, want)
	}
}

func TestSameTimestampAndShortFault(t *testing.T) {
	cfg := fixture(t)
	cfg.FirstJitterMS = 0
	cfg.Actions = []Action{{2000, string(fault)}, {2000, string(request)}, {4000, string(restore)}}
	r, err := run(cfg, 4096)
	if err != nil {
		t.Fatal(err)
	}
	var atTwo []kind
	for _, e := range r.Events {
		if e.AtMS == 2000 {
			atTwo = append(atTwo, e.Kind)
		}
		if e.AtMS > 0 && e.Before.PodReady && !e.After.PodReady {
			t.Fatalf("one failed probe dropped readiness: %+v", e)
		}
	}
	if want := []kind{fault, probe, request}; !reflect.DeepEqual(atTwo, want) ||
		!samples(r)[0].After.PodReady || samples(r)[0].After.FailureStreak != 1 {
		t.Fatalf("same time result: %v, %+v", atTwo, samples(r))
	}
}

func TestLateReconcileReadsLatestState(t *testing.T) {
	cfg := fixture(t)
	cfg.FirstJitterMS = 0
	cfg.SliceDelayMS = 2500
	cfg.Failures = 1
	cfg.Actions = []Action{{3000, string(fault)}, {5000, string(restore)}}
	r, err := run(cfg, 4096)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range r.Events {
		if e.Kind == slice && e.AtMS == 6500 {
			if e.Before.PodReady && e.After.EndpointReady && len(e.Parents) == 2 {
				return
			}
			t.Fatalf("delayed reconcile applied stale state or dropped a cause: %+v", e)
		}
	}
	t.Fatal("missing delayed reconcile")
}

func TestReplayAndSeed(t *testing.T) {
	cfg := fixture(t)
	a, err := run(cfg, 4096)
	if err != nil {
		t.Fatal(err)
	}
	b, err := run(cfg, 4096)
	if err != nil || !reflect.DeepEqual(a, b) {
		t.Fatal("same scenario produced different output", err)
	}
	cfg.Seed = 43
	c, err := run(cfg, 4096)
	if err != nil || a.Events[1].AtMS == c.Events[1].AtMS {
		t.Fatal("first probe jitter did not reflect changed seed", err)
	}
}

func TestHorizonBudgetAndInputs(t *testing.T) {
	cfg := fixture(t)
	if _, err := run(cfg, 2); err == nil || !strings.Contains(err.Error(), "event budget") {
		t.Fatalf("budget should fail, got %v", err)
	}

	cfg.HorizonMS = 2000
	cfg.FirstJitterMS = 0
	cfg.Actions = []Action{{2000, string(request)}}
	r, err := run(cfg, 4096)
	if err != nil || len(r.Events) == 0 || r.Events[len(r.Events)-1].AtMS != 2000 {
		t.Fatalf("horizon should include events at its boundary, got %+v, %v", r, err)
	}

	cfg.Actions = []Action{{0, "unknown"}}
	if _, err := run(cfg, 4096); err == nil {
		t.Fatal("unknown action accepted")
	}
	cfg.Actions = nil
	cfg.RouteDelayMS = 0
	if _, err := run(cfg, 4096); err == nil {
		t.Fatal("zero propagation delay accepted")
	}
}
