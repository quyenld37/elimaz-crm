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
	codePeriodNotEnded      = "period_not_ended"
	codeRunExists           = "run_exists"
	codeAttributionLocked   = "attribution_locked"
	codeBalanceOpen         = "balance_open"
	codeClickTooOld         = "click_too_old"
	codeHolderMismatch      = "holder_mismatch"
	codeKeysMissing         = "keys_missing"
	codePolicyIncomplete    = "policy_incomplete"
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
		{affiliate.ErrPeriodNotEnded, http.StatusUnprocessableEntity, codePeriodNotEnded},
		{affiliate.ErrBalanceOpen, http.StatusUnprocessableEntity, codeBalanceOpen},
		{affiliate.ErrClickTooOld, http.StatusUnprocessableEntity, codeClickTooOld},
		{affiliate.ErrHolderMismatch, http.StatusUnprocessableEntity, codeHolderMismatch},
		{affiliate.ErrAmountOverflow, http.StatusUnprocessableEntity, codeInvalidInput},
		{affiliate.ErrKeysMissing, http.StatusServiceUnavailable, codeKeysMissing},
	})
}

// isAffiliateRefusal: lỗi nghiệp vụ của module CTV (câu trả lời không đổi gì, không lưu theo khóa chống trùng).
func isAffiliateRefusal(err error) bool {
	_, _, ok := affiliateError(err)
	return ok
}
