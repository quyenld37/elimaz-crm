# Website, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/website.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-cac-module-con-lai.md` ngay việc đó.

**Mục tiêu:** danh sách website và sáu mục của ELIMAZ chạy bằng dữ liệu giả; chủ shop chốt rồi mới nối API.

**Cách làm:** một thư mục `screens/website/` cho cả module; đường dẫn `/website`, `/website/:code/:block`. Mục nào hiện là do `blocks` của website, không viết riêng cho ELIMAZ. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. **Spec:** `docs/plan/website.md`, `DESIGN.md`. **Làn:** A.

**Cổng:** chủ shop báo bắt đầu. Plan đã duyệt 27/12 nhưng chủ shop dặn chưa làm.

## Chỗ dễ sai, người soát xem kỹ

1. Hai người cùng sửa danh sách banner, bộ phối: lưu là thay cả danh sách nên dễ đè mất của nhau. Có test (việc 2).
2. Khóa kết nối nằm lại trong bộ đệm, đường link hay log. Có test (việc 7).
3. Tạm dừng nhận đơn mà màn báo ngược trạng thái khi lưu lỗi. Có test (việc 5).
4. Chấm của bộ phối lệch khi ảnh đổi cỡ. Có test (việc 3).
5. Chuyển mục khi chưa lưu làm mất phần đang sửa. Kiểm tay (việc 1).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `screens/web-banners/bannerRules.ts`, `screens/web-carriers/webCarrierRules.ts`, `screens/service-keys/serviceKeyRules.ts` và test | Chuyển vào `screens/website/`; xóa năm thư mục `web-banners`, `web-looks`, `web-carriers`, `web-intake`, `service-keys` cũ, giữ chuyển hướng đường cũ |
| `shared/khung`: `PageHeader`, `Section`, `Popup`, `FormDialog`, `useLeaveGuard`, `VariantSearch`, `Suggest`, `MoneyInput`, `Pager`, `LockedItem`, `StatusBadge`, `usePerms` | Mọi mục |
| `screens/products/useUpload.ts` | Tải ảnh banner. Chuyển sang `shared/` vì hai màn cùng dùng |
| `app/idempotency.ts` `useWriteAction` | Mọi thao tác ghi |

`console` chưa có thư viện kéo thả: đổi thứ tự bằng nút mũi tên lên, xuống. Không thêm thư viện.

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
export type WebsiteBlock = "banners" | "looks" | "carriers" | "intake" | "settings" | "keys";
/** WS-1 */ export interface Website { id: string; code: string; name: string; domain: string; blocks: WebsiteBlock[]; paused: boolean; lastSeenAt?: string }
/** WS-4 */ export interface WebsiteSettings { hotline: string; email: string; supportHours: string; zaloUrl: string; facebookUrl: string; instagramUrl: string; tiktokUrl: string;
  household: boolean; businessName: string; taxCode: string; registeredOn: string; registeredAt: string; address: string; representative: string; moitUrl: string; version: number }
/** WS-2: thêm websiteId vào các API đang có */ export type WithWebsite<T> = T & { websiteId: string };
```

Còn lại dùng client sinh. Dữ liệu giả: `console/qa/fakeWebsite.ts`, đăng ký ở `devGia.ts`.

## Các việc

### Việc 1. Menu, danh sách website, khung một website (Sonnet)

**Tệp:** tạo `screens/website/{route,WebsiteList,WebsiteShell,NotLiveBar}.tsx`, `blocks.ts` và test, `console/qa/fakeWebsite.ts`; sửa `app/menu.ts`.

- [ ] **Bước 1: test đỏ trước** `blocksOf(site, perms)`: chỉ trả khối website có bật **và** người xem có quyền; không khối nào → menu Website ẩn.
- [ ] **Bước 2:** danh sách, khung có cột mục, mục khóa, dải vàng khi `lastSeenAt` trống. Bỏ sáu mục đã làm khỏi danh sách khóa ở `menu.ts`; các mục khóa còn lại chuyển vào trong khung. Đường `/website/khoa-dich-vu` không còn nằm ở Cài đặt.
- [ ] **Bước 3:** dữ liệu giả có thêm một website thứ hai **chỉ để thử khung** (hai khối), bật bằng công tắc của bản giả. Kiểm 1512, 768, 375; commit, báo điều phối đánh ✅.

### Việc 2. Banner trang chủ (Opus)

**Tệp:** tạo trong `screens/website/banners/`: `BannerScreen.tsx`, `BannerForm.tsx`, `BannerPreview.tsx`, `bannerRules.ts` và test.

- [ ] **Bước 1: test đỏ trước** `mergeConflict(base, mine, theirs)`: người khác thêm banner D, mình sửa banner A → giữ cả hai; hai người cùng sửa A → hỏi, không tự chọn; người khác xóa banner mình đang sửa → hỏi.
- [ ] **Bước 2:** danh sách, form theo năm loại, xem trước hai cỡ. Lý do ẩn lấy từ `previewBanners`, màn không tự tính. Ảnh đang xử lý vẫn lưu được, ghi "Đang xử lý ảnh".
- [ ] **Bước 3:** bản xem trước là hình mô phỏng, ghi rõ "Gần giống website". Kiểm 0, 1, 8 banner, chữ dài hết cỡ, thiếu ảnh điện thoại; commit, báo điều phối đánh ✅.

### Việc 3. Bộ phối (Opus)

**Tệp:** tạo trong `screens/website/looks/`: `LookLibrary.tsx`, `LookEditor.tsx`, `DotImage.tsx`, `lookRules.ts` và test.

- [ ] **Bước 1: test đỏ trước** `dotAt(event, rect)` trả phần trăm 0 đến 100, làm tròn 2 số, đúng khi ảnh thu nhỏ một nửa, không vượt mép. `canGoHome(looks)`: đủ 6 → từ chối. Xung đột dùng lại `mergeConflict` (chuyển lên `screens/website/`).
- [ ] **Bước 2:** thư viện 500 bộ phân trang 20, tìm theo tên và mã sản phẩm. Ô soạn: chọn món, ảnh, chấm, màu. Chấm chỉnh được bằng phím mũi tên.
- [ ] **Bước 3:** kiểm 0, 6, 500 bộ, 1 và 3 món, đặt chấm bằng ngón tay ở 375; commit, báo điều phối đánh ✅.

### Việc 4. Hãng giao (Sonnet)

**Tệp:** tạo trong `screens/website/carriers/`: `CarrierBlock.tsx`, `webCarrierRules.ts` và test chuyển từ thư mục cũ.

- [ ] Bật tắt, thứ tự, ưu tiên, phí dự phòng. Tắt hãng cuối cùng thì khóa nút kèm lý do. Phí dự phòng trống → dải cảnh báo; `0` là miễn phí, khác với trống. Kiểm một hãng, hãng lỗi, chỉ có quyền xem; commit, báo điều phối đánh ✅.

### Việc 5. Nhận đơn (Sonnet)

**Tệp:** tạo `screens/website/intake/IntakeBlock.tsx` và test.

- [ ] **Bước 1: test đỏ trước:** lưu lỗi → công tắc về đúng trạng thái máy chủ, câu "Website vẫn đang nhận đơn"; 409 → tải lại, hiện ai vừa đổi; lý do trống → không gửi.
- [ ] **Bước 2:** công tắc, hộp hỏi lại, câu về đơn trong hàng đợi. Thẻ ở danh sách website đổi theo ngay. Commit, báo điều phối đánh ✅.

### Việc 6. Cài đặt website (Sonnet)

**Tệp:** tạo `screens/website/settings/SettingsBlock.tsx`, `settingsRules.ts` và test.

- [ ] Ba nhóm ô, kiểm link và email dưới ô, thanh chưa lưu, 409 thì tải bản mới và giữ phần đang gõ. Mốc miễn phí giao và các mục khóa hiện có ổ khóa. Dòng nhắc: khác với Thông tin shop in trên phiếu. Commit, báo điều phối đánh ✅.

### Việc 7. Khóa kết nối (Opus)

**Tệp:** tạo `screens/website/keys/{KeyBlock,NewKeyDialog}.tsx` và test.

- [ ] **Bước 1: test đỏ trước:** đóng hộp → khóa không còn trong DOM và bộ đệm TanStack Query; đóng khi chưa sao chép → hỏi lại; bấm Tạo hai lần → một yêu cầu; mất mạng sau khi gửi → báo "Có thể đã tạo khóa, xem danh sách và thu hồi", không tự gửi lại.
- [ ] **Bước 2:** danh sách, tạo, thu hồi. Thu hồi khóa dùng trong 24 giờ qua → nhắc website đang dùng khóa này. Commit, báo điều phối đánh ✅.

### Việc 8. Tự kiểm trọn luồng (Opus)

- [ ] Bốn luồng ở việc 8 của plan module, tại 1512, 768, 375; thiếu từng quyền; tên và chữ dài hết cỡ.
- [ ] Gói ảnh ở `docs/plan/bang-chung/website/`, có mục "Chưa kiểm gì". Gửi chủ shop chốt.

### Việc 9. Nối API thật (Sonnet; nhánh và pull request riêng)

- [ ] Chờ WS-1, WS-2, WS-4 gộp. Thay `pendingApi.ts` bằng client sinh; mọi lời gọi gửi `websiteId`.
- [ ] Ở bản dev: tạo khóa, gọi API website bằng khóa đó, thấy đúng banner, bộ phối, cài đặt vừa lưu; tạm dừng thì đơn web bị từ chối.
- [ ] `crm import-website-data` chạy khô với tệp xuất từ website, báo số banner, bộ phối. Chạy thật trên máy chủ: **chủ shop OK riêng**. Kiểm, commit, báo điều phối đánh ✅.
