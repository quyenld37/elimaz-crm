package queries

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/queries/orderview"
)

// Điều kiện của báo cáo Đơn hàng theo trạng thái (plan BC-4): cột báo cáo và ngày của đơn. Ma trận trạng thái, báo cáo
// kênh bán (module reporting), danh sách đơn mở từ một ô và số đếm của danh sách cùng dùng các hàm ở đây.

// OrderReport là phần lọc của danh sách đơn mở từ một ô báo cáo: chỉ đơn giao hàng (order_type ship), thuộc một trong
// Columns (rỗng: mọi cột), có ngày theo Basis trong [From, To) (cả hai rỗng: không lọc ngày). Pages là phạm vi Page của
// người xem báo cáo: nil là mọi đơn; khác nil (kể cả rỗng) thì chỉ đơn của các Page đó.
type OrderReport struct {
	Columns  []orderview.ReportColumn
	Basis    orderview.DateBasis
	From, To time.Time
	Pages    []uuid.UUID
}

// Trạng thái vận đơn trước bước đang chờ hãng (như orderview.LabelBefore): đang gửi hãng tính như chưa có vận đơn; với
// đơn đang yêu cầu hủy, vận đơn đã báo hãng hủy tính là chờ thu gom.
const (
	reportShipStatus          = "CASE COALESCE(s.status, '') WHEN 'creating' THEN '' ELSE COALESCE(s.status, '') END"
	reportShipStatusRequested = "CASE COALESCE(s.status, '') WHEN 'creating' THEN '' WHEN 'cancel_requested' THEN 'awaiting_pickup' " +
		"ELSE COALESCE(s.status, '') END"
)

// reportColumnCond trả điều kiện SQL (bí danh o, s như OrderLabelCond; s chỉ cần cột status) của cột c, khớp
// orderview.ReportColumnOf. Cột CRM chưa có (Đổi kho hàng, Xác nhận hoàn): false. Cột lạ → ErrInvalidOrderFilter.
func reportColumnCond(c orderview.ReportColumn) (string, error) {
	if !slices.Contains(orderview.ReportColumns(), c) {
		return "", fmt.Errorf("cột báo cáo lạ: %w", ErrInvalidOrderFilter)
	}
	labels, kind := orderview.ReportColumnLabels(c)
	var conds []string
	for _, l := range labels {
		if cond, ok := confirmedLabelCond(l, "o.status = 'confirmed' AND ", reportShipStatus); ok {
			requested, _ := confirmedLabelCond(l, "o.status = 'cancel_requested' AND ", reportShipStatusRequested)
			conds = append(conds, cond, requested)
			continue
		}
		cond, err := OrderLabelCond(l)
		if err != nil {
			return "", err
		}
		conds = append(conds, cond)
	}
	if kind != "" {
		cond, err := cancelKindCond(kind)
		if err != nil {
			return "", err
		}
		conds = append(conds, cond)
	}
	if len(conds) == 0 {
		return "false", nil
	}
	return "(" + strings.Join(conds, " OR ") + ")", nil
}

// ReportColumnExpr là biểu thức SQL trả cột báo cáo của đơn (rỗng khi trạng thái lạ), ghép từ đúng điều kiện lọc của
// danh sách (reportColumnCond).
func ReportColumnExpr() (string, error) {
	var b strings.Builder
	b.WriteString("CASE")
	for _, c := range orderview.ReportColumns() {
		cond, err := reportColumnCond(c)
		if err != nil {
			return "", err
		}
		b.WriteString(" WHEN " + cond + " THEN '" + string(c) + "'")
	}
	b.WriteString(" ELSE '' END")
	return b.String(), nil
}

// ReportDateExpr là biểu thức SQL (bí danh o, s; s cần cột created_at) trả mốc giờ của đơn theo basis; NULL khi đơn chưa
// có mốc đó. Vận đơn gửi lại không đổi created_at, nên created_at là lần đầu gửi hãng. Giao xong lấy lần cuối, để mỗi
// đơn thuộc đúng một ngày. Cơ sở lạ → ErrInvalidOrderFilter.
func ReportDateExpr(basis orderview.DateBasis) (string, error) {
	switch basis {
	case orderview.DateCreated:
		return "o.created_at", nil
	case orderview.DateHandedOver:
		return "s.created_at", nil
	case orderview.DateDelivered:
		return "(SELECT max(ld.occurred_at) FROM ord.order_status_history_v AS ld" +
			" WHERE ld.order_id = o.id AND ld.to_status = 'delivered')", nil
	}
	return "", fmt.Errorf("cơ sở ngày lạ: %w", ErrInvalidOrderFilter)
}

// ReportDateCond là điều kiện SQL (bí danh o, s như ReportDateExpr) mốc của đơn theo basis nằm trong [from, to), cùng
// mốc với ReportDateExpr; from, to là chỗ giữ tham số ($n) của đầu kỳ, cuối kỳ. Ngày gửi hãng, ngày giao đi từ câu con
// không phụ thuộc o, để đọc đúng kỳ bằng index rồi mới lấy đơn theo khóa chính. Ngày gửi hãng dùng = ANY (ARRAY(…)): với
// IN (câu con) planner băm rồi quét cả bảng đơn (như Task 394). Cơ sở lạ → ErrInvalidOrderFilter.
func ReportDateCond(basis orderview.DateBasis, from, to string) (string, error) {
	within := func(col string) string {
		return col + " >= " + from + "::timestamptz AND " + col + " < " + to + "::timestamptz"
	}
	at, err := ReportDateExpr(basis)
	if err != nil {
		return "", err
	}
	switch basis {
	case orderview.DateHandedOver:
		// Đơn có vận đơn tạo trong kỳ, và vận đơn hiện hành cũng tạo trong kỳ (vận đơn cũ, đã hủy không tính).
		return "(o.id = ANY (ARRAY(SELECT hs.order_id FROM fulfillment.shipments_v AS hs WHERE " +
			within("hs.created_at") + ")) AND " + within(at) + ")", nil
	case orderview.DateDelivered:
		// Đơn có mốc giao trong kỳ, trừ đơn giao lại từ cuối kỳ trở đi: lần giao cuối nằm trong kỳ.
		return "(o.id IN (SELECT dh.order_id FROM ord.order_status_history_v AS dh WHERE dh.to_status = 'delivered' AND " +
			within("dh.occurred_at") + ") AND " + at + " < " + to + "::timestamptz)", nil
	case orderview.DateCreated:
	}
	return "(" + within(at) + ")", nil
}

// orderReportConds: điều kiện mở từ báo cáo (f.Report) và các điều kiện một ô cần: Page, chưa gán nhân viên, không rõ
// nguồn. Đơn đã xóa do orderWhere bỏ. Cột, cơ sở ngày lạ, chỉ có một đầu của kỳ → ErrInvalidOrderFilter.
func orderReportConds(f OrderFilter, a *sqlArgs) ([]string, error) {
	var where []string
	if f.PageID != nil {
		where = append(where, "o.channel_account_id = "+a.add(*f.PageID))
	}
	if f.Unassigned {
		where = append(where, "o.care_by IS NULL")
	}
	if f.NoTrafficSource {
		where = append(where, "o.traffic_source_id IS NULL")
	}
	r := f.Report
	if r == nil {
		return where, nil
	}
	where = append(where, "o.order_type = 'ship'")
	if r.Pages != nil {
		where = append(where, "o.channel_account_id = ANY("+a.add(r.Pages)+"::uuid[])")
	}
	if len(r.Columns) > 0 {
		conds := make([]string, 0, len(r.Columns))
		for _, c := range r.Columns {
			cond, err := reportColumnCond(c)
			if err != nil {
				return nil, err
			}
			conds = append(conds, cond)
		}
		where = append(where, "("+strings.Join(conds, " OR ")+")")
	}
	if r.From.IsZero() != r.To.IsZero() {
		return nil, fmt.Errorf("kỳ báo cáo thiếu một đầu: %w", ErrInvalidOrderFilter)
	}
	if r.From.IsZero() {
		return where, nil
	}
	cond, err := ReportDateCond(r.Basis, a.add(r.From), a.add(r.To))
	if err != nil {
		return nil, err
	}
	return append(where, cond), nil
}
