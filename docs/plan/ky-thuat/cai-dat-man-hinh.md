# Cài đặt, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/cai-dat.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-cac-module-con-lai.md` ngay việc đó.

**Mục tiêu:** trang Cài đặt và bốn màn làm được (Đơn hàng và vận chuyển, Cài đặt chung, Mẫu in, Nguồn đơn hàng) chạy bằng dữ liệu giả, đủ mọi mục của Nhanh, mục chưa làm có ổ khóa.

**Cách làm:** số việc theo đúng số của plan module; việc 2 (Nhân viên) do phiên Phân quyền dựng. Danh sách mục khóa là dữ liệu, không viết tay từng màn. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. **Spec:** `docs/plan/cai-dat.md`, `docs/luong-nhanh/cai-dat.md`, `DESIGN.md`. **Làn:** A.

**Đổi so với plan module (xem lại Nhanh 25/12):** form phí ship báo khách có thêm Ngày bắt đầu, Ngày kết thúc, Kênh bán, Khối lượng, bốn kiểu phí và Chọn hãng. Ô nào làm, ô nào khóa: bảng ở `cai-dat-may-chu.md`, PR CD-2. Danh sách phí ship cần đủ các ô đó.

## Chỗ dễ sai, người soát xem kỹ

1. Phí ship gợi ý đè lên số nhân viên đã gõ tay. Có test (việc 3).
2. Khóa kết nối SPX hiện lại trên màn, nằm trong bộ nhớ trình duyệt hoặc log. Kiểm tay (việc 3).
3. Mẫu in sửa xong làm hỏng phần lặp danh sách sản phẩm. Có test (việc 5).
4. Bản xem trước chạy được mã trong mẫu. Có test (việc 5).
5. Thêm nguồn giữa lúc lên đơn làm mất đơn đang gõ. Kiểm tay (việc 6).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `shell/settingsGroups.ts`: `SETTINGS_GROUPS`, `groupSettings`, `SETTINGS_DESC` | Trang Cài đặt. Sửa bảng này, không tạo mục lục thứ hai |
| `shared/khung`: `Section`, `LockedItem`, `Popup`, `MoneyInput`, `PickField`, `useColumns`, `ColumnMenu`, `StatusBadge`, các khối đang tải, lỗi, rỗng | Mọi màn |
| `screens/don/printTemplates.ts`: `fill`, `PrintKind`; `printData.ts` | Mẫu gốc, bản xem trước. Chuyển sang `shared/in/` ở việc 5 vì hai màn cùng dùng |
| Ô chọn tỉnh, xã của form đơn | Địa chỉ lấy hàng, điều kiện phí ship. Còn nằm trong `screens/don/` thì chuyển sang `shared/` |

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
export interface ShopProfile { name: string; phone: string; address: string; version: number }
export interface FeeRule { id: string; name: string; priority: number; active: boolean; startsOn: string; endsOn: string | null;
  valueFrom: number | null; valueTo: number | null; qtyFrom: number | null; qtyTo: number | null; weightFrom: number | null; weightTo: number | null;
  provinceCodes: string[]; wardCodes: string[]; fee: number; version: number }
export interface FeePick { ruleId: string | null; ruleName: string; fee: number; hasRules: boolean }
export type PrintKey = "a4" | "a5" | "a4x4" | "k80" | "nhan" | "tra";
export interface Keyword { key: string; label: string; group: string; type: "text" | "image" | "list" }
export interface PrintTemplate { kind: PrintKey; body: string | null; copies: number; version: number; keywords: Keyword[] }
export interface PrintVersion { id: string; kind: PrintKey; version: number; createdBy: string; createdAt: string }
export function getShopProfile(): Promise<ShopProfile>;
export function putShopProfile(b: ShopProfile): Promise<ShopProfile>;
export function listFeeRules(): Promise<FeeRule[]>;
export function saveFeeRule(b: Omit<FeeRule, "id" | "version"> & { id?: string; version?: number }): Promise<FeeRule>;
export function deleteFeeRule(id: string, version: number): Promise<void>;
export function pickShippingFee(b: { lines: { variantId: string; qty: number }[]; subtotal: number; provinceCode: string; wardCode: string }): Promise<FeePick>;
export function getPrintTemplates(): Promise<PrintTemplate[]>;
export function savePrintTemplate(kind: PrintKey, b: { body: string | null; copies: number; version: number }): Promise<PrintTemplate>;
export function listPrintHistory(q: { kind?: PrintKey; createdBy?: string; from?: string; to?: string }): Promise<PrintVersion[]>;
export function getPrintVersion(id: string): Promise<{ body: string | null; previous: string | null }>;
```

## Các việc

### Việc 1. Trang Cài đặt và menu

**Tệp:** sửa `shell/settingsGroups.ts`, trang Tất cả cài đặt trong `shell/`, `app/menu.ts`.

- [ ] Nhóm: Nhân viên; Bán hàng; Mẫu in; Hộp chat (Hộp chat, Kênh kết nối); Kết nối; Hệ thống. Mục làm được đứng trước. Mục khóa lấy đủ từ bảng "Từng mục của Nhanh" của plan module, là một mảng dữ liệu.
- [ ] Sửa mô tả cũ không còn đúng ("mức giảm cần duyệt", tên các hãng ngoài SPX). Màn cũ của CRM không có trên Nhanh (Tự gửi hãng, Khóa dịch vụ, Việc nền…) giữ đường dẫn, theo quyền đang có, xếp nhóm Hệ thống hoặc để khóa đúng plan module.
- [ ] Thiếu quyền → ẩn mục; nhóm không còn mục nào → ẩn cả tiêu đề. Xem bằng tài khoản giả Giám đốc, bán hàng, Thủ kho. Kiểm, commit, báo điều phối đánh ✅.

### Việc 3. Đơn hàng và vận chuyển

**Tệp:** tạo trong `screens/cai-dat-don/`: `ShippingSettings.tsx`, `CarrierAccounts.tsx`, `FeeRules.tsx`, `FeeRuleForm.tsx`, `feeRules.ts` và test, `pendingApi.ts`; tạo `console/qa/fakeCaiDat.ts`; sửa `route.tsx`, `screens/carriers/route.tsx`, `console/qa/devGia.ts`, `screens/don/OrderForm.tsx`.

- [ ] **Bước 1: test đỏ trước** `feeRules.ts`:
  - `validateFeeRule`: thiếu tên; ưu tiên 0, 31; Từ lớn hơn Đến; ngày kết thúc trước ngày bắt đầu; phí trống → lỗi đúng ô. Miễn phí → gửi `fee: 0`.
  - `describeRule(rule)`: "Đơn từ 500.000đ, 2 tỉnh" ; không điều kiện → "Mọi đơn".
  - `nextFee({ touched, current, pick })`: nhân viên đã gõ tay → giữ số đang có; chưa gõ → lấy `pick.fee`; `hasRules = false` → 30.000đ như đang chạy; có dòng nhưng không dòng nào thỏa → 0đ kèm "Chưa có mức phí nào khớp đơn này".
- [ ] **Bước 2:** ba khối làm; hai khối Cài đặt đơn hàng (14 mục), Cài đặt vận chuyển (12 mục) hiện đủ tên, khóa hết; các hãng khác khóa. Ô khóa trong form phí ship vẫn hiện đúng chỗ. Ghi "1 là ưu tiên cao nhất".
- [ ] **Bước 3:** tài khoản SPX: thêm, kiểm tra kết nối, đặt mặc định, tạm dừng. Ô khóa kết nối là kiểu mật khẩu, gửi xong xóa khỏi bộ nhớ màn, sau đó chỉ ghi "Đã có khóa".
- [ ] **Bước 4:** form đơn gọi `pickShippingFee` khi đổi món, số lượng, tỉnh, xã (chờ 400 ms); lỗi thì giữ số đang có và nói rõ. Sửa đơn cũ: không tự đổi phí. Kiểm, commit, báo điều phối đánh ✅.

### Việc 4. Cài đặt chung

**Tệp:** tạo `screens/cai-dat-chung/{GeneralSettings.tsx,route.tsx}`.

- [ ] Thông tin shop, Địa chỉ lấy hàng của kho; Thông tin hộ kinh doanh và bảy nhóm của Nhanh khóa. Thiếu tên shop, thiếu xã phường → đỏ dưới ô. 409 → tải lại, giữ chữ đang gõ để chép sang.
- [ ] Phiếu in lấy tên, SĐT, địa chỉ shop từ đây; chưa nhập tên → hộp In nhắc "Chưa có tên shop", kèm link. Kiểm, commit, báo điều phối đánh ✅.

### Việc 5. Mẫu in

**Tệp:** chuyển `printTemplates.ts`, `printData.ts` sang `shared/in/`; tạo `screens/mau-in/{TemplateEditor,KeywordList,TemplateHistory}.tsx`, `templateRules.ts` và test, `route.tsx`; sửa `screens/don/PrintDialog.tsx`.

- [ ] **Bước 1: test đỏ trước** `templateRules.ts`:
  - `toEditable(body)` và `fromEditable(html)`: chạy đi rồi về với cả 6 mẫu gốc ra đúng chuỗi ban đầu. Phần lặp `{{#sanPham}}…{{/sanPham}}` lúc soạn là thuộc tính của phần tử, vì trình duyệt đẩy chữ nằm thẳng trong bảng ra ngoài.
  - `unknownKeywords(body, keywords)`: `{{tenn}}` → `["tenn"]`; thiếu thẻ đóng → báo tên phần lặp.
  - Bản xem trước: `<img onerror>` trong mẫu không chạy, vì khung là `iframe` có `sandbox` không cho script.
- [ ] **Bước 2:** trái là ô soạn, phải là bản xem trước. Ô soạn: `contenteditable` trong khung riêng, thanh công cụ Đậm, Nghiêng, Gạch chân, Cỡ chữ, Canh lề, Hoàn tác, Mã nguồn. Không thêm thư viện soạn thảo: các thư viện đó tự sửa lại khung phiếu. Nút khác trên thanh của Nhanh khóa.
- [ ] **Bước 3:** Từ khóa: danh sách theo nhóm, tìm, bấm Chọn thì chèn vào chỗ con trỏ. Cửa hàng hiện sẵn kho duy nhất. Hãng vận chuyển: SPX làm, hãng khác khóa. "Hiển thị thêm thông tin" khóa. Ô loại phiếu hiện đủ loại của Nhanh, 5 loại làm.
- [ ] **Bước 4:** tràn khổ giấy → cảnh báo vàng, vẫn lưu được; từ khóa sai → tô đỏ, khóa nút Lưu. Quay về mẫu gốc → hỏi lại.
- [ ] **Bước 5:** tab Lịch sử: loại, người tạo, ngày tạo, xem hai bản cạnh nhau. Hộp In dùng mẫu của shop; không tải được mẫu → báo lỗi, có nút "In bằng mẫu gốc", không tự lấy mẫu gốc. Kiểm, commit, báo điều phối đánh ✅.

### Việc 6. Nguồn đơn hàng

**Tệp:** tạo `screens/nguon-don/{SourceList.tsx,SourceForm.tsx,route.tsx}`; sửa `screens/don/OrderForm.tsx`.

- [ ] Bảng, lọc, popup một ô Tên*, Ẩn, Hiện lại; Xóa, Nhập excel, Xuất dữ liệu, cột ID, Người tạo, Ngày tạo khóa. API đã đủ nên gọi thẳng client sinh.
- [ ] Mở nút Thêm nguồn ở form đơn: popup đè lên form, thêm xong tự chọn nguồn mới, các ô khác giữ nguyên. Người thiếu quyền: không thấy nút. Kiểm, commit, báo điều phối đánh ✅.

### Việc 7. Tự kiểm trọn luồng (Opus)

- [ ] Ở 1512, 768, 375: nối SPX giả → sai khóa, đúng khóa → sửa địa chỉ lấy hàng → thêm phí ship miễn phí từ 500.000đ → thêm nguồn → sửa mẫu A5 → lên một đơn dùng đủ các thứ đó → in ra đúng mẫu mới.
- [ ] In thử cả 6 khổ ra PDF, so với mẫu gốc. Đơn 1 món, 20 món, tên dài.
- [ ] Gói ảnh ở `docs/plan/bang-chung/cai-dat/`, có mục "Chưa kiểm gì". Gửi chủ shop chốt.

### Việc 8. Nối API thật (Sonnet; nhánh và pull request riêng)

- [ ] Chờ CD-1, CD-2, CD-3 đã gộp. Thay `pendingApi.ts` bằng client sinh, lặp luồng của việc 7 trên bản dev.
- [ ] Nối SPX thật: cần OK riêng của chủ shop, chủ shop tự dán khóa. Không có OK thì ghi "chưa kiểm" và vẫn xong phần còn lại. Kiểm, commit, báo điều phối đánh ✅.
