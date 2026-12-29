package main

import (
	"encoding/json"
	"net/http"
	"time"

	"github.com/lib/pq"
)

type PendingRedactionItem struct {
	ID                int64   `json:"id"`
	ReportID          int64   `json:"report_id"`
	RequestedBy       string  `json:"requested_by"`
	Reason            string  `json:"reason"`
	RedactName        bool    `json:"redact_name"`
	RedactPhone       bool    `json:"redact_phone"`
	RedactDescription bool    `json:"redact_description"`
	RedactFileIDs     []int64 `json:"redact_file_ids"`
	RequestedAt       string  `json:"requested_at"`
}

func GetPendingRedactionsHandler(w http.ResponseWriter, r *http.Request) {
	admin, ok := adminFromContext(r)
	if !ok || !hasSuperuserAccess(admin) {
		http.Error(w, "دسترسی غیرمجاز", http.StatusForbidden)
		return
	}

	rows, err := DB.Query(`
		SELECT id, report_id, requested_by, reason, redact_name, redact_phone, redact_description, redact_file_ids, requested_at
		FROM pending_redactions
		WHERE status = 'pending' AND requested_at > NOW() - INTERVAL '24 hours'
		ORDER BY requested_at ASC, id ASC`)
	if err != nil {
		http.Error(w, "خطای پایگاه داده", http.StatusInternalServerError)
		return
	}
	defer rows.Close()

	list := []PendingRedactionItem{}
	for rows.Next() {
		var item PendingRedactionItem
		var requestedAt time.Time
		if err := rows.Scan(&item.ID, &item.ReportID, &item.RequestedBy, &item.Reason,
			&item.RedactName, &item.RedactPhone, &item.RedactDescription, pq.Array(&item.RedactFileIDs), &requestedAt); err == nil {
			item.RequestedAt = requestedAt.Format(time.RFC3339)
			list = append(list, item)
		}
	}
	if err := rows.Err(); err != nil {
		http.Error(w, "خطای پایگاه داده", http.StatusInternalServerError)
		return
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(list)
}
