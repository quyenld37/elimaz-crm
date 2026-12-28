package affiliate

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"elimaz.com.vn/crm/internal/modules/affiliate/internal/store"
)

// Mỗi CCCD một CTV (CTV-9): tìm hồ sơ khác theo 4 số cuối rồi giải mã, so số đầy đủ trong bộ nhớ. Số giải mã không ra khỏi
// tệp này: không vào lỗi, log, audit hay câu trả lời.

// ProfileTwin là CTV khác có hồ sơ nhận tiền trùng; Code rỗng: chưa được cấp mã.
type ProfileTwin struct {
	AffiliateID uuid.UUID
	Code        string
}

func profileTwins(ctx context.Context, tx pgx.Tx, p store.AffiliateAffiliatePayoutProfile) ([]store.ProfileTwinsRow, error) {
	rows, err := store.New(tx).ProfileTwins(ctx, store.ProfileTwinsParams{
		AffiliateID: p.AffiliateID, IDNumberLast4: p.IDNumberLast4, BankBin: p.BankBin, BankAccountLast4: p.BankAccountLast4,
	})
	if err != nil {
		return nil, fmt.Errorf("tìm hồ sơ nhận tiền trùng: %w", err)
	}
	return rows, nil
}

// checkTwins so hồ sơ p với hồ sơ của CTV khác. CCCD trùng CTV đang chờ duyệt, đang hoạt động, tạm dừng, hay đã đóng mà số
// dư âm (còn nợ) → *DuplicateIdentityError, dù hồ sơ kia đã duyệt hay chưa; CTV đã xóa, bị từ chối, đã đóng hết nợ thì qua.
// Trả các CTV cùng tài khoản ngân hàng. Không giải mã được → lỗi, không coi là không trùng.
func (w Writer) checkTwins(ctx context.Context, tx pgx.Tx, p store.AffiliateAffiliatePayoutProfile, tenant uuid.UUID) ([]ProfileTwin, error) {
	rows, err := profileTwins(ctx, tx, p)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	mine, err := w.openField(tenant, p.AffiliateID, colIDNumber, p.IDNumberEnc, p.IDNumberKid)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		if mine == "" || r.IDNumberLast4 != p.IDNumberLast4 || (r.Status == StatusClosed && r.Approved >= 0) {
			continue
		}
		other, err := w.openField(tenant, r.AffiliateID, colIDNumber, r.IDNumberEnc, r.IDNumberKid)
		if err != nil {
			return nil, err
		}
		if other != mine {
			continue
		}
		dup := &DuplicateIdentityError{AffiliateID: r.AffiliateID, Code: r.Code}
		if r.Status == StatusClosed {
			dup.Debt = -r.Approved
		}
		return nil, dup
	}
	return w.sameBank(p, rows, tenant)
}

// sameBank lọc trong rows các CTV có cùng ngân hàng và số tài khoản với hồ sơ p.
func (w Writer) sameBank(p store.AffiliateAffiliatePayoutProfile, rows []store.ProfileTwinsRow, tenant uuid.UUID) ([]ProfileTwin, error) {
	mine, err := w.openField(tenant, p.AffiliateID, colBankAccount, p.BankAccountEnc, p.BankAccountKid)
	if err != nil || mine == "" {
		return nil, err
	}
	var out []ProfileTwin
	for _, r := range rows {
		if r.BankBin != p.BankBin || r.BankAccountLast4 != p.BankAccountLast4 {
			continue
		}
		other, err := w.openField(tenant, r.AffiliateID, colBankAccount, r.BankAccountEnc, r.BankAccountKid)
		if err != nil {
			return nil, err
		}
		if other == mine {
			out = append(out, ProfileTwin{AffiliateID: r.AffiliateID, Code: r.Code})
		}
	}
	return out, nil
}

// SharedBank trả CTV khác dùng cùng tài khoản ngân hàng với CTV affiliateID, cho màn hồ sơ nhân viên. Chưa có hồ sơ, hay
// máy chủ chưa cấu hình khóa mã hóa → rỗng.
func (w Writer) SharedBank(ctx context.Context, tx pgx.Tx, affiliateID, tenant uuid.UUID) ([]ProfileTwin, error) {
	if w.Keys == nil {
		return nil, nil
	}
	p, err := store.New(tx).GetProfile(ctx, affiliateID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("đọc hồ sơ nhận tiền: %w", err)
	}
	rows, err := profileTwins(ctx, tx, p)
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	return w.sameBank(p, rows, tenant)
}
