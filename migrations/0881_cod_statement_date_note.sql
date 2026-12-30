-- Bảng kê COD: ngày đối soát và ghi chú của kế toán lúc nhập tệp (docs/plan/ky-thuat/doi-soat-may-chu.md, DS-1).
-- Pha mở rộng: hai cột cho phép rỗng. Ghi một lần lúc chèn (crm_app đã có INSERT trên cả bảng), không cấp UPDATE.
-- Ghi chú là chữ tự do: không vào log, audit.

-- +goose Up
ALTER TABLE cash.cod_statements
    ADD COLUMN statement_date date NULL,
    ADD COLUMN note text NULL CHECK (char_length(note) <= 500);
