package promotion_test

import (
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/promotion"
)

// Hàng Mới (draft) nhân viên bán được nhưng không vào chiến dịch, flash sale của website; Hết hàng cũng vậy (SP-1).
func TestWebSellable_DraftStaysHidden(t *testing.T) {
	t.Parallel()
	e := newEnv(t)
	_, onSale := e.webProduct(uuid.Nil, 100000)
	c := e.mustCampaign(campaignInput("Cả shop"))
	s := e.mustFlash("Đợt thử")
	for _, status := range []string{"draft", "out_of_stock"} {
		p, vs := e.webProduct(uuid.Nil, 200000, 210000)
		e.staff.Exec(t, e.tenant, func(tx pgx.Tx) error {
			_, err := tx.Exec(t.Context(), `UPDATE catalog.products SET status = $1 WHERE id = $2`, status, p)
			return err //nolint:wrapcheck // test
		})
		pv, err := e.preview(c.ID, c.Revision)
		if err != nil || pv.Models != 1 || pv.Variants != 1 || len(pv.Samples) != 1 || pv.Samples[0].VariantID != onSale[0] {
			t.Errorf("chiến dịch cả shop khi có mẫu %s: mong chỉ %s, có %+v, %v", status, onSale[0], pv, err)
		}
		if _, err := e.addFlashItem(s.ID, flashItem(vs[0], 50000, 1)); !errors.Is(err, promotion.ErrVariantNotForSale) {
			t.Errorf("flash sale mẫu %s: mong ErrVariantNotForSale, có %v", status, err)
		}
	}
}
