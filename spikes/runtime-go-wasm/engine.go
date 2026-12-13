package main

// The heap and readiness transition rules carry forward the Phase 0 CLI model.
// The Phase 1A session protocol and portable first-probe PRNG are defined in runtime-contract.md.
import (
	"container/heap"
	"errors"
)

type Inputs struct {
	Budget        int      `json:"budget"`
	Seed          uint64   `json:"seed"`
	HorizonMS     int      `json:"horizon_ms"`
	PeriodMS      int      `json:"period_ms"`
	FirstJitterMS int      `json:"jitter_ms"`
	Failures      int      `json:"failure_threshold"`
	Successes     int      `json:"success_threshold"`
	SliceDelayMS  int      `json:"slice_delay_ms"`
	RouteDelayMS  int      `json:"route_delay_ms"`
	Actions       []Action `json:"actions"`
}

type Action struct {
	After int    `json:"after"`
	Kind  string `json:"kind"`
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
	ID      int     `json:"id"`
	AtMS    int     `json:"at_ms"`
	Kind    kind    `json:"kind"`
	Index   int     `json:"index"`
	Causes  []Cause `json:"causes"`
	Reason  string  `json:"reason"`
	Before  State   `json:"before"`
	After   State   `json:"after"`
	PodHTTP *bool   `json:"pod_http_ok,omitempty"`
	SvcHTTP *bool   `json:"service_http_ok,omitempty"`
}

type Cause struct {
	ID   int    `json:"id"`
	Role string `json:"role"`
}

type machine struct {
	count, nextAction, startID int
	done                       bool
	failure                    string
	executed                   map[int]bool
	cfg                        Inputs
	pending                    queue
	state                      State
	now, nextID                int
	healthID, probeID          int
	podID, sliceID             int
	routeID                    int
}

func (m *machine) schedule(at int, k kind, from int) {
	if at < m.now {
		panic("model attempted to schedule in the past")
	}
	m.nextID++
	heap.Push(&m.pending, event{at: at, id: m.nextID, k: k, from: from})
}

func (r *Record) cause(id int, role string) {
	if id != 0 {
		r.Causes = append(r.Causes, Cause{id, role})
	}
}

func (m *machine) step() Record {
	e := heap.Pop(&m.pending).(event)
	m.now = e.at
	s := &m.state
	r := Record{ID: e.id, AtMS: e.at, Kind: e.k, Before: *s, Causes: []Cause{}, Reason: string(e.k), Index: m.count + 1}
	r.cause(e.from, "trigger")
	switch e.k {
	case start:
		s.Running = true
		s.HealthRespond = true
		m.healthID, m.startID = e.id, e.id
		x := uint32(m.cfg.Seed)
		if x == 0 {
			x = 0x6d2b79f5
		}
		x ^= x << 13
		x ^= x >> 17
		x ^= x << 5
		m.schedule(m.now+int(x%uint32(m.cfg.FirstJitterMS+1)), probe, e.id)
	case fault, restore:
		s.HealthRespond = e.k == restore
		m.healthID = e.id
	case probe:
		r.cause(m.healthID, "health")
		r.cause(m.probeID, "previous_probe")
		m.probeID = e.id
		if s.HealthRespond {
			s.SuccessStreak = min(s.SuccessStreak+1, m.cfg.Successes)
			s.FailureStreak = 0
			if s.SuccessStreak >= m.cfg.Successes {
				s.PodReady = true
			}
			r.Reason = "probe_success"
		} else {
			s.FailureStreak = min(s.FailureStreak+1, m.cfg.Failures)
			s.SuccessStreak = 0
			if s.FailureStreak >= m.cfg.Failures {
				s.PodReady = false
			}
			r.Reason = "probe_failure"
		}
		if s.PodReady != r.Before.PodReady {
			m.podID = e.id
			m.schedule(m.now+m.cfg.SliceDelayMS, slice, e.id)
		}
		m.schedule(m.now+m.cfg.PeriodMS, probe, e.id)
	case slice:
		r.cause(m.podID, "read")
		s.EndpointReady = s.PodReady
		if s.EndpointReady != r.Before.EndpointReady {
			m.sliceID = e.id
			m.schedule(m.now+m.cfg.RouteDelayMS, route, e.id)
		}
	case route:
		r.cause(m.sliceID, "read")
		s.ServiceRoute = s.EndpointReady
		m.routeID = e.id
	case request:
		if m.routeID == 0 {
			r.cause(m.startID, "initial")
			r.Reason = "initial_route_empty"
		} else {
			r.cause(m.routeID, "read")
		}
		pod, service := s.Running, s.Running && s.ServiceRoute
		r.PodHTTP, r.SvcHTTP = &pod, &service
	}
	r.After = *s
	return r
}

type Command struct {
	Op       string `json:"op"`
	Scenario Inputs `json:"scenario"`
	Count    int    `json:"count"`
	Kind     string `json:"kind"`
}

type Result struct {
	Events []Record `json:"events"`
	Count  int      `json:"count"`
	At     int      `json:"at_ms"`
	Done   bool     `json:"done"`
	State  State    `json:"state"`
	Error  string   `json:"error,omitempty"`
}

type session struct {
	model *machine
}

func (s *session) dispatch(command Command) (Result, error) {
	if command.Op == "init" {
		s.model = &machine{cfg: command.Scenario, executed: make(map[int]bool)}
		s.model.schedule(0, start, 0)
	}
	m := s.model
	if m == nil {
		return Result{}, errors.New("请先开启实验")
	}
	out := []Record{}
	switch command.Op {
	case "act":
		if m.done || m.count >= m.cfg.Budget {
			return Result{}, errors.New("本轮已经结束，请重置")
		}
		actions := m.cfg.Actions
		if len(actions) > 0 && actions[len(actions)-1].After > m.count {
			return Result{}, errors.New("请先重放已录制的动作")
		}
		if len(actions) >= 128 {
			return Result{}, errors.New("本轮动作已达上限")
		}
		m.cfg.Actions = append(actions, Action{m.count, command.Kind})
	case "step":
		for i := 0; i < command.Count && !m.done; i++ {
			for m.nextAction < len(m.cfg.Actions) && m.cfg.Actions[m.nextAction].After == m.count {
				m.schedule(m.now, kind(m.cfg.Actions[m.nextAction].Kind), 0)
				m.nextAction++
			}
			if len(m.pending) == 0 || m.pending[0].at > m.cfg.HorizonMS {
				m.done = true
				if m.nextAction < len(m.cfg.Actions) {
					m.failure = "录制动作的游标超出场景终点"
				}
				break
			}
			if m.count >= m.cfg.Budget {
				m.done = true
				m.failure = "事件预算耗尽"
				break
			}
			r := m.step()
			if !r.After.Running || r.After.Restarts != 0 || (r.After.SuccessStreak > 0 && r.After.FailureStreak > 0) {
				return Result{}, errors.New("模型状态或因果引用不满足不变量")
			}
			for _, cause := range r.Causes {
				if !m.executed[cause.ID] {
					return Result{}, errors.New("模型状态或因果引用不满足不变量")
				}
			}
			m.executed[r.ID] = true
			m.count++
			out = append(out, r)
		}
	}
	return Result{out, m.count, m.now, m.done, m.state, m.failure}, nil
}
