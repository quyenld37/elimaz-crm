package httpapi

import (
	"context"
	"fmt"
	"net/http"

	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/conversation"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/platform/queue"
)

// Chăm sóc khách: việc, kết quả, kịch bản, lịch sử (docs/plan/cham-soc-khach.md). Quyền customer.care.* ở route; đơn, hội thoại của việc chỉ hiện
// theo giới hạn xem đơn và Page của người gọi.

func (h *handler) careWriter() conversation.CareWriter {
	return conversation.CareWriter{
		Customers: customer.Writer{Events: h.d.Events, Queue: queue.NewQueue(), Realtime: h.d.Realtime}, Bus: h.d.Realtime,
	}
}

// careRead chạy fn trong tx chỉ đọc với người gọi và trả kết quả của nó.
func careRead[T any](ctx context.Context, h *handler, what string, fn func(tx pgx.Tx, u identity.AuthUser) (T, error)) (T, error) { //nolint:ireturn // trả đúng kiểu T của fn
	var out T
	u, ok := authUser(ctx)
	if !ok {
		return out, errNoAuthUser
	}
	if err := h.catalogRead(ctx, func(tx pgx.Tx) error {
		var err error
		out, err = fn(tx, u)
		return err
	}); err != nil {
		return out, fmt.Errorf("%s: %w", what, err)
	}
	return out, nil
}

// careWrite chạy fn trong refusableWrite và trả thân đã lưu theo khóa chống trùng.
func careWrite[T any](ctx context.Context, h *handler, status int, what string, fn func(tx pgx.Tx, u identity.AuthUser) (*T, error)) (*T, error) {
	out, err := h.refusableWrite(ctx, status, isConversationRefusal, what, func(tx pgx.Tx, u identity.AuthUser) (any, error) {
		v, err := fn(tx, u)
		if err != nil {
			return nil, err
		}
		return v, nil
	})
	if err != nil {
		return nil, err
	}
	return out.(*T), nil //nolint:forcetypeassert // fn trên trả *T
}

// ListCareTasks (GET /api/v1/care/tasks): việc đang mở, mỗi trang kèm số việc của ba nhóm trên cả danh sách đã lọc.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCareTasks(ctx context.Context, params gen.ListCareTasksParams) (gen.ListCareTasksRes, error) {
	return careRead(ctx, h, "việc chăm sóc", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareTaskPage, error) {
		p, err := conversation.ListCareTasks(ctx, tx, u, conversation.CareTaskFilter{
			Kind: string(params.Kind.Or("")), Q: params.Q.Or(""), Cursor: params.Cursor.Or(""), By: optUUID(params.By),
			Limit: int(params.Limit.Or(0)),
		}, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		out := &gen.CareTaskPage{Items: careTasksOut(p.Items), Counts: careCountsOut(p.Counts)}
		if p.NextCursor != "" {
			out.NextCursor = gen.NewOptString(p.NextCursor)
		}
		return out, nil
	})
}

// CountCareTasks (GET /api/v1/care/tasks/count): số việc quá hạn, hôm nay.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CountCareTasks(ctx context.Context) (gen.CountCareTasksRes, error) {
	return careRead(ctx, h, "đếm việc chăm sóc", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareCounts, error) {
		n, err := conversation.CountCareTasks(ctx, tx, h.now())
		out := careCountsOut(n)
		return &out, err //nolint:wrapcheck // careRead bọc
	})
}

// CreateCareTask (POST /api/v1/care/tasks): thêm một việc. Khách đang có việc cùng loại → 409 care_task_exists; không muốn
// liên hệ → 409 customer_do_not_contact; việc mời mua mà không nhận quảng cáo → 409 customer_no_ads.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateCareTask(ctx context.Context, req *gen.CreateCareTaskRequest, _ gen.CreateCareTaskParams) (gen.CreateCareTaskRes, error) {
	return careWrite(ctx, h, http.StatusCreated, "thêm việc chăm sóc", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareTask, error) {
		t, err := h.careWriter().CreateTask(ctx, tx, u, conversation.CareTaskInput{
			CustomerID: req.CustomerId, Kind: string(req.Kind), DueDay: req.DueDay, Note: req.Note.Or(""), RequestID: RequestID(ctx),
		}, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel
		}
		out := careTaskOut(t)
		return &out, nil
	})
}

// GetCareTask (GET /api/v1/care/tasks/{id}): một việc, cả khi đã xong (kèm người làm và kết quả).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetCareTask(ctx context.Context, params gen.GetCareTaskParams) (gen.GetCareTaskRes, error) {
	return careRead(ctx, h, "đọc việc chăm sóc", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareTaskDetail, error) {
		d, err := conversation.GetCareTask(ctx, tx, u, params.ID, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		t := careTaskOut(d.Task)
		out := &gen.CareTaskDetail{
			ID: t.ID, Kind: t.Kind, Customer: t.Customer, Order: t.Order, Note: t.Note, DueAt: t.DueAt, AllDay: t.AllDay,
			Missed: t.Missed, Chat: t.Chat, Last: t.Last, Status: gen.CareTaskDetailStatusDone, Hint: d.Hint,
			Stats:  gen.CareCustomerStats{DeliveredCount: d.Customer.DeliveredCount, ReturnedCount: d.Customer.ReturnedCount},
			Recent: careResultsOut(d.Recent), Viewers: d.Viewers, OtherOpen: d.OtherOpen,
		}
		if d.Open {
			out.Status = gen.CareTaskDetailStatusOpen
		}
		return out, nil
	})
}

// TouchCareTask (POST /api/v1/care/tasks/{id}/presence): nhịp "đang mở việc này".
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) TouchCareTask(ctx context.Context, params gen.TouchCareTaskParams) (gen.TouchCareTaskRes, error) {
	if _, err := h.refusableWrite(ctx, http.StatusNoContent, isConversationRefusal, "ghi người đang mở việc",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			return nil, conversation.TouchCareTask(ctx, tx, u, params.ID, h.now())
		}); err != nil {
		return nil, err
	}
	return &gen.TouchCareTaskNoContent{}, nil
}

// ListCareStaff (GET /api/v1/care/staff): người có ghi chăm sóc gần đây.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCareStaff(ctx context.Context) (gen.ListCareStaffRes, error) {
	return careRead(ctx, h, "người chăm sóc", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareStaffList, error) {
		list, err := conversation.ListCareStaff(ctx, tx, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		out := &gen.CareStaffList{Items: make([]gen.Actor, 0, len(list))}
		for _, s := range list {
			out.Items = append(out.Items, gen.Actor{ID: s.ID, Name: s.Name})
		}
		return out, nil
	})
}

func careResultInput(ctx context.Context, req *gen.CareResultRequest) conversation.CareResultInput {
	return conversation.CareResultInput{
		TaskID: optUUID(req.TaskId), CustomerID: req.CustomerId, Contact: string(req.Contact), Method: string(req.Method),
		ReasonID: req.ReasonId.Or(""), CallbackAt: optPtr(req.CallbackAt), Note: req.Note.Or(""), RequestID: RequestID(ctx),
	}
}

func careSavedOut(s conversation.CareSaved) *gen.CareResultSaved {
	return &gen.CareResultSaved{Result: careResultOut(s.Result), AskReturn: s.AskReturn}
}

// RecordCareResult (POST /api/v1/care/results): ghi một lần liên hệ. Việc người khác vừa làm xong → 409 already_processed.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) RecordCareResult(ctx context.Context, req *gen.CareResultRequest, _ gen.RecordCareResultParams) (gen.RecordCareResultRes, error) {
	return careWrite(ctx, h, http.StatusCreated, "ghi kết quả chăm sóc", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareResultSaved, error) {
		s, err := h.careWriter().Record(ctx, tx, u, careResultInput(ctx, req), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel
		}
		return careSavedOut(s), nil
	})
}

// EditCareResult (PUT /api/v1/care/results/{id}): sửa kết quả của mình trong ngày; không còn sửa được → 409
// care_result_locked.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) EditCareResult(ctx context.Context, req *gen.CareResultRequest, params gen.EditCareResultParams) (gen.EditCareResultRes, error) {
	return careWrite(ctx, h, http.StatusOK, "sửa kết quả chăm sóc", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareResultSaved, error) {
		s, err := h.careWriter().Edit(ctx, tx, u, params.ID, careResultInput(ctx, req), h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // sentinel
		}
		return careSavedOut(s), nil
	})
}

// ListCareHistory (GET /api/v1/care/history): các lần chăm sóc và cuộc gọi ghi ở Hộp chat, mới nhất trước.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCareHistory(ctx context.Context, params gen.ListCareHistoryParams) (gen.ListCareHistoryRes, error) {
	_, after, err := pageStart(ctx, params.Cursor)
	if err != nil {
		return nil, fmt.Errorf("lịch sử chăm sóc: %w", err)
	}
	return careRead(ctx, h, "lịch sử chăm sóc", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareResultPage, error) {
		items, next, err := conversation.ListCareHistory(ctx, tx, u, conversation.CareHistoryFilter{
			CustomerID: optUUID(params.CustomerId), Code: params.Code.Or(""), Q: params.Q.Or(""), Contact: string(params.Contact.Or("")),
			Method: string(params.Method.Or("")), ReasonID: params.ReasonId.Or(""), From: optPtr(params.CreatedFrom),
			To: optPtr(params.CreatedTo), After: after, Limit: int(params.Limit.Or(0)),
		}, h.now())
		if err != nil {
			return nil, err //nolint:wrapcheck // careRead bọc
		}
		out := &gen.CareResultPage{Items: careResultsOut(items)}
		if next != nil {
			out.NextCursor = gen.NewOptString(next.String())
		}
		return out, nil
	})
}

// ListCareRules (GET /api/v1/care/rules).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCareRules(ctx context.Context) (gen.ListCareRulesRes, error) {
	return careRead(ctx, h, "kịch bản chăm sóc", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareRules, error) {
		return careRulesOut(conversation.ListCareRules(ctx, tx))
	})
}

// UpdateCareRule (PUT /api/v1/care/rules/{key}): trả lại mọi kịch bản sau khi lưu.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateCareRule(ctx context.Context, req *gen.CareRuleRequest, params gen.UpdateCareRuleParams) (gen.UpdateCareRuleRes, error) {
	return careWrite(ctx, h, http.StatusOK, "sửa kịch bản chăm sóc", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareRules, error) {
		return careRulesOut(conversation.UpdateCareRule(ctx, tx, h.d.Realtime, u, string(params.Key), conversation.CareRuleInput{
			Enabled: req.Enabled, Days: req.Days, Hint: req.Hint, CloseOpen: req.CloseOpen, RequestID: RequestID(ctx),
		}, h.now()))
	})
}

// PreviewCareRule (GET /api/v1/care/rules/{key}/preview).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PreviewCareRule(ctx context.Context, params gen.PreviewCareRuleParams) (gen.PreviewCareRuleRes, error) {
	return careRead(ctx, h, "ước số việc chăm sóc", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareRulePreview, error) {
		n, err := conversation.PreviewCareRule(ctx, tx, string(params.Key), params.Days, h.now())
		return &gen.CareRulePreview{PerWeek: n}, err //nolint:wrapcheck // careRead bọc
	})
}

// SetCareWeeklyMax (PUT /api/v1/care/weekly-max).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SetCareWeeklyMax(ctx context.Context, req *gen.CareWeeklyMaxRequest, _ gen.SetCareWeeklyMaxParams) (gen.SetCareWeeklyMaxRes, error) {
	return careWrite(ctx, h, http.StatusOK, "đặt số lần liên hệ mỗi tuần", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareRules, error) {
		return careRulesOut(conversation.SetCareWeeklyMax(ctx, tx, u, req.WeeklyMax, RequestID(ctx), h.now()))
	})
}

// ListCareReasons (GET /api/v1/care/reasons).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListCareReasons(ctx context.Context) (gen.ListCareReasonsRes, error) {
	return careRead(ctx, h, "phản hồi chăm sóc", func(tx pgx.Tx, _ identity.AuthUser) (*gen.CareReasonList, error) {
		return careReasonsOut(conversation.ListCareReasons(ctx, tx))
	})
}

// saveCareReason thêm (id rỗng) hay sửa một phản hồi; trùng tên → 409 already_exists.
func (h *handler) saveCareReason(ctx context.Context, status int, id string, req *gen.CareReasonRequest) (*gen.CareReason, error) {
	return careWrite(ctx, h, status, "lưu phản hồi chăm sóc", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareReason, error) {
		r, err := conversation.SaveCareReason(ctx, tx, h.d.Realtime, u, conversation.CareReason{
			ID: id, Name: req.Name, Happy: req.Happy, Active: req.Active,
		}, RequestID(ctx), h.now())
		return &gen.CareReason{ID: r.ID, Name: r.Name, Happy: r.Happy, Active: r.Active}, err //nolint:wrapcheck // sentinel
	})
}

// CreateCareReason (POST /api/v1/care/reasons).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateCareReason(ctx context.Context, req *gen.CareReasonRequest, _ gen.CreateCareReasonParams) (gen.CreateCareReasonRes, error) {
	return h.saveCareReason(ctx, http.StatusCreated, "", req)
}

// UpdateCareReason (PUT /api/v1/care/reasons/{id}).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateCareReason(ctx context.Context, req *gen.CareReasonRequest, params gen.UpdateCareReasonParams) (gen.UpdateCareReasonRes, error) {
	return h.saveCareReason(ctx, http.StatusOK, params.ID, req)
}

// OrderCareReasons (PUT /api/v1/care/reason-order).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) OrderCareReasons(ctx context.Context, req *gen.CareReasonOrderRequest, _ gen.OrderCareReasonsParams) (gen.OrderCareReasonsRes, error) {
	return careWrite(ctx, h, http.StatusOK, "xếp phản hồi chăm sóc", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareReasonList, error) {
		return careReasonsOut(conversation.OrderCareReasons(ctx, tx, h.d.Realtime, u, req.Ids, RequestID(ctx), h.now()))
	})
}

// GetCareProfile (GET /api/v1/customers/{id}/care).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) GetCareProfile(ctx context.Context, params gen.GetCareProfileParams) (gen.GetCareProfileRes, error) {
	return careRead(ctx, h, "chăm sóc của khách", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareProfile, error) {
		return careProfileOut(conversation.GetCareProfile(ctx, tx, u, params.ID, h.now()))
	})
}

// SetCareFlags (PUT /api/v1/customers/{id}/care-flags, customer.write): bật cờ thì đóng luôn các việc không còn được làm.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) SetCareFlags(ctx context.Context, req *gen.CareFlagsRequest, params gen.SetCareFlagsParams) (gen.SetCareFlagsRes, error) {
	return careWrite(ctx, h, http.StatusOK, "đặt cờ liên hệ của khách", func(tx pgx.Tx, u identity.AuthUser) (*gen.CareProfile, error) {
		return careProfileOut(h.careWriter().SetFlags(ctx, tx, u, params.ID, req.DoNotContact, req.NoAds, RequestID(ctx), h.now()))
	})
}

func careCountsOut(n conversation.CareCounts) gen.CareCounts {
	return gen.CareCounts{Overdue: n.Overdue, Today: n.Today, Week: n.Week}
}

func careCustomerOut(c conversation.CareCustomer) gen.CareCustomer {
	out := gen.CareCustomer{ID: c.ID, Code: c.Code, Name: c.Name, Phone: nonEmpty(c.Phone)}
	if c.WrongPhone {
		out.WrongPhone = gen.NewOptBool(true)
	}
	return out
}

func careTasksOut(list []conversation.CareTask) []gen.CareTask {
	out := make([]gen.CareTask, 0, len(list))
	for _, t := range list {
		out = append(out, careTaskOut(t))
	}
	return out
}

func careTaskOut(t conversation.CareTask) gen.CareTask {
	out := gen.CareTask{
		ID: t.ID, Kind: gen.CareKind(t.Kind), Customer: careCustomerOut(t.Customer), Note: nonEmpty(t.Note), DueAt: t.DueAt,
		AllDay: t.AllDay, Missed: t.Missed,
	}
	if o := t.Order; o != nil {
		out.Order = gen.NewOptCareOrder(gen.CareOrder{
			ID: o.ID, Code: o.Code, Item: o.Item, MoreItems: o.MoreItems, At: o.At, Returned: o.Returned,
		})
	}
	if t.Chat != nil {
		out.Chat = gen.NewOptCareChat(gen.CareChat{ID: t.Chat.ID, OpenUntil: optTime(t.Chat.OpenUntil)})
	}
	if t.Last != nil {
		out.Last = gen.NewOptCareResult(careResultOut(*t.Last))
	}
	return out
}

func careResultsOut(list []conversation.CareResult) []gen.CareResult {
	out := make([]gen.CareResult, 0, len(list))
	for _, r := range list {
		out = append(out, careResultOut(r))
	}
	return out
}

func careResultOut(r conversation.CareResult) gen.CareResult {
	out := gen.CareResult{
		ID: r.ID, Customer: careCustomerOut(r.Customer), TaskId: optUUIDOut(r.TaskID), OrderCode: nonEmpty(r.OrderCode),
		Contact: gen.CareContact(r.Contact), Method: gen.CareMethod(r.Method), ReasonId: nonEmpty(r.ReasonID),
		ReasonName: nonEmpty(r.ReasonName), CallbackAt: optTime(r.CallbackAt), Note: nonEmpty(r.Note), ById: r.ByID, ByName: r.ByName,
		At: r.At, Editable: r.Editable,
	}
	if r.Happy != nil {
		out.Happy = gen.NewOptBool(*r.Happy)
	}
	if r.TaskID != nil {
		out.Missed = gen.NewOptInt(r.Missed)
	}
	if r.Kind != "" {
		out.Kind = gen.NewOptCareKind(gen.CareKind(r.Kind))
	}
	return out
}

func careRulesOut(r conversation.CareRules, err error) (*gen.CareRules, error) {
	if err != nil {
		return nil, err
	}
	out := &gen.CareRules{WeeklyMax: r.WeeklyMax, Items: make([]gen.CareRule, 0, len(r.Items))}
	for _, i := range r.Items {
		out.Items = append(out.Items, gen.CareRule{
			Key: gen.CareRuleKey(i.Key), Enabled: i.Enabled, Days: i.Days, Hint: i.Hint, OpenCount: i.OpenCount, GroupOff: gen.OptBool{Value: i.GroupOff, Set: i.GroupOff},
		})
	}
	return out, nil
}

func careReasonsOut(list []conversation.CareReason, err error) (*gen.CareReasonList, error) {
	if err != nil {
		return nil, err
	}
	out := &gen.CareReasonList{Items: make([]gen.CareReason, 0, len(list))}
	for _, r := range list {
		out.Items = append(out.Items, gen.CareReason{ID: r.ID, Name: r.Name, Happy: r.Happy, Active: r.Active})
	}
	return out, nil
}

func careProfileOut(p conversation.CareProfile, err error) (*gen.CareProfile, error) {
	if err != nil {
		return nil, err
	}
	return &gen.CareProfile{
		DoNotContact: p.Customer.DoNotContact, NoAds: p.Customer.NoAds, WrongPhone: p.Customer.WrongPhone,
		OpenTasks: careTasksOut(p.OpenTasks),
	}, nil
}
