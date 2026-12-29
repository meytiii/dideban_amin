package main

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"
)

type SSEClient struct {
	id       string
	username string
	role     string
	send     chan []byte
}

type sseBroadcastMsg struct {
	targetRoles []string
	msg         []byte
}

type SSEBroker struct {
	mu         sync.RWMutex
	clients    map[*SSEClient]bool
	register   chan *SSEClient
	unregister chan *SSEClient
	broadcast  chan sseBroadcastMsg
	quit       chan struct{}
}

var GlobalSSEBroker = NewSSEBroker()

func NewSSEBroker() *SSEBroker {
	b := &SSEBroker{
		clients:    make(map[*SSEClient]bool),
		register:   make(chan *SSEClient, 128),
		unregister: make(chan *SSEClient, 128),
		broadcast:  make(chan sseBroadcastMsg, 128),
		quit:       make(chan struct{}),
	}
	go b.run()
	return b
}

func (b *SSEBroker) run() {
	for {
		select {
		case <-b.quit:
			b.mu.Lock()
			for client := range b.clients {
				close(client.send)
				delete(b.clients, client)
			}
			b.mu.Unlock()
			return

		case client := <-b.register:
			b.mu.Lock()
			b.clients[client] = true
			b.mu.Unlock()

		case client := <-b.unregister:
			b.mu.Lock()
			if _, ok := b.clients[client]; ok {
				delete(b.clients, client)
				close(client.send)
			}
			b.mu.Unlock()

		case bm := <-b.broadcast:
			b.mu.RLock()
			for client := range b.clients {
				if len(bm.targetRoles) > 0 {
					matched := false
					for _, r := range bm.targetRoles {
						if client.role == r {
							matched = true
							break
						}
					}
					if !matched {
						continue
					}
				}
				select {
				case client.send <- bm.msg:
				default:
				}
			}
			b.mu.RUnlock()
		}
	}
}

func (b *SSEBroker) Close() {
	close(b.quit)
}

func (b *SSEBroker) Broadcast(eventName string, data interface{}) {
	b.BroadcastToRoles(nil, eventName, data)
}

func (b *SSEBroker) BroadcastToRoles(roles []string, eventName string, data interface{}) {
	raw, err := json.Marshal(data)
	if err != nil {
		raw = []byte("{}")
	}
	msg := []byte(fmt.Sprintf("event: %s\ndata: %s\n\n", eventName, string(raw)))

	select {
	case b.broadcast <- sseBroadcastMsg{targetRoles: roles, msg: msg}:
	default:
	}
}

func (b *SSEBroker) BroadcastNewReport(reportID int64) {
	b.BroadcastToRoles([]string{"superuser", "raees_herasat"}, "new_report", map[string]interface{}{"report_id": reportID})
}

func (b *SSEBroker) BroadcastNewMessage(reportID int64) {
	b.BroadcastToRoles([]string{"superuser", "raees_herasat", "edare_kol"}, "new_message", map[string]interface{}{"report_id": reportID})
}

func (b *SSEBroker) BroadcastRegionalResponse(reportID int64) {
	b.BroadcastToRoles([]string{"superuser", "raees_herasat", "edare_kol"}, "regional_response", map[string]interface{}{"report_id": reportID})
}

func (b *SSEBroker) BroadcastSessionRevoked(username, tokenHash string, reason ...string) {
	r := "CONCURRENT_LOGIN"
	if len(reason) > 0 && reason[0] != "" {
		r = reason[0]
	}

	targetData, _ := json.Marshal(map[string]string{
		"reason": r,
	})
	targetMsg := []byte(fmt.Sprintf("event: session_revoked\ndata: %s\n\n", string(targetData)))

	superData, _ := json.Marshal(map[string]string{
		"username":           username,
		"revoked_token_hash": tokenHash,
		"reason":             r,
	})
	superMsg := []byte(fmt.Sprintf("event: session_revoked\ndata: %s\n\n", string(superData)))

	b.mu.RLock()
	defer b.mu.RUnlock()

	for client := range b.clients {
		if client.id == tokenHash {
			select {
			case client.send <- targetMsg:
			default:
			}
		} else if client.role == "superuser" || client.role == "raees_herasat" {
			select {
			case client.send <- superMsg:
			default:
			}
		}
	}
}

func AdminEventsHandler(w http.ResponseWriter, r *http.Request) {
	flusher, ok := w.(http.Flusher)
	if !ok {
		http.Error(w, "Streaming unsupported", http.StatusInternalServerError)
		return
	}

	admin, ok := adminFromContext(r)
	if !ok || admin.Username == "" {
		http.Error(w, "Unauthorized", http.StatusUnauthorized)
		return
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	client := &SSEClient{
		id:       hashToken(admin.Token),
		username: admin.Username,
		role:     admin.Role,
		send:     make(chan []byte, 32),
	}

	select {
	case GlobalSSEBroker.register <- client:
	default:
		http.Error(w, "Broker busy", http.StatusServiceUnavailable)
		return
	}
	defer func() {
		select {
		case GlobalSSEBroker.unregister <- client:
		default:
			go func() {
				GlobalSSEBroker.unregister <- client
			}()
		}
	}()

	rc := http.NewResponseController(w)
	_ = rc.SetWriteDeadline(time.Time{})

	flusher.Flush()

	heartbeatTicker := time.NewTicker(15 * time.Second)
	defer heartbeatTicker.Stop()

	for {
		select {
		case <-r.Context().Done():
			return

		case <-heartbeatTicker.C:
			if _, exists := Sessions.Get(admin.Token); !exists {
				return
			}
			_ = rc.SetWriteDeadline(time.Time{})
			_, err := w.Write([]byte("event: heartbeat\ndata: {}\n\n"))
			if err != nil {
				return
			}
			flusher.Flush()

		case msg, ok := <-client.send:
			if !ok {
				return
			}
			_ = rc.SetWriteDeadline(time.Time{})
			_, err := w.Write(msg)
			if err != nil {
				return
			}
			flusher.Flush()
			if strings.Contains(string(msg), "event: session_revoked") && !strings.Contains(string(msg), "revoked_token_hash") {
				return
			}
		}
	}
}
