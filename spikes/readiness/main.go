package main

import (
	"container/heap"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"math/rand/v2"
	"os"
)

const model = "readiness-spike/v1"

type Inputs struct {
	Seed          uint64   `json:"seed"`
	HorizonMS     int      `json:"horizon_ms"`
	PeriodMS      int      `json:"period_ms"`
	FirstJitterMS int      `json:"first_probe_jitter_ms"`
	Failures      int      `json:"failure_threshold"`
	Successes     int      `json:"success_threshold"`
	SliceDelayMS  int      `json:"slice_delay_ms"`
	RouteDelayMS  int      `json:"route_delay_ms"`
	Actions       []Action `json:"actions"`
}

type Action struct {
	AtMS int    `json:"at_ms"`
	Kind string `json:"kind"`
}

type kind string

const (
	start   kind = "pod_running"
	fault   kind = "readiness_fault"
	restore kind = "readiness_restored"
	probe   kind = "readiness_probe"
	slice   kind = "endpoint_reconcile"
	route   kind = "service_sync"
	request kind = "request_sample"
)

func priority(k kind) int {
	switch k {
	case start:
		return 0
	case fault, restore:
		return 1
	case request:
		return 3
	default:
		return 2
	}
}

type event struct {
	at   int
	id   int
	k    kind
	from int
}

type queue []event

func (q queue) Len() int { return len(q) }
func (q queue) Less(i, j int) bool {
	a, b := q[i], q[j]
	if a.at != b.at {
		return a.at < b.at
	}
	if priority(a.k) != priority(b.k) {
		return priority(a.k) < priority(b.k)
	}
	return a.id < b.id
}
func (q queue) Swap(i, j int) { q[i], q[j] = q[j], q[i] }
func (q *queue) Push(x any)   { *q = append(*q, x.(event)) }
func (q *queue) Pop() any {
	last := len(*q) - 1
	e := (*q)[last]
	*q = (*q)[:last]
	return e
}

type State struct {
	Running       bool `json:"running"`
	HealthRespond bool `json:"readiness_http_ok"`
	PodReady      bool `json:"pod_ready"`
	EndpointReady bool `json:"endpoint_ready"`
	ServiceRoute  bool `json:"service_route"`
	SuccessStreak int  `json:"success_streak"`
	FailureStreak int  `json:"failure_streak"`
	Restarts      int  `json:"restarts"`
}

type Record struct {
	ID      int    `json:"id"`
	AtMS    int    `json:"at_ms"`
	Kind    kind   `json:"kind"`
	Parents []int  `json:"parents"`
	Reason  string `json:"reason"`
	Before  State  `json:"before"`
	After   State  `json:"after"`
	PodHTTP *bool  `json:"pod_http_ok,omitempty"`
	SvcHTTP *bool  `json:"service_http_ok,omitempty"`
}

type Report struct {
	Source string   `json:"source"`
	Model  string   `json:"model"`
	Input  Inputs   `json:"input"`
	Events []Record `json:"events"`
}

type machine struct {
	cfg               Inputs
	pending           queue
	state             State
	now, nextID       int
	healthID, probeID int
	podID, sliceID    int
	routeID           int
}

func (cfg Inputs) validate() error {
	if cfg.HorizonMS < 1 || cfg.HorizonMS > 60000 ||
		cfg.PeriodMS < 1 || cfg.PeriodMS > cfg.HorizonMS ||
		cfg.FirstJitterMS < 0 || cfg.FirstJitterMS >= cfg.PeriodMS ||
		cfg.SliceDelayMS < 1 || cfg.SliceDelayMS > cfg.HorizonMS ||
		cfg.RouteDelayMS < 1 || cfg.RouteDelayMS > cfg.HorizonMS ||
		cfg.Failures < 1 || cfg.Failures > 20 || cfg.Successes < 1 || cfg.Successes > 20 ||
		len(cfg.Actions) > 128 {
		return errors.New("invalid horizon, period, jitter, threshold, delay or action count")
	}
	for _, action := range cfg.Actions {
		if action.AtMS < 0 || action.AtMS > cfg.HorizonMS {
			return fmt.Errorf("action time out of range: %d", action.AtMS)
		}
		switch kind(action.Kind) {
		case fault, restore, request:
		default:
			return fmt.Errorf("unknown action: %q", action.Kind)
		}
	}
	return nil
}

func (m *machine) schedule(at int, k kind, from int) {
	if at < m.now {
		panic("model attempted to schedule in the past")
	}
	m.nextID++
	heap.Push(&m.pending, event{at: at, id: m.nextID, k: k, from: from})
}

func (r *Record) cause(id int) {
	if id == 0 {
		return
	}
	for _, parent := range r.Parents {
		if parent == id {
			return
		}
	}
	r.Parents = append(r.Parents, id)
}

func (m *machine) step() Record {
	e := heap.Pop(&m.pending).(event)
	m.now = e.at
	s := &m.state
	r := Record{ID: e.id, AtMS: e.at, Kind: e.k, Before: *s, Parents: []int{}}
	r.cause(e.from)
	switch e.k {
	case start:
		s.Running = true
		s.HealthRespond = true
		m.healthID = e.id
		r.Reason = "单个容器已启动，等待 readiness 探针"
		rng := rand.New(rand.NewPCG(m.cfg.Seed, 0))
		m.schedule(m.now+rng.IntN(m.cfg.FirstJitterMS+1), probe, e.id)
	case fault, restore:
		s.HealthRespond = e.k == restore
		m.healthID = e.id
		r.Reason = "实验动作改变 /ready 的响应，容器仍在运行"
	case probe:
		r.cause(m.healthID)
		r.cause(m.probeID)
		m.probeID = e.id
		if s.HealthRespond {
			s.SuccessStreak = min(s.SuccessStreak+1, m.cfg.Successes)
			s.FailureStreak = 0
			if s.SuccessStreak >= m.cfg.Successes {
				s.PodReady = true
			}
			r.Reason = "/ready 成功，累计连续成功"
		} else {
			s.FailureStreak = min(s.FailureStreak+1, m.cfg.Failures)
			s.SuccessStreak = 0
			if s.FailureStreak >= m.cfg.Failures {
				s.PodReady = false
			}
			r.Reason = "/ready 失败，累计连续失败"
		}
		if s.PodReady != r.Before.PodReady {
			m.podID = e.id
			m.schedule(m.now+m.cfg.SliceDelayMS, slice, e.id)
		}
		m.schedule(m.now+m.cfg.PeriodMS, probe, e.id)
	case slice:
		r.cause(m.podID)
		s.EndpointReady = s.PodReady
		r.Reason = "EndpointSlice 控制器读取当前 Pod Ready 并更新端点条件"
		if s.EndpointReady != r.Before.EndpointReady {
			m.sliceID = e.id
			m.schedule(m.now+m.cfg.RouteDelayMS, route, e.id)
		}
	case route:
		r.cause(m.sliceID)
		s.ServiceRoute = s.EndpointReady
		m.routeID = e.id
		r.Reason = "Service 数据面同步当前端点是否可选"
	case request:
		r.cause(m.routeID)
		pod, service := s.Running, s.Running && s.ServiceRoute
		r.PodHTTP, r.SvcHTTP = &pod, &service
		r.Reason = "分别采样直连 Pod 与通过 Service 的新请求"
	}
	r.After = *s
	return r
}

func run(cfg Inputs, budget int) (Report, error) {
	if err := cfg.validate(); err != nil {
		return Report{}, err
	}
	m := machine{cfg: cfg}
	m.schedule(0, start, 0)
	for _, action := range cfg.Actions {
		m.schedule(action.AtMS, kind(action.Kind), 0)
	}
	report := Report{Source: "simulation", Model: model, Input: cfg}
	executed := make(map[int]bool)
	for len(m.pending) > 0 && m.pending[0].at <= cfg.HorizonMS {
		if len(report.Events) >= budget {
			return Report{}, fmt.Errorf("event budget %d exceeded at %d ms", budget, m.now)
		}
		prev := m.now
		r := m.step()
		s := r.After
		if r.AtMS < prev || s.Restarts != 0 || !s.Running || (s.SuccessStreak > 0 && s.FailureStreak > 0) {
			return Report{}, fmt.Errorf("state invariant violated at event %d", r.ID)
		}
		for _, cause := range r.Parents {
			if !executed[cause] {
				return Report{}, fmt.Errorf("cause %d has not executed for event %d", cause, r.ID)
			}
		}
		executed[r.ID] = true
		report.Events = append(report.Events, r)
	}
	return report, nil
}

func main() {
	path := flag.String("scenario", "scenario.json", "JSON scenario file")
	flag.Parse()
	if err := runFile(*path); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func runFile(path string) error {
	f, err := os.Open(path)
	if err != nil {
		return err
	}
	defer f.Close()
	decoder := json.NewDecoder(f)
	decoder.DisallowUnknownFields()
	var cfg Inputs
	if err := decoder.Decode(&cfg); err != nil {
		return err
	}
	if decoder.Decode(new(any)) != io.EOF {
		return errors.New("expected exactly one JSON scenario")
	}
	report, err := run(cfg, 4096)
	if err != nil {
		return err
	}
	encoder := json.NewEncoder(os.Stdout)
	encoder.SetIndent("", "  ")
	return encoder.Encode(report)
}
