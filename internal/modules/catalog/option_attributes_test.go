package catalog_test

import (
	"slices"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/catalog/catalogtest"
	"elimaz.com.vn/crm/internal/testkit"
	"elimaz.com.vn/crm/migrations"
)

// optionValues đọc giá trị của thuộc tính code theo thứ tự màn hình hiện; thuộc tính phải có đúng một và mang tên name.
func optionValues(t *testing.T, s *testkit.Staff, tenant uuid.UUID, code, name string) []string {
	t.Helper()
	if n := s.CountIn(t, tenant, "SELECT count(*) FROM catalog.attributes WHERE code = $1 AND name = $2", code, name); n != 1 {
		t.Fatalf("tenant %s: %d thuộc tính %s tên %q, muốn 1", tenant, n, code, name)
	}
	var out []string
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		return tx.QueryRow(t.Context(), `SELECT coalesce(array_agg(v.value ORDER BY v.position, v.value COLLATE "C"), '{}')
			FROM catalog.attribute_values AS v JOIN catalog.attributes AS a ON a.tenant_id = v.tenant_id AND a.id = v.attribute_id
			WHERE a.code = $1`, code).Scan(&out)
	})
	return out
}

// Migration 0838: shop đang chạy có Màu sắc, Kích thước với đúng các màu, size đang dùng; thuộc tính shop đã tự tạo giữ
// tên và giá trị; variants không đổi; shop chưa có sản phẩm vẫn có hai thuộc tính; chạy lại không đổi.
func TestMigration0838_OptionAttributes(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	body, err := migrations.FS.ReadFile("0838_catalog_option_attributes.sql")
	if err != nil {
		t.Fatal(err)
	}
	a, b, empty := s.Tenant(t, "A"), s.Tenant(t, "B"), s.Tenant(t, "C")
	seed := func(tenant uuid.UUID, options ...[2]string) {
		s.Exec(t, tenant, func(tx pgx.Tx) error {
			seller, _ := catalogtest.Sellers(t, tx, tenant)
			for i, o := range options { // mỗi biến thể một mẫu, để hai cách viết của một màu không vướng unique
				product := catalogtest.Product(t, tx, tenant, seller, "M"+string(rune('A'+i)))
				id := catalogtest.Variant(t, tx, tenant, seller, product, i, 1000)
				if _, err := tx.Exec(t.Context(), "UPDATE catalog.variants SET color = $2, size = $3 WHERE id = $1", id, o[0], o[1]); err != nil {
					return err //nolint:wrapcheck // test
				}
			}
			return nil
		})
	}
	seed(a, [2]string{"XANH THAN", "XL"}, [2]string{"Xanh than", "S"}, [2]string{"Xanh than", "M"}, [2]string{"Đỏ", "28"},
		[2]string{"Đô", "s"}, [2]string{" Be  sữa ", "S"}, [2]string{"Đỏ; Đen", "L"})
	seed(b, [2]string{"đen", "M"}, [2]string{"Trắng", "M"})
	s.Exec(t, b, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), `WITH c AS (INSERT INTO catalog.attributes (tenant_id, code, name, position)
			VALUES ($1, 'color', 'Màu của shop', 5) RETURNING id)
			INSERT INTO catalog.attribute_values (tenant_id, attribute_id, value) SELECT $1, id, 'Đen' FROM c`, b)
		return err //nolint:wrapcheck // test
	})

	for range 2 {
		if _, err := s.Owner.Pool.Exec(t.Context(), string(body)); err != nil {
			t.Fatal(err)
		}
	}
	for _, c := range []struct {
		tenant     uuid.UUID
		code, name string
		want       []string
	}{
		// "Đỏ; Đen" không phải tên giá trị hợp lệ (dấu ; tách nhiều giá trị trong tệp Excel).
		{a, "color", "Màu sắc", []string{"Be sữa", "Xanh than", "Đô", "Đỏ"}},
		{a, "size", "Kích thước", []string{"S", "M", "L", "XL", "28"}},
		{b, "color", "Màu của shop", []string{"Trắng", "Đen"}},
		{b, "size", "Kích thước", []string{"M"}},
		{empty, "color", "Màu sắc", []string{}},
		{empty, "size", "Kích thước", []string{}},
	} {
		if got := optionValues(t, s, c.tenant, c.code, c.name); !slices.Equal(got, c.want) {
			t.Errorf("%s %s: %q, muốn %q", c.tenant, c.code, got, c.want)
		}
	}
	if n := s.CountIn(t, a, "SELECT count(*) FROM catalog.variants WHERE color IN ('XANH THAN', ' Be  sữa ', 'Đỏ; Đen')"); n != 3 {
		t.Errorf("màu của biến thể bị đổi: còn %d dòng nguyên cách viết, muốn 3", n)
	}
}

// Shop mới (seed-dev) có Màu sắc, Kích thước; chạy lại không thêm dòng, không đè tên shop đã đổi.
func TestEnsureOptionAttributes(t *testing.T) {
	t.Parallel()
	s := testkit.OpenStaff(t)
	tenant := s.Tenant(t, "A")
	ensure := func() {
		s.Exec(t, tenant, func(tx pgx.Tx) error { return catalog.EnsureOptionAttributes(t.Context(), tx, tenant) })
	}
	ensure()
	s.Exec(t, tenant, func(tx pgx.Tx) error {
		_, err := tx.Exec(t.Context(), "UPDATE catalog.attributes SET name = 'Màu' WHERE code = 'color'")
		return err //nolint:wrapcheck // test
	})
	ensure()
	optionValues(t, s, tenant, "color", "Màu")
	optionValues(t, s, tenant, "size", "Kích thước")
}
