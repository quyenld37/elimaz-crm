package httpapi

// Bảng đổi lỗi của module CTV (affiliate, Task 282–301) sang mã HTTP (luật Task 441).

import (
	"errors"
	"net/http"

	"elimaz.com.vn/crm/internal/modules/affiliate"
)

// Mã lỗi chỉ vùng CTV trả.
const (
	codeNotAffiliate        = "not_affiliate"
	codeAffiliatePhoneTaken = "affiliate_phone_taken"
	codeAlreadyApplied      = "already_applied"
	codeTermsOutdated       = "terms_outdated"
	codeTermsExists         = "terms_exists"
	codeProgramClosed       = "program_closed"
	codePilotFull           = "pilot_full"
	codeTierClosed          = "tier_closed"
	codeIdentityUnverified  = "identity_unverified"
	codeRetroactiveRule     = "retroactive_rule"
	codeSelfApproval        = "self_approval"
	codePayoutStale         = "payout_stale"
	codePayoutsLocked       = "payouts_locked"
	codeTrialRequired       = "trial_required"
	codeTaxUnconfirmed      = "tax_unconfirmed"
	codeDefaultRuleNeeded   = "default_rule_needed"
	codeProfileUnverified   = "profile_unverified"
	codeAffiliateSuspended  = "affiliate_suspended"
	codePeriodNotEnded      = "period_not_ended"
	codeRunExists           = "run_exists"
	codeAttributionLocked   = "attribution_locked"
	codeBalanceOpen         = "balance_open"
	codeClickTooOld         = "click_too_old"
	codeHolderMismatch      = "holder_mismatch"
	codeKeysMissing         = "keys_missing"
	codePolicyIncomplete    = "policy_incomplete"
	codeDuplicateIdentity   = "duplicate_identity"
	codeCommissionPaid      = "affiliate_commission_paid"
	codeApprovalRequired    = "approval_required"
	codeAffiliateBuyer      = "affiliate_buyer"
	codeRequestOpen         = "request_open"
)

// affiliateError đổi lỗi nghiệp vụ của module CTV sang mã HTTP.
func affiliateError(err error) (status int, code string, ok bool) {
	var in *affiliate.InputError
	var missing *affiliate.MissingError
	switch {
	case errors.As(err, &in):
		return http.StatusUnprocessableEntity, codeInvalidInput, true
	case errors.As(err, &missing):
		return http.StatusUnprocessableEntity, codePolicyIncomplete, true
	}
	return matchError(err, []errorMapping{
		{affiliate.ErrNotFound, http.StatusNotFound, codeNotFound},
		{affiliate.ErrNotAffiliate, http.StatusNotFound, codeNotAffiliate},
		{affiliate.ErrVersionConflict, http.StatusConflict, codeVersionConflict},
		{affiliate.ErrPhoneTaken, http.StatusConflict, codeAffiliatePhoneTaken},
		{affiliate.ErrAlreadyApplied, http.StatusConflict, codeAlreadyApplied},
		{affiliate.ErrCodeTaken, http.StatusConflict, codeCodeTaken},
		{affiliate.ErrTermsExists, http.StatusConflict, codeTermsExists},
		{affiliate.ErrPayoutStale, http.StatusConflict, codePayoutStale},
		{affiliate.ErrRunExists, http.StatusConflict, codeRunExists},
		{affiliate.ErrSelfApproval, http.StatusForbidden, codeSelfApproval},
		{affiliate.ErrAttributionLocked, http.StatusForbidden, codeAttributionLocked},
		{affiliate.ErrInvalidTransition, http.StatusUnprocessableEntity, codeInvalidTransition},
		{affiliate.ErrTermsOutdated, http.StatusUnprocessableEntity, codeTermsOutdated},
		{affiliate.ErrProgramClosed, http.StatusUnprocessableEntity, codeProgramClosed},
		{affiliate.ErrPilotFull, http.StatusUnprocessableEntity, codePilotFull},
		{affiliate.ErrTierClosed, http.StatusUnprocessableEntity, codeTierClosed},
		{affiliate.ErrIdentityUnverified, http.StatusUnprocessableEntity, codeIdentityUnverified},
		{affiliate.ErrRetroactiveRule, http.StatusUnprocessableEntity, codeRetroactiveRule},
		{affiliate.ErrPayoutsLocked, http.StatusUnprocessableEntity, codePayoutsLocked},
		{affiliate.ErrTrialRequired, http.StatusUnprocessableEntity, codeTrialRequired},
		{affiliate.ErrTaxUnconfirmed, http.StatusUnprocessableEntity, codeTaxUnconfirmed},
		{affiliate.ErrDefaultRuleNeeded, http.StatusConflict, codeDefaultRuleNeeded},
		{affiliate.ErrProfileUnverified, http.StatusConflict, codeProfileUnverified},
		{affiliate.ErrAffiliateSuspended, http.StatusConflict, codeAffiliateSuspended},
		{affiliate.ErrDuplicateIdentity, http.StatusConflict, codeDuplicateIdentity},
		{affiliate.ErrCommissionPaid, http.StatusConflict, codeCommissionPaid},
		{affiliate.ErrApprovalRequired, http.StatusConflict, codeApprovalRequired},
		{affiliate.ErrRequestOpen, http.StatusConflict, codeRequestOpen},
		{affiliate.ErrNotRequester, http.StatusForbidden, codeForbidden},
		{errForbiddenTarget, http.StatusForbidden, codeForbidden},
		{affiliate.ErrAffiliateBuyer, http.StatusUnprocessableEntity, codeAffiliateBuyer},
		{affiliate.ErrPeriodNotEnded, http.StatusUnprocessableEntity, codePeriodNotEnded},
		{affiliate.ErrBalanceOpen, http.StatusUnprocessableEntity, codeBalanceOpen},
		{affiliate.ErrClickTooOld, http.StatusUnprocessableEntity, codeClickTooOld},
		{affiliate.ErrHolderMismatch, http.StatusUnprocessableEntity, codeHolderMismatch},
		{affiliate.ErrAmountOverflow, http.StatusUnprocessableEntity, codeInvalidInput},
		{affiliate.ErrKeysMissing, http.StatusServiceUnavailable, codeKeysMissing},
	})
}

// affiliateDetail: lỗi CTV có trường chi tiết trong thân, chỉ mã và số tiền, không dữ liệu cá nhân.
func affiliateDetail(err error) (errorBody, int, bool) {
	// affiliate_phone_taken của đường nhân viên kèm hồ sơ CTV đang giữ SĐT, để màn mở hồ sơ đó (CTV-4).
	if e, ok := errors.AsType[*affiliate.PhoneTakenError](err); ok {
		id := e.AffiliateID.String()
		return errorBody{Error: codeAffiliatePhoneTaken, AffiliateID: &id}, http.StatusConflict, true
	}
	if e, ok := errors.AsType[*affiliate.DuplicateIdentityError](err); ok {
		id := e.AffiliateID.String()
		body := errorBody{Error: codeDuplicateIdentity, AffiliateID: &id}
		if e.Code != "" {
			body.AffiliateCode = &e.Code
		}
		if e.Debt > 0 {
			body.DebtAmount = &e.Debt
		}
		return body, http.StatusConflict, true
	}
	if e, ok := errors.AsType[*affiliate.CommissionPaidError](err); ok {
		return errorBody{Error: codeCommissionPaid, PaidCommissionAmount: &e.Amount}, http.StatusConflict, true
	}
	return errorBody{}, 0, false
}

// isAffiliateRefusal: lỗi nghiệp vụ của module CTV (câu trả lời không đổi gì, không lưu theo khóa chống trùng).
func isAffiliateRefusal(err error) bool {
	_, _, ok := affiliateError(err)
	return ok
}
