-- Link thanh toán của đơn (TT-8, docs/plan/ky-thuat/thanh-toan-truc-tuyen-may-chu.md): trang của khách tìm lượt theo băm
-- của token, không quét cả bảng lượt. Pha mở rộng: chỉ thêm một index, chưa lượt nào có băm. Không CONCURRENTLY: lý do ở 0603.

-- +goose Up
CREATE UNIQUE INDEX payment_attempts_link_token ON cash.payment_attempts (tenant_id, link_token_sha256)
    WHERE link_token_sha256 IS NOT NULL;
