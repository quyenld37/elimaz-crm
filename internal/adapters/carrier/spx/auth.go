package spx

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"

	"elimaz.com.vn/crm/internal/modules/fulfillment"
)

// Tên khóa trong Credentials của tài khoản SPX (user_id, user_secret của 3.1 Create Account).
const (
	credUserID     = "user_id"
	credUserSecret = "user_secret"
)

// user là khóa tài khoản shop gửi trong thân mọi API đơn/phí.
type user struct {
	UserID     int64  `json:"user_id"`
	UserSecret string `json:"user_secret"`
}

// userOf đọc khóa tài khoản từ Credentials: thiếu, hay user_id không phải số dương → auth spx_no_credentials (không gọi
// mạng).
func userOf(acc fulfillment.Account) (user, error) {
	id, err := strconv.ParseInt(strings.TrimSpace(acc.Creds[credUserID]), 10, 64)
	secret := acc.Creds[credUserSecret]
	if err != nil || id <= 0 || secret == "" {
		return user{}, authErr(codeNoCreds)
	}
	return user{UserID: id, UserSecret: secret}, nil
}

type verifyData struct {
	MatchResult bool `json:"match_result"`
}

// CheckConnection gọi 3.2 account/verify với khóa của tài khoản: match_result true → OK; false → Health{OK: false,
// Detail: spx_credentials} và lỗi lớp auth; lỗi khác (app-id sai → auth spx_1005…) theo lớp của nó, Detail là mã lỗi.
func (a *Adapter) CheckConnection(ctx context.Context, acc fulfillment.Account) (fulfillment.Health, error) {
	if err := a.verify(ctx, acc); err != nil {
		return fulfillment.Health{Detail: errorCode(err)}, fmt.Errorf("kiểm kết nối SPX: %w", err)
	}
	return fulfillment.Health{OK: true}, nil
}

func (a *Adapter) verify(ctx context.Context, acc fulfillment.Account) error {
	u, err := userOf(acc)
	if err != nil {
		return err
	}
	var d verifyData
	if err := a.call(ctx, kindRead, "/open/api/v1/account/verify", u, &d); err != nil {
		return err
	}
	if !d.MatchResult {
		return authErr(codeCredentials)
	}
	return nil
}

// errorCode là CarrierError.Code của err ("" khi không phải lỗi hãng).
func errorCode(err error) string {
	var ce *fulfillment.CarrierError
	if errors.As(err, &ce) {
		return ce.Code
	}
	return ""
}
