-- Danh sách món gửi hãng khi giao một phần (Task 625): cân nặng biến thể đọc qua view công bố của catalog (ngoại lệ
-- chỉ-đọc-view của fulfillment, docs/views.md; fulfillment không nhập gói catalog). Chạy trong tx Ship (tenant).

-- name: VariantWeights :many
-- Gam mỗi món của các biến thể @variant_ids của người bán @seller_id; NULL là chưa nhập cân nặng (biến thể không có →
-- không có dòng).
SELECT variant_id, weight_grams
FROM catalog.variants_v
WHERE seller_id = @seller_id AND variant_id = ANY(@variant_ids::uuid[]);
