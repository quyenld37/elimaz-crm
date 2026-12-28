-- Khoản hoàn nguồn order_excess: tiền khách đã trả nhiều hơn số đơn còn phải thu, khi đơn sửa rẻ đi hay hãng giao hỏng và
-- hàng đã về kho (chủ shop chốt 28/12/2026: hoàn đủ, không tự trừ phí ship).
--
-- Đường lùi: bản cũ không ghi nguồn này; nó đọc được dòng đã ghi và vẫn chi, miễn được.

-- +goose Up
-- contract: chỉ nới danh sách nguồn (mọi dòng cũ vẫn hợp lệ)
ALTER TABLE cash.refund_obligations DROP CONSTRAINT refund_obligations_source_check;
ALTER TABLE cash.refund_obligations
    ADD CONSTRAINT refund_obligations_source_check CHECK (
        source IN ('order_cancel', 'customer_return', 'exchange', 'partial_delivery', 'order_excess')
    );
