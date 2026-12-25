package inventory

import (
	"context"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// RecomputeCosts mở recomputeCosts cho test: dựng lại Giá vốn của đúng các mã.
func (w Writer) RecomputeCosts(ctx context.Context, tx pgx.Tx, variantIDs []uuid.UUID) error {
	return w.recomputeCosts(ctx, tx, variantIDs)
}
