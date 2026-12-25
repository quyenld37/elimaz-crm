package httpapi

import (
	"cmp"
	"context"
	"fmt"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/httpapi/gen"
	"elimaz.com.vn/crm/internal/modules/fulfillment"
	"elimaz.com.vn/crm/internal/modules/identity"
)

// Vùng fee_rules (plan cai-dat-may-chu, CD-2): bảng phí ship báo khách (fulfillment.settings.manage) và phí gợi ý lúc lên
// đơn (order.create). Audit ghi ở đây, cùng tx, có phí cũ và phí mới.

const feeRuleEntity = "fulfillment.fee_rule"

// ListFeeRules (GET /api/v1/settings/shipping-fee-rules): mọi dòng chưa xóa, theo thứ tự được chọn (tối đa 100 dòng).
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) ListFeeRules(ctx context.Context) (gen.ListFeeRulesRes, error) {
	var rules []fulfillment.FeeRule
	var wards map[string]string
	if err := h.catalogRead(ctx, func(tx pgx.Tx) (err error) {
		if rules, err = fulfillment.ListFeeRules(ctx, tx); err != nil {
			return err //nolint:wrapcheck // fulfillment đã bọc
		}
		wards, err = fulfillment.FeeRuleWardNames(ctx, tx, rules...)
		return err //nolint:wrapcheck // fulfillment đã bọc
	}); err != nil {
		return nil, fmt.Errorf("đọc bảng phí ship: %w", err)
	}
	out := &gen.FeeRuleList{Items: make([]gen.FeeRule, len(rules))}
	for i, r := range rules {
		out.Items[i] = *feeRuleOut(r, wards)
	}
	return out, nil
}

// CreateFeeRule (POST /api/v1/settings/shipping-fee-rules): sai luật → 422 setting_out_of_range; đủ 100 dòng → 422
// too_many_fee_rules.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) CreateFeeRule(ctx context.Context, req *gen.FeeRuleRequest, _ gen.CreateFeeRuleParams) (gen.CreateFeeRuleRes, error) {
	out, err := h.refusableWrite(ctx, http.StatusCreated, isShipmentRefusal, "thêm dòng phí ship",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			r, err := fulfillment.CreateFeeRule(ctx, tx, fulfillment.Actor{TenantID: u.TenantID, UserID: u.UserID}, feeRuleIn(req))
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			wards, err := fulfillment.FeeRuleWardNames(ctx, tx, r)
			if err != nil {
				return nil, err //nolint:wrapcheck // fulfillment đã bọc
			}
			return feeRuleOut(r, wards), h.audit(ctx, tx, u, "fulfillment.fee_rule.create", feeRuleEntity, r.ID, nil, r.AuditFields())
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.FeeRule), nil //nolint:forcetypeassert // fn trên trả *gen.FeeRule
}

// UpdateFeeRule (PUT /api/v1/settings/shipping-fee-rules/{feeRuleId}): thay cả dòng khi version khớp (lệch → 409); dòng
// không có hay đã xóa → 404.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) UpdateFeeRule(ctx context.Context, req *gen.UpdateFeeRuleRequest, params gen.UpdateFeeRuleParams) (gen.UpdateFeeRuleRes, error) {
	in := feeRuleIn(&gen.FeeRuleRequest{
		Name: req.Name, Priority: req.Priority, Active: req.Active, StartsOn: req.StartsOn, EndsOn: req.EndsOn,
		ValueFrom: req.ValueFrom, ValueTo: req.ValueTo, QtyFrom: req.QtyFrom, QtyTo: req.QtyTo,
		WeightFrom: req.WeightFrom, WeightTo: req.WeightTo,
		ProvinceCodes: req.ProvinceCodes, WardCodes: req.WardCodes, Fee: req.Fee,
	})
	out, err := h.refusableWrite(ctx, http.StatusOK, isShipmentRefusal, "sửa dòng phí ship",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, after, err := fulfillment.UpdateFeeRule(ctx, tx, params.FeeRuleId, req.Version, in)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			wards, err := fulfillment.FeeRuleWardNames(ctx, tx, after)
			if err != nil {
				return nil, err //nolint:wrapcheck // fulfillment đã bọc
			}
			return feeRuleOut(after, wards), h.audit(ctx, tx, u, "fulfillment.fee_rule.update", feeRuleEntity, after.ID,
				before.AuditFields(), after.AuditFields())
		})
	if err != nil {
		return nil, err
	}
	return out.(*gen.FeeRule), nil //nolint:forcetypeassert // fn trên trả *gen.FeeRule
}

// DeleteFeeRule (DELETE /api/v1/settings/shipping-fee-rules/{feeRuleId}?version=): xóa mềm khi version khớp.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) DeleteFeeRule(ctx context.Context, params gen.DeleteFeeRuleParams) (gen.DeleteFeeRuleRes, error) {
	if _, err := h.refusableWrite(ctx, http.StatusNoContent, isShipmentRefusal, "xóa dòng phí ship",
		func(tx pgx.Tx, u identity.AuthUser) (any, error) {
			before, err := fulfillment.DeleteFeeRule(ctx, tx, params.FeeRuleId, params.Version)
			if err != nil {
				return nil, err //nolint:wrapcheck // sentinel của fulfillment
			}
			return nil, h.audit(ctx, tx, u, "fulfillment.fee_rule.delete", feeRuleEntity, before.ID, before.AuditFields(), nil)
		}); err != nil {
		return nil, err
	}
	return &gen.DeleteFeeRuleNoContent{}, nil
}

// PickShippingFee (POST /api/v1/orders/shipping-fee, order.create): phí gợi ý cho đơn đang lên, chỉ đọc. Món không có của
// người bán mặc định → 422 variant_not_found.
//
//nolint:ireturn // chữ ký do ogen sinh (gen.Handler)
func (h *handler) PickShippingFee(ctx context.Context, req *gen.PickShippingFeeRequest) (gen.PickShippingFeeRes, error) {
	u, ok := authUser(ctx)
	if !ok {
		return nil, errNoAuthUser
	}
	in := fulfillment.FeeRequest{
		Lines: make([]fulfillment.FeeLine, len(req.Lines)), Subtotal: int64(req.Subtotal),
		ProvinceCode: req.ProvinceCode, WardCode: req.WardCode,
	}
	for i, l := range req.Lines {
		in.Lines[i] = fulfillment.FeeLine{VariantID: l.VariantId, Qty: l.Qty}
	}
	var pick fulfillment.FeePick
	if err := h.readAsDefaultSeller(ctx, u, func(tx pgx.Tx, seller uuid.UUID) (err error) {
		pick, err = fulfillment.PickShippingFee(ctx, tx, seller, in, h.now())
		return err //nolint:wrapcheck // sentinel của fulfillment
	}); err != nil {
		return nil, fmt.Errorf("gợi ý phí ship: %w", err)
	}
	out := &gen.ShippingFeePick{
		RuleId: gen.NilUUID{Null: true}, RuleName: pick.RuleName, Fee: gen.Money(pick.Fee), HasRules: pick.HasRules,
	}
	if pick.RuleID != nil {
		out.RuleId = gen.NewNilUUID(*pick.RuleID)
	}
	return out, nil
}

func feeRuleIn(r *gen.FeeRuleRequest) fulfillment.FeeRuleInput {
	return fulfillment.FeeRuleInput{
		Name: r.Name, Priority: r.Priority, Active: r.Active, StartsOn: r.StartsOn, EndsOn: optPtr(r.EndsOn),
		ValueFrom: optPtr(r.ValueFrom), ValueTo: optPtr(r.ValueTo),
		QtyFrom: optPtr(r.QtyFrom), QtyTo: optPtr(r.QtyTo),
		WeightFrom: optPtr(r.WeightFrom), WeightTo: optPtr(r.WeightTo),
		ProvinceCodes: r.ProvinceCodes, WardCodes: r.WardCodes, Fee: r.Fee,
	}
}

// feeRuleOut: wardNames là tên xã theo mã; mã không còn trong danh mục thì hiện chính mã đó.
func feeRuleOut(r fulfillment.FeeRule, wardNames map[string]string) *gen.FeeRule {
	out := &gen.FeeRule{
		ID: r.ID, Name: r.Name, Priority: r.Priority, Active: r.Active, StartsOn: r.StartsOn, EndsOn: gen.NilDate{Null: true},
		ValueFrom: nilInt64(r.ValueFrom), ValueTo: nilInt64(r.ValueTo), QtyFrom: nilInt32(r.QtyFrom), QtyTo: nilInt32(r.QtyTo),
		WeightFrom: nilInt32(r.WeightFrom), WeightTo: nilInt32(r.WeightTo),
		ProvinceCodes: r.ProvinceCodes, WardCodes: r.WardCodes, Fee: r.Fee, Version: r.Version,
	}
	out.Wards = make([]gen.FeeRuleWardsItem, len(r.WardCodes))
	for i, c := range r.WardCodes {
		out.Wards[i] = gen.FeeRuleWardsItem{Code: c, Name: cmp.Or(wardNames[c], c)}
	}
	if r.EndsOn != nil {
		out.EndsOn = gen.NewNilDate(*r.EndsOn)
	}
	return out
}

func nilInt64(v *int64) gen.NilInt64 {
	if v == nil {
		return gen.NilInt64{Null: true}
	}
	return gen.NewNilInt64(*v)
}

func nilInt32(v *int32) gen.NilInt32 {
	if v == nil {
		return gen.NilInt32{Null: true}
	}
	return gen.NewNilInt32(*v)
}
