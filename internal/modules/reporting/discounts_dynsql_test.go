package reporting

import (
	"errors"
	"strings"
	"testing"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/testkit"
)

// Câu chiết khấu: thiếu người bán, thiếu kỳ → ErrBadParams trước khi có câu nào; mã người bán và kỳ chỉ đi bằng tham số
// $n (không ghép giá trị vào câu); câu chạy được trên PostgreSQL thật bằng crm_app (EXPLAIN thật sự chạy câu).
func TestDiscountsSQL(t *testing.T) {
	t.Parallel()
	period := mustPeriod(t, "2026-11-01", "2026-11-30")
	if _, _, err := discountsSQL(DataScope{AllPages: true}, period); !errors.Is(err, ErrBadParams) {
		t.Errorf("thiếu người bán: %v", err)
	}
	seller := uuid.New()
	if _, _, err := discountsSQL(DataScope{SellerID: seller, AllPages: true}, Period{}); !errors.Is(err, ErrBadParams) {
		t.Errorf("thiếu kỳ: %v", err)
	}
	s := DataScope{SellerID: seller, AllPages: true}
	sql, _, err := discountsSQL(s, period)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(sql, seller.String()) || strings.Contains(sql, "2026-1") || strings.Contains(sql, "{") {
		t.Errorf("giá trị ghép vào câu hay còn chỗ giữ chưa thay: %s", sql)
	}
	e := newSetEnv(t)
	s.TenantID = e.tenant
	s.SellerID = e.all.SellerID
	sql, args, err := discountsSQL(s, period)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := testkit.ExplainAsApp(t.Context(), e.st.App, e.tenant, sql, args...); err != nil {
		t.Fatalf("câu không chạy: %v", err)
	}
	if len(args) == 0 {
		t.Error("không có tham số")
	}
}
