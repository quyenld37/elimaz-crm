# Task 653 — UI ux-2911: sửa test 632 ShipmentCard sau gộp main

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không có (chỉ console, 2 tệp test/testkit).
- Gói phụ thuộc ngược: không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm: không.
- Chỗ dùng trên màn hình: `ShipmentCard.test.tsx` (chỉ test); `carriersTestkit.tsx` dùng bởi các test trong screens/carriers và screens/web-carriers. Mã màn không đổi: bố cục 638 vẫn giữ hành vi 632 (mục Hủy / đổi hãng mờ trong Thêm ▾ + câu SPX hiện trong thẻ).
- Câu sqlc, bảng, migration: không.
- Test sẽ chạy: vitest src/screens/{shipping,don,carriers,auto-dispatch,web-carriers,cai-dat-don} + cả bộ console, tsc, eslint, prettier.

## Tái dùng

- Đã kiểm: dùng `moreItem`, `isOff` có sẵn trong shippingTestkit.
- Dùng lại hai hàm trên; không viết mới.

## Soát thiết kế

Mục 5.1–5.12 và 6.1–6.13: không áp dụng: chỉ sửa test và mock của console, không đụng database, tiền, quyền, hàng đợi.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 632 giữ trên bố cục 638 (SPX: câu "Khách hủy — yêu cầu hoàn"; hãng khác: câu cũ; nút mờ) | ShipmentCard.test.tsx › Task 632 | `npx vitest run src/screens/shipping/ShipmentCard.test.tsx` | 45 passed |
| Hết lỗi render SettingsForm (trước sửa 5 dòng lỗi) | FulfillmentSettingsPage.test.tsx | `vitest run ... --reporter=verbose \| grep -c "reading 'awaiting_pickup'"` | trước 5, sau 0 |
| Cả bộ console sau sửa | toàn bộ | ci-task (static: vitest cả bộ, jscpd, lint) | CI-TASK XANH, run 46942924298 (lượt đầu đỏ jscpd vì 6 dòng trùng với screenTestkit, đã gom lại) |

## Test bị xóa hoặc tắt

(không có)

## Quyết định thay chủ shop

QĐ-653-a: test 632 tìm nút "Hủy / đổi hãng" dạng button, còn 638 (D10) đưa nó vào menu "Thêm ▾" → sửa test (moreItem + isOff), không sửa màn; đưa nút ra ngoài sẽ trái mockup D10.
QĐ-653-b: lỗi SettingsForm do fake carriers trả `{}` cho PUT /fulfillment-settings; sửa fake trả cài đặt đã lưu (version+1) như máy chủ thật, không thêm kiểm undefined vào màn (kiểu API không cho thiếu).

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

(không có)

## Reviewer

Kết luận: ĐẠT (2 lượt; lượt 2 sau khi gom lại writeReply cho hết jscpd). Không phát hiện phải sửa.
Tệp reviewer đã đọc toàn bộ: console/src/screens/shipping/ShipmentCard.test.tsx, ShipmentCard.tsx, shippingTestkit.tsx (moreItem, isOff), console/src/screens/carriers/carriersTestkit.tsx, FulfillmentSettingsPage.test.tsx; grep các test dùng carriersTestkit.
