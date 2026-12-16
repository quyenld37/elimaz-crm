# Module CTV — chỗ làm khác kế hoạch 18/11 (và vì sao)

Kế hoạch gốc: `../../../../docs/superpowers/plans/2026-11-18-crm-p2-affiliate.md`. Chủ shop 16/12/2026: "dựa vào source hiện tại, có điều chỉnh thì cứ điều chỉnh".

| Kế hoạch | Làm | Vì sao |
|---|---|---|
| 5 migration 0800–0804, bảng campaigns, campaign_products, status_history, attribution_changes, terms_acceptances riêng | 1 migration 0800, 14 bảng; chiến dịch = quy tắc phạm vi `affiliate` có ngày bắt đầu/kết thúc; lịch sử trạng thái và đổi ghi nhận dùng `identity.audit_logs` có sẵn | Ít bảng, cùng ý nghĩa; audit đã có người làm, lúc, trước/sau |
| Mỗi sự kiện order.* một hàm (OnDelivered, OnCancelled, OnReturned, OnDeliveryReversed, SyncReturns, Resync) | Một đường `OnOrderEvent` → đọc trạng thái đơn, số đã trả qua view → `calc.Advance` đưa từng dòng về đúng trạng thái | Sự kiện lặp, trễ, dồn cục đều ra một sổ; test thuần 20.000 chuỗi ngẫu nhiên |
| Kỳ chi dựng bằng việc nền `affiliate.build_payout_run`, trạng thái `building`/`exported` | Dựng đồng bộ trong request (vài chục CTV); xuất Excel là GET không lưu tệp, không trạng thái exported | Không cần hàng đợi cho vài chục dòng; không giữ tệp có số tài khoản trên kho tệp |
| 70 operation | 52 operation: gộp reject/suspend/reactivate/close thành `POST /status`; bỏ `listAffiliateLinks` riêng (nằm trong `getAffiliate`), bỏ `getAffiliateStats`, campaigns | Đủ cho màn hình và website |
| `referral_ref` JSON có `v`, mẫu 2 KB | Object chuỗi→chuỗi (`linkCode`, `clickId`, `typedCode`, `placedByWebAccount`) theo `validReferral` của order hiện có | Không sửa module order |
| affiliate nhập `customer.NormalizePhone` | Lớp HTTP chuẩn hóa SĐT; module không nhập gói module nào | Giữ "không ai gọi, không gọi ai" tuyệt đối |
| `chat_ref` | Không có | Chủ shop 15/12: mọi chat qua Pancake |
| Mockup màn CRM và website duyệt trước | Chủ shop 16/12 cho tự thiết kế; website vẫn có cờ `AFFILIATE_ENABLED` tắt mặc định | Theo chỉ đạo đêm 16/12 |
