package queries

import (
	"context"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// shipmentsByTrackingSQL: vận đơn của người bán $1 có mã vận đơn (bỏ mọi khoảng trắng, viết hoa) bằng $2 đã chuẩn hóa
// như NormalizeTrackingCode. Tối đa 50 vận đơn: mã chỉ duy nhất theo hãng nên có thể trùng giữa hãng.
const shipmentsByTrackingSQL = `SELECT s.id
FROM fulfillment.shipments_v AS s
WHERE s.seller_id = $1
  AND s.tracking_code IS NOT NULL
  AND upper(regexp_replace(s.tracking_code, '\s', '', 'g')) = $2
ORDER BY s.id DESC
LIMIT 50`

// trackingOfShipmentsSQL: mã vận đơn của các vận đơn $1 (bỏ vận đơn chưa có mã).
const trackingOfShipmentsSQL = `SELECT s.id, s.tracking_code
FROM fulfillment.shipments_v AS s
WHERE s.id = ANY($1)
  AND s.tracking_code IS NOT NULL`

// NormalizeTrackingCode bỏ mọi khoảng trắng và viết hoa mã vận đơn (nhãn in, tay gõ hay camera đọc có thể lệch hai điều
// này); rỗng nghĩa là không có mã.
func NormalizeTrackingCode(code string) string {
	return strings.ToUpper(strings.Join(strings.Fields(code), ""))
}

// ShipmentIDsByTrackingCode trả id các vận đơn của người bán sellerID có mã vận đơn khớp code sau khi chuẩn hóa (hoa,
// thường, khoảng trắng không phân biệt; khớp đúng cả chuỗi, không khớp một phần). code chuẩn hóa ra rỗng → không có.
// Dùng cho lọc phiếu hoàn theo mã quét (G11, Task 649); order không được gọi fulfillment nên đọc view ở đây. Chạy trong
// tenancy.WithTenant.
func ShipmentIDsByTrackingCode(ctx context.Context, tx pgx.Tx, sellerID uuid.UUID, code string) ([]uuid.UUID, error) {
	norm := NormalizeTrackingCode(code)
	if norm == "" {
		return nil, nil
	}
	rows, err := tx.Query(ctx, shipmentsByTrackingSQL, sellerID, norm)
	if err != nil {
		return nil, fmt.Errorf("tìm vận đơn theo mã: %w", err)
	}
	ids, err := pgx.CollectRows(rows, pgx.RowTo[uuid.UUID])
	if err != nil {
		return nil, fmt.Errorf("đọc vận đơn theo mã: %w", err)
	}
	return ids, nil
}

// TrackingCodesOfShipments trả mã vận đơn (nguyên văn) theo id cho các vận đơn có mã; vận đơn không có hay chưa có mã
// vắng khỏi kết quả. Chạy trong tenancy.WithTenant.
func TrackingCodesOfShipments(ctx context.Context, tx pgx.Tx, ids []uuid.UUID) (map[uuid.UUID]string, error) {
	type codeRow struct {
		ID   uuid.UUID
		Code string
	}
	rows, err := tx.Query(ctx, trackingOfShipmentsSQL, ids)
	if err != nil {
		return nil, fmt.Errorf("đọc mã vận đơn của vận đơn: %w", err)
	}
	list, err := pgx.CollectRows(rows, pgx.RowToStructByPos[codeRow])
	if err != nil {
		return nil, fmt.Errorf("đọc dòng mã vận đơn: %w", err)
	}
	out := make(map[uuid.UUID]string, len(list))
	for _, r := range list {
		out[r.ID] = r.Code
	}
	return out, nil
}
