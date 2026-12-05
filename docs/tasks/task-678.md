# Task 678 — Bộ phối đang ẩn: webLook trả 200 kèm hidden thay vì 404

Kế hoạch: `../../docs/superpowers/plans/2026-11-18-crm-m5-website-flash-sale.md` (Task 454 dòng 1538 "đã xóa → 404"; Task 464 dòng 1640 "trang `/bo-phoi` so với nguồn cũ, chênh phải bằng 0"). Loại việc (quy trình mục 3): A — lỗi lộ ra khi chạy website với CRM thật (05/12): bộ phối hết hạn hay tạm ẩn → CRM 404 → website hiện "Trang này không còn ở đây", nguồn cũ (`storefront-crm` `src/app/bo-phoi/[slug]/page.tsx`) hiện "Bộ phối … tạm hết". Phiên điều phối chốt 05/12: 200 `WebLook` kèm `hidden` (enum `LookHidden` sẵn có), chỉ bộ đã xóa 404; không đổi gì khách thấy so với nguồn cũ nên không cần chủ shop duyệt thêm.

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không. Trong `internal/httpapi/web/looks.go` (không xuất): `lookList`, `loadLooks` nhận `lookMode` thay cho `home bool` (mỗi hàm một chỗ gọi trong cùng tệp, cộng `HomeLooks`, `Look`); kiểu mới `lookMode`, hằng `looksAllKey`.
- Gói phụ thuộc ngược (go list): `internal/httpapi/web` ← `internal/httpapi`.
- Operation OpenAPI bị chạm, oasdiff: `webLook` (mô tả: bộ ẩn 200; `WebLook.hidden` mới, không bắt buộc, chỉ ở phản hồi); `WebLook` cũng là item của `webHomeLooks` nhưng ở đó không bao giờ có `hidden` (test). Mô tả `LookHidden`. Thay đổi hành vi: bộ ẩn trước 404 nay 200 — oasdiff không coi là phá vỡ (không đổi schema bắt buộc); website đang chờ đổi này (phiên điều phối nối phía website).
- Chỗ dùng trên màn hình: không (mã sinh `console/src/api/*.gen.ts` chỉ đổi kiểu, không màn nào dùng `WebLook`).
- Câu sqlc, bảng, pha migration: không.
- Bộ đệm web: thêm khóa `all` trong `SpaceLooks` (60 s) cho `webLook`; `content.looks.changed` → `EntityHomeLooks` làm mới cả vùng (`internal/wiring/webcache/mapping.go`, `byID` false) nên khóa mới cũng được xóa; khóa `home`, `link` không đổi nội dung.
- Test sẽ chạy: `internal/httpapi/web` (cổng kiểm task, từ xa).
- Ngoài phần bộ phối (để cổng jscpd xanh): `console/src/screens/web-carriers/WebCarriers.test.tsx` gom 3 đoạn "tích ô phí dự phòng rồi gõ phí" thành hàm `setFallback` (câu nhãn dài hơn sau Task 677 làm prettier tách dòng, thành đoạn trùng); chỉ test, không đổi hành vi. Chạy: `npx vitest run src/screens/web-carriers`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `content.LookStatuses`, `content.ForLink`, `webLook`, enum `gen.LookHidden` (đã dùng ở `WebLookHidden`).
- Dùng lại / viết mới vì: dùng lại đúng đường dựng bộ (`webLook`) và luật ẩn (`LookStatuses` với `ForLink`) của trang link, chỉ thêm chế độ "mọi bộ đã lưu" ghi lý do ẩn; không viết luật ẩn mới.

## Soát thiết kế

- 5.x: chỉ đổi lớp đọc web; quyền `web.catalog.read` như cũ; không ghi, không gọi ngoài. Bộ đã xóa (không còn trong danh sách đã lưu) vẫn 404 `not_found`.
- 6.x: không ghi, không khóa; khóa đệm mới theo cùng cách làm mới cả vùng như `home`, `link`; độ trễ ≤ 60 s như cũ.
- Dữ liệu cá nhân, tiền, hàng đợi: không áp dụng.
- Lộ thông tin: bộ ẩn trả cùng các trường như bộ đang hiện (tên, ảnh, món) — đúng như nguồn cũ vẫn mở trang của bộ đã lưu; lý do ẩn là enum công khai đã có ở `webHomeLooks`.

## Giao diện

Không áp dụng: không chạm màn (`console/src` chỉ có mã sinh `console/src/api/*.gen.ts` và một tệp test).

## Bằng chứng

| Tiêu chí | Test | Lệnh | Kết quả |
|---|---|---|---|
| Bộ không lên trang chủ: 200, không có khóa `hidden` (link key chữ hoa cũng được) | `internal/httpapi/web` `TestWebLook` | cổng kiểm task từ xa (blacksmith, run 47472563906, `-race`) | `REMOTE-TEST XANH`, `CI-TASK XANH` |
| Bộ hết giờ, chưa tới giờ, một món hết hàng: 200 kèm `hidden` `expired`, `scheduled`, `sold-out`, đúng id, tên, món | `TestWebLook` | như trên | qua |
| `home=false` vẫn chỉ gồm bộ đang hiện; `TestWebHomeLooks` (home=true, hidden của trang chủ) không đổi | `TestWebLook`, `TestWebHomeLooks` | như trên | qua |
| Mã lạ → 404 `not_found`; bộ đã xóa (cả bộ đang hiện và bộ hết giờ) → 404; khóa thiếu quyền → 403 | `TestWebLook` | như trên | qua |
| Cổng tĩnh | — | như trên | lượt 1 (run 47471848392) đỏ: lint `exhaustive` (switch thiếu `lookAll`), jscpd (`homeMode` giống `tools/loadkit/report.go`; 2 đoạn trùng trong `WebCarriers.test.tsx` từ Task 677) → sửa; lượt 2 `static: success` |
| Test màn Hãng trên web sau khi gom `setFallback` | `WebCarriers.test.tsx` | `cd console && npx vitest run src/screens/web-carriers`; `npx tsc --noEmit`; `npx eslint src/screens/web-carriers/` | `Tests 37 passed (37)`; không lỗi |

## Test bị xóa hoặc tắt

(không có; `TestWebLook` đổi kỳ vọng bộ hết giờ từ 404 sang 200 kèm `hidden: expired` theo quyết định 05/12, thêm ca chưa tới giờ, hết hàng, home=false.)

## Khác kế hoạch

Kế hoạch dòng 1538 chỉ ghi "đã xóa → 404"; OpenAPI và mã trước đây thêm "đang ẩn → 404", trái với dòng 1640 (trang `/bo-phoi` như nguồn cũ). Task này đưa về đúng kế hoạch.

## Việc phát hiện thêm

- Phía website: trang `/bo-phoi` ở chế độ CRM cần đọc `hidden` của `webLook` (có `hidden` → khối "tạm hết" kèm tên bộ như nguồn cũ) — việc phía website.

## Reviewer

Kết luận: ĐẠT (lượt 1, 05/12/2026). Không phát hiện ảnh hưởng tính đúng hay an toàn.

- Đã đối chiếu: home/link đi đúng đường cũ (nhánh mới chỉ ở `lookAll`); bộ ẩn luôn có `hidden` đúng lý do, không bao giờ `disabled` (vì `ForLink`); khóa `all` hết hiệu lực theo `content.looks.changed` (làm mới cả vùng `SpaceLooks`, `BumpSpace`); không sót chỗ gọi; `setFallback` giữ nguyên thao tác test.
- Ghi chú không chặn: chưa có ca `product-missing`, `photo-missing` cho `webLook` (cùng nhánh mã, luật ẩn đã test ở `content`); phía website `lookByKey` (`storefront-crm/src/server/crm/content.ts`) nay nhận 200 cho bộ ẩn — kiểm trong việc phía website.
