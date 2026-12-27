package main

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"

	"elimaz.com.vn/crm/internal/adapters/carrier/fake"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
	"elimaz.com.vn/crm/internal/modules/inventory"
	"elimaz.com.vn/crm/internal/platform/websites"
)

// webCarrierRef là mã ở hãng của tài khoản hãng giả cho e2e website (riêng với fake-1 của seed-dev, để không đổi tên
// tài khoản dev).
const webCarrierRef = "web-e2e"

// errWebCarrierNotWired: lệnh bật hãng trên web mà seeder không có fulfillment.Service (lỗi nối trong cmd/crm).
var errWebCarrierNotWired = errors.New("seed-web-fixture: chưa nối fulfillment.Service cho bước hãng trên web")

// webCarrierSeed là cờ --web-carrier (lặp lại được), --web-carrier-fee: Name là hãng đầu (ưu tiên trên web, phí dự
// phòng Fee đồng); Also là các hãng sau, chỉ hiện trên web (Task 669: bộ e2e website cần "Hãng giao hàng B" cho
// price-review). Name rỗng: không làm bước hãng.
type webCarrierSeed struct {
	Name string
	Also []string
	Fee  int64
}

// webCarrierRefOf là mã ở hãng của hãng giả thứ i (0 là hãng đầu): web-e2e, web-e2e-2, web-e2e-3… Hãng đầu giữ mã cũ để
// database đã seed trước Task 669 dùng lại đúng tài khoản.
func webCarrierRefOf(i int) string {
	if i == 0 {
		return webCarrierRef
	}
	return fmt.Sprintf("%s-%d", webCarrierRef, i+1)
}

// webCarrier bật các tài khoản hãng giả (adapter fake của M3; máy chủ tools/fakecarrier với FAKECARRIER_QUOTE_FEE = phí
// báo đúng phí cố định, như nhau cho mọi tài khoản) hiện trên website: mỗi tên một tài khoản ở kho mặc định (chèn nếu
// chưa có, mã ở hãng webCarrierRefOf), đúng tên, show_on_web; mã địa giới thử của tệp cho hãng giả (mã hãng = mã CRM:
// báo phí đòi địa chỉ đã khớp); hãng đầu là ưu tiên trên web, phí dự phòng = Fee (khi hãng giả không chạy, web vẫn báo
// được phí). Qua public API của fulfillment trong tx của bên gọi; audit như màn hình (cùng tên hành động); so rồi mới
// ghi. Thứ tự khóa ADR-46 nhóm 8: carrier_accounts → carrier_locations → channel_carrier_settings (kho: chỉ chèn nếu
// thiếu, không khóa dòng có sẵn). Hãng giả không còn trong cờ (lần seed trước có) giữ nguyên: seed chỉ thêm, sửa.
func (a *fixtureApply) webCarrier(ctx context.Context, c webCarrierSeed, svc *fulfillment.Service, ls []fixtureLocation) error {
	if c.Name == "" {
		return nil
	}
	if svc == nil {
		return errWebCarrierNotWired
	}
	wh, err := inventory.EnsureDefaultWarehouse(ctx, a.tx, a.actor.TenantID, a.seller)
	if err != nil {
		return err //nolint:wrapcheck // inventory đã bọc
	}
	actor := fulfillment.Actor{TenantID: a.actor.TenantID, UserID: a.actor.UserID}
	var first uuid.UUID
	for i, name := range append([]string{c.Name}, c.Also...) {
		id, err := a.webCarrierAccount(ctx, svc, actor, wh, name, webCarrierRefOf(i))
		if err != nil {
			return err
		}
		if i == 0 {
			first = id
		}
	}
	var locs []fulfillment.SeedLocation
	for _, l := range ls {
		locs = append(locs, fulfillment.SeedLocation{Code: l.Code, Name: l.Name})
		for _, w := range l.Wards {
			locs = append(locs, fulfillment.SeedLocation{Code: w.Code, Name: w.Name, Ward: true})
		}
	}
	n, err := fulfillment.EnsureSeedLocations(ctx, a.tx, fake.CarrierKey, locs)
	if err != nil {
		return err //nolint:wrapcheck // fulfillment đã bọc
	}
	if n > 0 {
		a.rep.Updated["carrier_location"] += n
	}
	return a.webCarrierSettings(ctx, first, c.Fee, svc, actor)
}

// webCarrierAccount đảm bảo một tài khoản hãng giả mã ref ở kho wh đang hoạt động, tên name, hiện trên web; trả mã
// tài khoản. Tài khoản không ở trạng thái hoạt động → errFixtureDrift (không tự sửa trạng thái nhân viên đã đổi).
func (a *fixtureApply) webCarrierAccount(ctx context.Context, svc *fulfillment.Service, actor fulfillment.Actor,
	wh uuid.UUID, name, ref string,
) (uuid.UUID, error) {
	id, err := fulfillment.EnsureCarrierAccount(ctx, a.tx, fulfillment.SeedAccountInput{
		SellerID: a.seller, WarehouseID: wh, CarrierKey: fake.CarrierKey, Name: name, ExternalAccountRef: ref,
	})
	if err != nil {
		return uuid.Nil, err //nolint:wrapcheck // fulfillment đã bọc
	}
	before, err := svc.GetAccount(ctx, a.tx, id)
	if err != nil {
		return uuid.Nil, fmt.Errorf("đọc tài khoản hãng giả: %w", err)
	}
	if before.Status != fulfillment.AccountActive {
		return uuid.Nil, fmt.Errorf("tài khoản hãng giả %s đang %s: %w", ref, before.Status, errFixtureDrift)
	}
	if before.Name != name || !before.ShowOnWeb {
		after, err := svc.UpdateAccount(ctx, a.tx, id, fulfillment.AccountPatch{Name: &name, ShowOnWeb: new(true)}, before.Version, actor)
		if err != nil {
			return uuid.Nil, fmt.Errorf("bật hãng giả trên web: %w", err)
		}
		if err := a.audit(ctx, "fulfillment.carrier_account.update", "carrier_account", id, before.AuditFields(), after.AuditFields()); err != nil {
			return uuid.Nil, err
		}
		a.rep.Updated["carrier_account"]++
	}
	return id, nil
}

// webCarrierSettings đặt tài khoản id là ưu tiên trên web và phí dự phòng fee khi khác cài đặt đang có.
func (a *fixtureApply) webCarrierSettings(ctx context.Context, id uuid.UUID, fee int64, svc *fulfillment.Service, actor fulfillment.Actor) error {
	site, err := websites.Default(ctx, a.tx)
	if err != nil {
		return err //nolint:wrapcheck // websites đã bọc
	}
	cur, err := fulfillment.GetWebCarrierSettings(ctx, a.tx, site.ID)
	if err != nil {
		return err //nolint:wrapcheck // fulfillment đã bọc
	}
	if cur.PreferredAccountID != nil && *cur.PreferredAccountID == id && cur.FallbackFee != nil && *cur.FallbackFee == fee {
		return nil
	}
	ch, err := svc.SaveWebCarrierSettings(ctx, a.tx, site.ID,
		fulfillment.WebCarrierSettings{PreferredAccountID: &id, FallbackFee: &fee, Version: cur.Version}, actor)
	if err != nil {
		return fmt.Errorf("lưu cài đặt hãng trên web: %w", err)
	}
	if err := a.audit(ctx, "fulfillment.web_carrier_settings.update", "fulfillment.web_carrier_settings", a.actor.TenantID,
		ch.Before.AuditFields(), ch.After.AuditFields()); err != nil {
		return err
	}
	a.rep.Updated["web_carrier_settings"]++
	return nil
}

// audit ghi một dòng audit của nhân viên --staff-email (fulfillment để bên gọi ghi audit, như lớp HTTP).
func (a *fixtureApply) audit(ctx context.Context, action, entity string, id uuid.UUID, before, after map[string]any) error {
	if err := identity.RecordAudit(ctx, a.tx, identity.AuditEntry{
		TenantID: a.actor.TenantID, ActorType: "staff", ActorID: a.actor.UserID.String(), Action: action,
		EntityType: entity, EntityID: id.String(), Before: before, After: after, RequestID: seedFixtureCommand,
	}); err != nil {
		return fmt.Errorf("ghi audit %s: %w", action, err)
	}
	return nil
}
