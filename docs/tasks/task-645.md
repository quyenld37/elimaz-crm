# Task 645 — UI ux-2911 UI-KM: Khuyến mãi + Web W1–W18

Kế hoạch: `../../docs/superpowers/plans/2026-11-15-crm-m0-nen-tang-ban-5.md`. Loại việc (quy trình mục 3): A

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi: không áp dụng (task chỉ sửa console TypeScript, không đụng Go, openapi, SQL).
- Gói phụ thuộc ngược (go list): không áp dụng (không đổi Go).
- Operation OpenAPI bị chạm, oasdiff: không có (chỉ gọi API đã có; `console/src/api` không sửa).
- Chỗ dùng trên màn hình: 9 màn `console/src/screens/{ma-giam-gia,web-campaigns,flash-sales,birthday-gifts,web-banners,web-looks,web-carriers,web-intake,service-keys}` (chỉ trong các thư mục này, thêm route mới W2/W15 trong `route.tsx` của chính màn). Không sửa `ui/`, `shell/`.
- Câu sqlc, bảng, pha migration: không áp dụng.
- Test sẽ chạy: vitest các tệp test của 9 thư mục màn; `npx tsc --noEmit`; eslint các tệp đổi. Không Playwright/e2e.

## Tái dùng

- Đã kiểm: `console/src/ui/index.ts` (ActionMenu, DataTable, FormDialog, Dialog, Banner, Notice, SaveBar, useConflict, useUnsavedGuard, toast có Hoàn tác, StatTiles, Combobox, Segmented…).
- Dùng lại toàn bộ thành phần `ui/`; không viết thành phần mới trong màn. Thiếu gì ghi ở Việc phát hiện thêm.

## Soát thiết kế

Trả lời từng mục 5.1–5.12 (khớp kiến trúc) và 6.1–6.13 (đúng khi chạy đồng thời) của `docs/quy-trinh-lam-viec.md`; mục không áp dụng ghi "không áp dụng: <lý do>".

5.x/6.x (database, tiền, quyền, hàng đợi): không áp dụng cho mã mới — task chỉ đổi cách trình bày/điều hướng màn hình; mọi lời gọi API, khóa chống trùng (Idempotency-Key), quyền (`promotion.*`, `web.*`…), xử lý 409 và lỗi giữ nguyên hành vi hiện có (đổi chỗ hiển thị, không đổi lời gọi).

## Quyết định thay chủ shop

- QĐ-645-1: W16 (băng đỏ toàn CRM) và mục menu của W15 (Hãng trên web) / W17 (Cài đặt › Khóa dịch vụ) nằm ở `shell/` và Cài đặt chung = phần của UI-HT (643). Task này chỉ làm phần trong màn (trang Hãng trên web riêng có route; hook + thành phần băng `WebPausedNotice` đặt trong `screens/web-intake` để UI-HT gắn vào Layout). Phương án khác (tự sửa Layout.tsx) bị loại vì trái luật chia tệp.
- QĐ-645-2: Các câu 'chưa chắc' của mockup làm theo đề xuất: ô Đợt mã giữ như hiện tại; băng W16 chỉ máy tính; xóa banner có Hoàn tác và không hỏi xác nhận.
- QĐ-645-3 (lượt sửa xung đột với 639, merge ui-2911): `WebCarriers.tsx` giữ cả hai. Từ 645: trang riêng `WebCarriersPage` (W15, hai cột "Hãng khách thấy" / "Khi khách đặt hàng", section `aria-label="Hãng trên website"`). Từ 639: thẻ "Hãng trên website" còn là tab trong Kết nối vận chuyển (G12, `CarrierAccountsPage` gọi `<WebCarriers accounts manage />`); bỏ prop `focus`, `ref`, `useEffect` cuộn, `useId`. Chỗ khác nhau (tiêu đề, bố cục) theo mockup nhom-khuyen-mai-web.html. Test: giữ W15 và G12 (bỏ vế tab ở trang riêng vì trang riêng không có tab). Phương án khác: bỏ trang riêng, chỉ tab (trái mockup W15).
- Mục ★ cần máy chủ (xóa đợt nháp, xóa mã, đếm thẻ chiến dịch/flash, nhân bản chiến dịch/đợt) không làm.

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| 9 màn W1–W18 trong màn chạy đúng hành vi mockup (danh sách, form, route mới W2/W15, hoàn tác xóa banner, băng W16) | các tệp `*.test.tsx` trong 9 thư mục màn | `cd console && npx vitest run src/screens/{ma-giam-gia,web-campaigns,flash-sales,birthday-gifts,web-banners,web-looks,web-carriers,web-intake,service-keys}` | Test Files 34 passed, Tests 455 passed (sau khi gộp ui-2911) |
| Kiểu đúng | — | `cd console && npx tsc --noEmit` | không lỗi |
| Lint sạch | — | `cd console && npx eslint src/screens` | không lỗi (đã sửa 6 lỗi: toast thừa, comment jsx-a11y, optional chain, non-null) |

## Test bị xóa hoặc tắt

Không tắt (`skip`) test nào. Test bị thay vì mockup đổi hành vi (đã duyệt): `CouponList.test` bỏ kiểm số lần gọi list trong "Tạo mã" (tạo mã chuyển sang trang riêng W2); `CampaignList.test` bỏ kiểm "không link" khi không quyền (tên luôn là liên kết, W1), thay "cỡ trang 10" bằng "22 chiến dịch/20 dòng + Tải thêm" và "Bỏ mọi bộ lọc" (W4); `FlashSaleEditor.test` bỏ ô KPI "Suất" (mockup bỏ ô); `CouponDetail.test`, `SettingsTab.test`, `WebIntake.test`, `ServiceKeys.test` thay câu báo 409 cũ bằng hộp conflict chung (W13); `WebCarriers.test` thay "cuộn tới thẻ" bằng trang riêng (W15).

## Khác kế hoạch

(không có)

## Việc phát hiện thêm

- `ui/DataTable` chưa có `onRowClick` (W1 bấm cả dòng mở chi tiết): `ma-giam-gia/CouponList` và `web-campaigns/CampaignList` tạm dùng onClick ở div bọc ngoài. Giao T0 (634) thêm.
- `carriers/CarrierAccountsPage.tsx:262` (ngoài phạm vi, màn Kết nối vận chuyển) vẫn nhúng `<WebCarriers>` nên Hãng trên web có hai nơi sửa; gỡ khi 643/638 chạm màn đó.
- W16 (băng đỏ) và mục menu W15/W17: UI-HT (643) gắn `WebPausedNotice` vào Layout.

## E2E viết sẵn, chưa chạy

(không có: chủ shop 28/11 cấm Playwright)

## Reviewer

Kết luận: ĐẠT (lượt 2).
Lượt giải xung đột 639 (merge ui-2911): ĐẠT. Đọc toàn tệp WebCarriers.tsx, WebCarriers.test.tsx; đọc route.tsx, CarrierAccountsPage.tsx (phần liên quan), diff FulfillmentSettingsPage.tsx. Không phát hiện sai tính đúng; chú thích đầu hai tệp còn câu cũ (không ảnh hưởng).
Lượt 1 (2 reviewer, đọc toàn tệp: ma-giam-gia CreatePages/route/CouponForm/BatchForm/CouponList/CouponDetail/couponData/couponRules/copyCode; web-campaigns CampaignList/Editor/Dialogs/Rules; flash-sales List/Editor/Live; birthday-gifts BirthdayGifts/SettingsTab/BatchList; web-banners BannerEditor/listEditor; web-carriers WebCarriers/route; web-intake WebIntake; service-keys ServiceKeys; web-looks LookEditor) CẦN SỬA 4 điểm: (1) Kích hoạt… khi form dở → khóa nút khi dirty + test; (2) menu Thêm banner thiếu triggerText → sửa; (3) 409 ở WebIntake/ServiceKeys không refetch → refetch ngay; (4) thiếu ca W16 đang nhận → thêm. Điểm 5 (carriers nhúng WebCarriers) ghi Việc phát hiện thêm. Lượt 2: ĐẠT, không phát hiện. Vitest 9 màn: 34 file / 455 test qua; tsc, eslint sạch; ci-task cổng tĩnh trên GitHub (run 46896610416) xanh.
