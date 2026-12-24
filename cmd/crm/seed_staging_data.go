package main

import (
	"context"
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/catalog"
	"elimaz.com.vn/crm/internal/modules/customer"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/modules/order"
	"elimaz.com.vn/crm/internal/platform/db"
	"elimaz.com.vn/crm/internal/platform/events"
	"elimaz.com.vn/crm/internal/platform/logging"
	"elimaz.com.vn/crm/internal/platform/queue"
	"elimaz.com.vn/crm/internal/platform/realtime"
	"elimaz.com.vn/crm/internal/platform/tenancy"
	"elimaz.com.vn/crm/internal/testkit/fakedata"
)

// Các bước dựng của `crm seed-staging` (xem seed_staging.go). Mỗi nhóm là vài transaction ngắn của chủ bảng trong ngữ
// cảnh tenant; thân transaction chỉ dùng giá trị tính từ chỉ số và hạt giống (rand gieo theo (seed, loại, chỉ số)), không
// giữ trạng thái giữa các lần chạy, nên chạy lại thân cho cùng kết quả.

const (
	stagingChunkProducts  = 25
	stagingChunkCustomers = 100
	stagingChunkOrders    = 20
	stagingProvince       = "79" // cùng tỉnh, xã với seed-dev và hãng giả
	stagingMinStock       = 20
	stagingStockSpread    = 41 // tồn mỗi biến thể: 20…60
	stagingShippingFee    = 30_000
	stagingLinesPerOrder  = 3
)

// Loại luồng rand: mỗi loại một dải riêng để thêm khách không làm đổi mẫu.
const (
	streamProduct uint64 = iota + 1
	streamStock
	streamCustomer
	streamOrder
)

type stagingSeeder struct {
	o      stagingOptions
	owner  *db.DB
	tenant uuid.UUID
	events *events.Registry
	queue  queue.JobQueue
	bus    realtime.Bus

	actor     identity.AuthUser
	seller    uuid.UUID
	warehouse uuid.UUID
	wards     []string
	// custIDs là mã khách theo chỉ số (đơn gắn vào đúng khách đã tạo, không tạo khách trùng SĐT).
	custIDs []uuid.UUID
}

func (s *stagingSeeder) rng(kind uint64, i int) *rand.Rand {
	return rand.New(rand.NewPCG(uint64(s.o.seed), kind<<40|uint64(i))) //nolint:gosec // hạt giống thử, i ≥ 0
}

// id là uuid v5 xác định của một bản ghi: theo tenant, hạt giống, loại, chỉ số.
func (s *stagingSeeder) id(kind string, i, j int) uuid.UUID {
	return uuid.NewSHA1(s.tenant, fmt.Appendf(nil, "seed-staging:%d:%s:%d:%d", s.o.seed, kind, i, j))
}

func ownerEmail() string { return stagingRoles()[0].local + "@" + stagingEmailDomain }

// tx chạy fn bằng chủ bảng trong ngữ cảnh tenant.
func (s *stagingSeeder) tx(ctx context.Context, fn func(tx pgx.Tx) error) error {
	return tenancy.WithTenant(ctx, s.owner, s.tenant, fn) //nolint:wrapcheck // bên gọi bọc theo việc
}

// notSeeded từ chối tenant đã seed (có kho trống thứ hai).
func (s *stagingSeeder) notSeeded(ctx context.Context) error {
	err := s.tx(ctx, func(tx pgx.Tx) error {
		have, err := inventory.ListWarehouses(ctx, tx)
		if err != nil {
			return err //nolint:wrapcheck // inventory đã bọc
		}
		if slices.ContainsFunc(have, func(w inventory.Warehouse) bool { return w.Code == stagingSecondWarehouse }) {
			return errSeedStagingNotEmpty
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("kiểm tenant: %w", err)
	}
	return nil
}

// baseRows dựng người bán, kho MAIN, cài đặt đơn, danh sách xã và kho trống thứ hai trong một transaction.
func (s *stagingSeeder) baseRows(ctx context.Context, tx pgx.Tx) error {
	var err error
	if s.seller, err = catalog.EnsureDefaultSeller(ctx, tx, s.tenant); err != nil {
		return err //nolint:wrapcheck // catalog đã bọc
	}
	if s.warehouse, err = inventory.EnsureDefaultWarehouse(ctx, tx, s.tenant, s.seller); err != nil {
		return err //nolint:wrapcheck // inventory đã bọc
	}
	if err := order.EnsureDefaults(ctx, tx, s.tenant); err != nil {
		return err //nolint:wrapcheck // order đã bọc
	}
	wards, err := customer.ListWards(ctx, tx, stagingProvince, "", customer.MaxWardHits)
	if err != nil {
		return err //nolint:wrapcheck // customer đã bọc
	}
	s.wards = s.wards[:0]
	for _, w := range wards {
		s.wards = append(s.wards, w.Code)
	}
	_, err = inventory.EnsureWarehouse(ctx, tx, s.tenant, s.seller, stagingSecondWarehouse, "Kho trống (thử mở sổ)")
	return err //nolint:wrapcheck // inventory đã bọc
}

// base: từ chối tenant đã seed; chủ thử, tuyến email, địa giới, rồi các dòng nền.
func (s *stagingSeeder) base(ctx context.Context) error {
	if err := s.notSeeded(ctx); err != nil {
		return err
	}
	if err := identity.SeedOwner(ctx, s.owner, s.tenant, ownerEmail()); err != nil {
		return err //nolint:wrapcheck // identity đã bọc
	}
	if err := tenancy.AddRoute(ctx, s.owner, identity.RouteKindStaffEmail, identity.NormalizeEmail(ownerEmail()), s.tenant); err != nil {
		return err //nolint:wrapcheck // tenancy đã bọc
	}
	if err := seedDevAdminUnits(ctx, s.owner); err != nil {
		return err
	}
	if err := s.tx(ctx, func(tx pgx.Tx) error { return s.baseRows(ctx, tx) }); err != nil {
		return fmt.Errorf("dựng nền (người bán, kho, cài đặt, địa giới): %w", err)
	}
	if len(s.wards) == 0 {
		return errors.New("danh mục địa giới không có xã nào của tỉnh " + stagingProvince)
	}
	var err error
	if s.actor, err = identity.LoadUser(ctx, s.owner, ownerEmail()); err != nil {
		return fmt.Errorf("nạp chủ thử: %w", err)
	}
	return nil
}

// staff: mỗi vai trò mẫu (trừ Chủ, đã có từ SeedOwner) một nhân viên thử, phạm vi all.
func (s *stagingSeeder) staff(ctx context.Context) error {
	err := s.tx(ctx, func(tx pgx.Tx) error {
		for _, r := range stagingRoles()[1:] {
			u, err := identity.CreateStaff(ctx, tx, s.actor, r.local+"@"+stagingEmailDomain, r.name)
			if err != nil {
				return err //nolint:wrapcheck // identity đã bọc
			}
			grants := []identity.GrantInput{{RoleKey: r.key, Scope: identity.Scope{Type: identity.ScopeAll}}}
			if _, err := identity.ReplaceGrants(ctx, tx, s.actor, u.ID, u.Version, grants); err != nil {
				return err //nolint:wrapcheck // identity đã bọc
			}
		}
		return nil
	})
	if err != nil {
		return fmt.Errorf("tạo nhân viên thử: %w", err)
	}
	return nil
}

func (s *stagingSeeder) variantID(p, v int) uuid.UUID { return s.id("variant", p, v) }

// products: mẫu theo nhóm (catalog.Writer.CreateProduct), rồi tồn mỗi biến thể bằng phiếu điều chỉnh có sổ.
func (s *stagingSeeder) products(ctx context.Context) error {
	w := catalog.Writer{Events: s.events, Queue: s.queue, Realtime: s.bus, RequestID: seedStagingCommand}
	for start := 0; start < s.o.products; start += stagingChunkProducts {
		end := min(start+stagingChunkProducts, s.o.products)
		err := s.tx(ctx, func(tx pgx.Tx) error {
			for i := start; i < end; i++ {
				if _, err := w.CreateProduct(ctx, tx, s.productInput(i), s.actor); err != nil {
					return fmt.Errorf("mẫu %d: %w", i, err)
				}
			}
			return nil
		})
		if err != nil {
			return fmt.Errorf("tạo mẫu sản phẩm: %w", err)
		}
	}
	return s.stock(ctx)
}

func (s *stagingSeeder) productInput(i int) catalog.ProductInput {
	r := s.rng(streamProduct, i)
	price := int64(150+r.IntN(750)) * 1000
	cost := price * 55 / 100 / 1000 * 1000
	code := fakedata.ProductCode(i)
	in := catalog.ProductInput{
		ID: s.id("product", i, 0), SellerID: s.seller, Code: code, Name: fakedata.ProductName(i), Status: catalog.StatusActive,
	}
	for j := range s.o.variants {
		in.Variants = append(in.Variants, catalog.VariantInput{
			ID: s.variantID(i, j), SKU: fmt.Sprintf("%s-%02d", code, j+1), Color: fakedata.VariantColor(j),
			Size: fakedata.VariantSize(j), Price: price, CostPrice: &cost,
		})
	}
	return in
}

func (s *stagingSeeder) stock(ctx context.Context) error {
	r := s.rng(streamStock, 0)
	lines := make([]inventory.DocumentLine, 0, s.o.products*s.o.variants)
	for i := range s.o.products {
		for j := range s.o.variants {
			lines = append(lines, inventory.DocumentLine{
				VariantID: s.variantID(i, j), Quantity: int32(stagingMinStock + r.IntN(stagingStockSpread)), //nolint:gosec // 20…60
			})
		}
	}
	w := inventory.Writer{Events: s.events, Queue: s.queue, Realtime: s.bus}
	actor := inventory.Actor{Type: inventory.ActorStaff, ID: s.actor.UserID}
	for chunk := range slices.Chunk(lines, inventory.MaxDocumentLines) {
		err := s.tx(ctx, func(tx pgx.Tx) error {
			doc, err := inventory.CreateDocument(ctx, tx, inventory.DocumentInput{
				WarehouseID: s.warehouse, Kind: inventory.KindAdjust, Note: "seed-staging (tồn đầu của bản thử)",
			}, actor)
			if err != nil {
				return err //nolint:wrapcheck // inventory đã bọc
			}
			if doc, err = inventory.ReplaceLines(ctx, tx, doc.ID, doc.Version, chunk); err != nil {
				return err //nolint:wrapcheck // như trên
			}
			_, err = w.PostDocument(ctx, tx, doc.ID, doc.Version, actor)
			return err //nolint:wrapcheck // như trên
		})
		if err != nil {
			return fmt.Errorf("nạp tồn đầu: %w", err)
		}
	}
	return nil
}

// person là tên, SĐT (dạng nhập 09999xxxxx) của khách thứ k.
func (s *stagingSeeder) person(k int) (name, phone string) {
	phone, _ = fakedata.Phone(k) // k < 100000 đã kiểm ở cờ
	return fakedata.PersonName(s.rng(streamCustomer, k)), phone
}

func (s *stagingSeeder) customers(ctx context.Context) error {
	w := customer.Writer{Events: s.events, Queue: s.queue, Realtime: s.bus}
	a := customer.Actor{Type: inventory.ActorStaff, ID: s.actor.UserID, RequestID: seedStagingCommand}
	now := time.Now().UTC()
	for start := 0; start < s.o.customers; start += stagingChunkCustomers {
		end := min(start+stagingChunkCustomers, s.o.customers)
		var made []uuid.UUID
		err := s.tx(ctx, func(tx pgx.Tx) error {
			made = made[:0]
			for k := start; k < end; k++ {
				name, phone := s.person(k)
				c, err := w.FindOrCreateForOrder(ctx, tx, customer.OrderCustomerInput{
					FullName: name, Phone: phone, PhoneIsCustomers: true, Source: customer.SourceStaff,
				}, a, now)
				if err != nil {
					return fmt.Errorf("khách %d: %w", k, err)
				}
				made = append(made, c.CustomerID)
			}
			return nil
		})
		if err != nil {
			return fmt.Errorf("tạo khách: %w", err)
		}
		s.custIDs = append(s.custIDs, made...) // chỉ sau khi transaction commit
	}
	return nil
}

// Nhóm đơn theo j mod 20: 2 nháp, 3 mới, 5 đã chốt, 6 đã đóng gói, 2 đang lấy hàng, 2 đã hủy.
func orderClass(j int) (intent string, packing string, cancel bool) {
	switch k := j % 20; {
	case k < 2:
		return order.IntentDraft, "", false
	case k < 5:
		return order.IntentNew, "", false
	case k < 10:
		return order.IntentConfirmed, "", false
	case k < 16:
		return order.IntentConfirmed, order.PackingPacked, false
	case k < 18:
		return order.IntentConfirmed, order.PackingPicking, false
	}
	return order.IntentNew, "", true
}

func (s *stagingSeeder) orders(ctx context.Context) error {
	w := order.Writer{Events: s.events, Queue: s.queue, Realtime: s.bus}
	a := order.Actor{TenantID: s.tenant, UserID: s.actor.UserID, Type: inventory.ActorStaff, CanApproveDiscount: true}
	now := time.Now().UTC()
	nVariants := s.o.products * s.o.variants
	for start := 0; start < s.o.orders; start += stagingChunkOrders {
		end := min(start+stagingChunkOrders, s.o.orders)
		err := s.tx(ctx, func(tx pgx.Tx) error {
			for j := start; j < end; j++ {
				if err := s.oneOrder(ctx, tx, w, a, j, nVariants, now); err != nil {
					return fmt.Errorf("đơn %d: %w", j, err)
				}
			}
			return nil
		})
		if err != nil {
			return fmt.Errorf("tạo đơn: %w", err)
		}
	}
	return nil
}

func (s *stagingSeeder) oneOrder(ctx context.Context, tx pgx.Tx, w order.Writer, a order.Actor, j, nVariants int, now time.Time) error {
	r := s.rng(streamOrder, j)
	name, phone := s.person(j)
	norm, err := customer.NormalizePhone(phone)
	if err != nil {
		return fmt.Errorf("SĐT giả: %w", err)
	}
	intent, packing, cancel := orderClass(j)
	// Biến thể theo bước nhảy: các dòng của một đơn khác nhau, tải đều lên mọi biến thể (không hết hàng).
	lines := make([]order.LineInput, 0, stagingLinesPerOrder)
	for l := range 1 + r.IntN(stagingLinesPerOrder) {
		k := (j*stagingLinesPerOrder + l) % nVariants
		lines = append(lines, order.LineInput{VariantID: s.variantID(k/s.o.variants, k%s.o.variants), Quantity: int32(1 + r.IntN(2))}) //nolint:gosec // 1…2
	}
	res, err := w.Create(ctx, tx, order.CreateInput{
		IdempotencyKey: s.id("order", j, 0), Customer: customer.OrderCustomerInput{
			CustomerID: &s.custIDs[j], FullName: name, Source: customer.SourceStaff,
		},
		ShipAddress: &order.ShipAddress{
			Name: name, Phone: norm, Line: logging.Address(fakedata.AddressLine(r)), ProvinceCode: stagingProvince,
			WardCode: s.wards[r.IntN(len(s.wards))],
		},
		Lines: lines, ShippingFee: stagingShippingFee, Intent: intent,
	}, a, now)
	if err != nil {
		return err //nolint:wrapcheck // order đã bọc
	}
	switch {
	case cancel:
		_, err = w.Cancel(ctx, tx, s.seller, res.Order.ID, res.Order.Version, order.CancelKindCustomer, order.CancelCustomerChangedMind, "", a, now)
	case packing != "":
		_, err = w.SetPackingStatus(ctx, tx, s.seller, []uuid.UUID{res.Order.ID}, packing, a, now)
	}
	return err //nolint:wrapcheck // order đã bọc
}
