package content_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/content"
)

// bannerReason và lookReason: lý do website ẩn banner bán chạy của mẫu product, bộ phối có một món product; "" là hiện.
func (e *env) bannerReason(product uuid.UUID) string {
	e.t.Helper()
	b := content.Banner{ID: uuid.New(), Enabled: true, Kind: content.KindTrending}
	ref, err := inApp(e, func(tx pgx.Tx) (content.RefData, error) {
		return content.LoadRefData(e.t.Context(), tx, []content.Banner{b}, []uuid.UUID{product})
	})
	if err != nil {
		e.t.Fatal(err)
	}
	_, reason := content.Visibility(b, ref, time.Now())
	return reason
}

func (e *env) lookReason(product, photo uuid.UUID) string {
	e.t.Helper()
	l := simpleLook(true, photo, product)
	ref, err := inApp(e, func(tx pgx.Tx) (content.LookRefData, error) {
		return content.LoadLookRefData(e.t.Context(), tx, []content.Look{l}, []uuid.UUID{product},
			catalog.ImageView{BaseURL: "https://img.test", Preset: 1})
	})
	if err != nil {
		e.t.Fatal(err)
	}
	if n := len(ref.Colors[product]); (n > 0) != ref.Products[product].OnSale {
		e.t.Errorf("mẫu có %d màu, đang bán %v: màu chỉ có khi website bán được", n, ref.Products[product].OnSale)
	}
	_, reason := content.LookVisibility(l, ref, time.Now())
	return reason
}

// Hàng Mới (draft) nhân viên bán được nhưng không lên banner, bộ phối của website; Hết hàng cũng vậy (SP-1).
func TestWebSellable_DraftStaysHidden(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	p, photo := e.piece(uuid.Nil)
	if b, l := e.bannerReason(p), e.lookReason(p, photo); b != "" || l != "" {
		t.Fatalf("mẫu đang bán: banner %q, bộ phối %q, mong hiện cả hai", b, l)
	}
	e.ownerExec(`UPDATE catalog.products SET status = 'draft' WHERE id = $1`, p)
	if b, l := e.bannerReason(p), e.lookReason(p, photo); b != content.HiddenNoProducts || l != content.HiddenProductMissing {
		t.Errorf("mẫu Mới: banner %q, bộ phối %q", b, l)
	}
	e.ownerExec(`UPDATE catalog.products SET status = 'out_of_stock' WHERE id = $1`, p)
	if b, l := e.bannerReason(p), e.lookReason(p, photo); b != content.HiddenNoProducts || l != content.HiddenProductMissing {
		t.Errorf("mẫu Hết hàng: banner %q, bộ phối %q", b, l)
	}
}
