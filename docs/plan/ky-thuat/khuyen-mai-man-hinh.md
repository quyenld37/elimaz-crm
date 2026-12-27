# Khuyến mãi, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/khuyen-mai.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-cac-module-con-lai.md` ngay việc đó.

**Mục tiêu:** danh sách, thêm, sửa, xem coupon chạy bằng dữ liệu giả, giống Nhanh; chủ shop chốt rồi mới nối API.

**Cách làm:** thay `DangLamLai` ở `/ma-giam-gia`. Mã lẻ và đợt mã là cùng một kiểu dòng trên màn. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. **Spec:** `docs/plan/khuyen-mai.md`, `docs/luong-nhanh/khuyen-mai.md`, `DESIGN.md`. **Làn:** A.

**Đổi so với plan module (xem lại Nhanh 25/12):**
- Tab "Tự nhập mã" của Nhanh cho nhập **nhiều mã, mỗi dòng một mã**, tối đa 10.000. Plan cũ ghi một mã. Làm theo Nhanh: một dòng thì tạo mã lẻ, từ hai dòng thì tạo một đợt.
- "Giá trị tối đa" chỉ hiện khi chọn Chiết khấu %.
- Chưa kích hoạt là chương trình đang tắt; Ngừng khuyến mại là hết hạn hoặc hết lượt. Tắt một chương trình thì nó sang tab Chưa kích hoạt, nên mục menu dòng ghi **"Tắt chương trình"**, không ghi "Ngừng khuyến mại".

## Chỗ dễ sai, người soát xem kỹ

1. Câu tóm tắt nói khác số máy chủ thật sự giảm. Có test (việc 2).
2. Ngày kết thúc: mã phải dùng được hết ngày đó. Có test (việc 2).
3. Bấm Lưu hai lần tạo hai đợt 20.000 mã. Kiểm tay (việc 2).
4. Mã đã có người dùng vẫn cho sửa mức giảm. Có test (việc 2).
5. Đợt do website tạo có nút Sửa, Xóa. Kiểm tay (việc 1).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `shared/khung`: `Section`, `Popup`, `Pager`, `MoneyInput`, `LockedItem`, `StatusBadge`, `useColumns`, `ColumnMenu`, các khối đang tải, lỗi, rỗng | Danh sách, form, chi tiết |
| `useWriteAction` | Lưu, Tắt, Xóa |
| Hàm tính tiền của form đơn (`screens/don/`, cùng bộ `vectors.json` với máy chủ) | Câu tóm tắt. Còn trong `screens/don/` thì chuyển sang `shared/` |
| Chi tiết đơn của `screens/don/` | Mở đơn đã dùng mã, qua đường dẫn |

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
export type ProgramTab = "all" | "running" | "upcoming" | "disabled" | "ended";
export type CodeState = "new" | "used" | "cancelled" | "given";
export interface Program { kind: "coupon" | "batch"; id: string; name: string; code: string | null; prefix: string; codeLength: number;
  purpose: "manual" | "birthday" | "imported"; quantity: number; usedCount: number; givenCount: number;
  discountKind: "percent" | "amount"; value: number; maxDiscount: number | null; minSubtotal: number;
  validFrom: string; validTo: string; status: "active" | "disabled"; nearlyUsedUp: boolean; maxUses: number; version: number }
export interface ProgramDetail extends Program { remainingUses: number; revenue: number; lockedAfterUse: boolean }
export function listPrograms(q: { tab: ProgramTab; q?: string; code?: string; day?: string; cursor?: string }): Promise<{ items: Program[]; nextCursor: string | null }>;
export function countPrograms(): Promise<Record<ProgramTab, number>>;
export function createBatch(b: BatchBody): Promise<ProgramDetail>;
export function updateBatch(id: string, version: number, b: Partial<BatchBody> & { status?: Program["status"] }): Promise<ProgramDetail>;
export function deleteBatch(id: string, version: number): Promise<void>;
export interface BatchBody { name: string; prefix?: string; quantity?: number; codes?: string[]; discountKind: Program["discountKind"]; value: number;
  maxDiscount: number | null; minSubtotal: number; validFrom: string; validTo: string; maxUses: number }
```

`percent`, `amount` ở trên là tên tạm; dùng đúng giá trị `discountKind` của client sinh. Mã lẻ dùng API có sẵn: `createCoupon`, `updateCoupon`, `deleteCoupon`, `getCoupon`, `listCouponRedemptions`.

## Các việc

### Việc 1. Danh sách coupon

**Tệp:** tạo trong `screens/ma-giam-gia/`: `ProgramList.tsx`, `programRules.ts` và test, `pendingApi.ts`; tạo `console/qa/fakeKhuyenMai.ts`; sửa `route.tsx`, `console/qa/devGia.ts`.

- [ ] **Bước 1: test đỏ trước** `programRules.ts`: `describe(p)` → "Giảm 10%, tối đa 50.000đ, đơn từ 300.000đ"; "Giảm 50.000đ, mọi đơn". `rowActions(p)`: đợt website → `[]`; đã dùng hoặc đã tặng → không có Xóa; đang tắt → "Bật lại" thay "Tắt chương trình".
- [ ] **Bước 2:** dữ liệu giả: đủ bốn tab; mã hết hạn hôm nay; sắp hết lượt; đợt 1.000 mã; đợt website; 45 chương trình để sang trang.
- [ ] **Bước 3:** tab, bộ lọc, bảng, nút Cột (Ảnh, Hậu tố, Người tạo khóa); khối Cài đặt coupon hiện đủ ô, khóa, thu gọn sẵn; Thêm Voucher, Xuất dữ liệu, Thêm SP khóa. Tắt, Xóa hỏi lại. 375: mỗi chương trình một thẻ. Kiểm, commit, báo điều phối đánh ✅.

### Việc 2. Thêm, sửa coupon

**Tệp:** tạo `ProgramForm.tsx`, `programForm.ts` và test.

- [ ] **Bước 1: test đỏ trước** `programForm.ts`:
  - `parseCodes(text)`: bỏ dòng trống, khoảng trắng hai đầu; mã trùng không phân biệt hoa thường → nêu mã trùng; mã sai dạng → nêu số dòng; 10.001 dòng → lỗi.
  - `toRequest(form)`: một mã → `createCoupon`; từ hai mã → `createBatch` có `codes`; ngẫu nhiên → `createBatch` có `quantity`. Không bao giờ gửi `perCustomerLimit`.
  - `endOfDayVN("2026-12-31")` → mã còn dùng được lúc 23:59:59 giờ Việt Nam ngày 31/12.
  - `preview(form)`: 10% tối đa 50.000đ → "Đơn 500.000đ được giảm 50.000đ"; đơn 1.000.000đ vẫn 50.000đ; giảm 100.000đ cho đơn 80.000đ → giảm 80.000đ.
  - `editableFields(detail)`: đã dùng → đúng bốn ô: tên, hạn cuối, số lần, trạng thái.
  - Lỗi ô: % ngoài 1 đến 100, ngày cuối trước ngày đầu, số lượng 0 và 20.001, số lần 0.
- [ ] **Bước 2:** ba tab tạo mã, Nhập từ excel khóa. Ô khóa hiện đúng chỗ: Cửa hàng, Giá trị đơn đến, Không áp cùng chương trình chiết khấu, Áp cho danh mục, Độ dài, Hậu tố, Mô tả. Số lần sử dụng mặc định 1, có câu giải thích của Nhanh.
- [ ] **Bước 3:** lưu xong theo lựa chọn: Tiếp tục thêm, Hiện danh sách chương trình, Hiện danh sách coupon. Đang lưu thì khóa cả form. Rời form chưa lưu → hỏi lại. Kiểm, commit, báo điều phối đánh ✅.

### Việc 3. Xem một coupon

**Tệp:** tạo `ProgramDetail.tsx`, `CodeTable.tsx`, `RedemptionTable.tsx`.

- [ ] Điều kiện, đã dùng, còn lại, doanh số; bảng mã với bốn trạng thái và bộ lọc như Nhanh; bảng đơn đã dùng, đơn hủy ghi "đã trả lại lượt". Sao chép một mã. "Đổi sang trạng thái đã tặng", hủy từng mã, Xuất dữ liệu khóa. Người thiếu `order.read`: thấy số lượt, không thấy mã đơn.
- [ ] Đợt 1.000 mã: sang trang, không tải hết. Kiểm, commit, báo điều phối đánh ✅.

### Việc 4. Menu, tự kiểm trọn luồng (menu: Sonnet; tự kiểm: Opus)

**Tệp:** sửa `app/menu.ts`, `screens/{web-campaigns,flash-sales,birthday-gifts}/route.tsx`.

- [ ] Menu đúng thứ tự của plan module; chín mục còn lại khóa. Gõ thẳng đường dẫn màn khóa → trang nói chưa làm, không phải lỗi.
- [ ] Ở 1512, 768, 375: tạo mã → lên đơn có mã → số lượt tăng → hủy đơn → lượt trả lại; tự nhập 3 mã; sửa mã đã dùng; tắt rồi bật; mã trùng; mất mạng lúc lưu.
- [x] Gói ảnh ở `docs/plan/bang-chung/khuyen-mai/`, có mục "Chưa kiểm gì". Gửi chủ shop chốt (chốt 27/12).

### Việc 5. Nối API thật (Sonnet; nhánh và pull request riêng)

- [x] Chờ KM-1, KM-2, KM-3 đã gộp. Thay `pendingApi.ts` bằng client sinh (`programApi.ts`).
- [ ] Lặp luồng của việc 4 trên bản dev (chưa có bản dev; đã đi trọn luồng qua HTTP với máy chủ và PostgreSQL thật ở `TestCouponFlow_ScreenToOrder`); đối ba số đã dùng, còn lại, doanh số với danh sách đơn. Kiểm, commit, báo điều phối đánh ✅.
