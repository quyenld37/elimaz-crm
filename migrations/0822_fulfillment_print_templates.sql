-- Mẫu in của shop (plan cai-dat-may-chu, CD-3): sổ chỉ ghi thêm, mỗi lần Lưu là một bản mới của một loại phiếu; bản có
-- version lớn nhất là bản đang dùng, các bản trước là lịch sử. Chưa có dòng nào: dùng mẫu gốc của CRM, in 1 bản. Chủ dữ
-- liệu: module fulfillment. body NULL: quay về mẫu gốc; body khác NULL đã qua fulfillment.ValidateBody (không mã chạy
-- được, không tải gì từ ngoài). Khóa: ADR-46, chỉ chèn.
-- Pha mở rộng: chỉ thêm bảng mới.

-- +goose Up
CREATE TABLE fulfillment.print_template_versions (
    id         uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id  uuid NOT NULL REFERENCES platform.tenants (id),
    kind       text NOT NULL CHECK (kind IN ('a4', 'a5', 'a4x4', 'k80', 'nhan', 'tra')),
    version    integer NOT NULL CHECK (version > 0),
    body       text CHECK (body <> '' AND octet_length(body) <= 102400),
    copies     smallint NOT NULL CHECK (copies BETWEEN 1 AND 5),
    created_by uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, kind, version)
);
SELECT platform.enable_tenant_rls('fulfillment.print_template_versions');

GRANT SELECT, INSERT ON fulfillment.print_template_versions TO crm_app;
