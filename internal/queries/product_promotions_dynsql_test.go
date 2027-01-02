package queries_test

import (
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog/catalogtest"
	"elimaz.com.vn/crm/internal/queries"
	"elimaz.com.vn/crm/internal/testkit"
)

// ProductPromotions: chiến dịch cả shop của người bán khác không lọt sang; mẫu không có → rỗng, không lỗi. Các kiểu phủ khác
// (danh mục cha, đúng mẫu, flash) kiểm ở TestProductPromotionsAPI.
func TestProductPromotions_SellerScope(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	a := s.Tenant(t, "A")
	s.Exec(t, a, func(tx pgx.Tx) error {
		own, other := catalogtest.Sellers(t, tx, a)
		p := catalogtest.Product(t, tx, a, own, "DAM01")
		for name, seller := range map[string]uuid.UUID{"Của shop": own, "Của đối tác": other} {
			if _, err := tx.Exec(t.Context(), `INSERT INTO promotion.web_campaigns (tenant_id, seller_id, name, percent, scope, state,
				starts_at, ends_at, created_by) VALUES ($1, $2, $3, 10, 'all', 'paused', now(), now() + interval '1 day', $4)`,
				a, seller, name, uuid.New()); err != nil {
				return err //nolint:wrapcheck // test
			}
		}
		got, err := queries.ProductPromotions(t.Context(), tx, own, p)
		if err != nil || len(got) != 1 || got[0].Name != "Của shop" || got[0].Status != "paused" || got[0].Percent == nil {
			t.Errorf("khuyến mại của mẫu: %+v, %v", got, err)
		}
		if none, err := queries.ProductPromotions(t.Context(), tx, own, uuid.New()); err != nil || len(none) != 0 {
			t.Errorf("mẫu không có: %+v, %v", none, err)
		}
		return nil
	})
}
