# Khách hàng, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/khach-hang.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-3-module.md` ngay việc đó.

**Mục tiêu:** màn Khách hàng chạy bằng dữ liệu giả, khớp việc 1, 2, 3, 4, 5, 11 của plan module; chủ shop chốt rồi mới nối API.

**Cách làm:** viết màn mới ở `console/src/screens/khach/`, theo khuôn màn Đơn hàng, chỉ nhập từ `shared/khung`. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. **Spec:** `docs/plan/khach-hang.md`, `DESIGN.md`. **Làn:** A.

## Chỗ dễ sai, người soát xem kỹ

1. SĐT đang tìm lọt vào đường link hay lịch sử trình duyệt. Có test (việc 1).
2. Sửa ô số trong tab rồi đổi tab: số đã sửa không được dính sang tab khác. Có test (việc 1).
3. Thêm khách trùng SĐT, hoặc mất mạng rồi bấm Lưu lại: chỉ một khách. Kiểm tay (việc 3).
4. Lịch sử mua lỗi thì phần Thông tin vẫn xem được, có Thử lại riêng. Kiểm tay (việc 2).
5. Mở khách đã gộp: tự sang khách gốc, không trắng trang. Kiểm tay (việc 2).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `shared/khung` (bảng, phân trang, popup, cột, khóa) | Mọi việc |
| `screens/don/CustomerBar.tsx` | Chuyển sang `console/src/shared/CustomerBar.tsx` ở việc 1: tỷ lệ nhận, hoàn và nhãn vàng cùng cách tính |
| `screens/don/OrderForm.tsx` | Việc 4: không nhập chéo màn, mở bằng đường `/don/moi` kèm `state` của router (không để SĐT trên URL) |

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
export type CustomerStatsX = CustomerStats & { firstPurchaseAt?: string; lastPurchaseAt?: string; cycleDays?: number; idleDays?: number };
export type CustomerRow = Omit<CustomerListItem, "stats"> & { stats: CustomerStatsX; birthday?: string; defaultAddress?: CustomerAddress };
export interface CustomerQuery { q?: string; code?: string; purchasesFrom?: number; purchasesTo?: number; cycleFrom?: number; cycleTo?: number;
  idleFrom?: number; idleTo?: number; sort?: "created" | "last_purchase" | "total_spent"; cursor?: string; limit: number }
export const listCustomerRows: (q: CustomerQuery) => Promise<{ items: CustomerRow[]; total: number; nextCursor?: string }>;
export const countCustomerTabs: () => Promise<{ total: number; tabs: { buyMany: number; buyOften: number; buyLapsed: number } }>;
export interface PurchaseLine { type: "sale" | "return"; at: string; code: string; orderId: string; orderCode: string; variantId: string; sku: string;
  productName: string; color: string; size: string; quantity: number; unitPrice: number; discount: number; total: number }
export const listCustomerPurchases: (id: string, q: { from?: string; to?: string; type?: "sale" | "return"; cursor?: string; limit: number })
  => Promise<{ items: PurchaseLine[]; total: number; nextCursor?: string }>;
```

---

### Việc 1. Danh sách, tab, bộ lọc

**Tệp:** tạo `CustomerList.tsx`, `CustomerTable.tsx`, `customerColumns.ts`, `tabRules.ts`, `tabRules.test.ts`, `pendingApi.ts`, `console/qa/fakeKhach.ts`; chuyển `CustomerBar.tsx`; sửa `route.tsx`, `console/qa/devGia.ts`.

- [ ] **Bước 1: test đỏ trước.**

```ts
export type TabKey = "all" | "many" | "often" | "lapsed" | "deleted";
export interface Ranges { purchasesFrom?: number; purchasesTo?: number; cycleFrom?: number; cycleTo?: number; idleFrom?: number; idleTo?: number }
export const TAB_PRESET: Readonly<Record<TabKey, Ranges>>;          // many: 4; often: 4, đến 60; lapsed: 4, đến 60, từ 60
export function urlOf(s: { tab: TabKey; ranges: Ranges; page: number }): URLSearchParams;   // không nhận chữ tìm
```

  Ca: ba bộ số đúng plan; đổi tab trả về số dựng sẵn của tab mới; `urlOf` không bao giờ có chữ tìm.
- [ ] **Bước 2: dữ liệu giả** 120 khách: chưa mua, 200 đơn, 3 SĐT, tên và địa chỉ dài, hay hoàn, chưa có ngày sinh. Dựng màn; các ô số hiện theo tab, bấm Lọc mới chạy. Menu SĐT đủ ba mục như màn Đơn hàng. Kiểm, commit, báo điều phối đánh ✅.

### Việc 2. Xem một khách

**Tệp:** tạo `CustomerDetail.tsx`, `DetailInfo.tsx`, `DetailPurchases.tsx`, `CustomerNotes.tsx`.

- [ ] Dựng popup, hai tab chạy, ba tab khóa. Ghi chú thêm xong hiện ngay. Dòng trả có chữ "Trả hàng" và số âm. Kiểm khách 0 đơn, 200 đơn, 5 địa chỉ, khách đã gộp. Commit, báo điều phối đánh ✅.

### Việc 3. Thêm, sửa khách

**Tệp:** tạo `CustomerForm.tsx`, `AddressList.tsx`, `customerFormRules.ts`, `customerFormRules.test.ts`.

- [ ] **Bước 1: test đỏ trước.** `validateCustomer(d: CustomerDraft, today: Date): Partial<Record<"fullName" | "phone" | "birthday" | "address", string>>`: thiếu tên; SĐT `+84…`, `0…` hợp lệ, 9 số bị chặn; ngày sinh ngày mai bị chặn; có địa chỉ mà thiếu phường xã bị chặn.
- [ ] **Bước 2:** dựng form; ô khóa gom vào "Hiện thêm thông tin". Trùng SĐT: câu của plan và nút Mở khách đó. Xóa địa chỉ mặc định: hỏi lại, địa chỉ còn lại thêm gần nhất thành mặc định nếu máy chủ trả về như vậy; màn không tự đoán. Kiểm, commit, báo điều phối đánh ✅.

### Việc 4. Tạo đơn cho khách này

**Tệp:** `CustomerDetail.tsx`, `CustomerTable.tsx`; `console/src/screens/don/OrderForm.tsx` (nhận khách điền sẵn từ `state`).

- [ ] Nút Tạo đơn điền tên, SĐT, địa chỉ mặc định; đóng form về đúng khách đang xem. Kiểm khách chưa có địa chỉ, khách 3 địa chỉ; form Thêm đơn thường vẫn trống. `npx vitest run src/screens/don`. Commit, báo điều phối đánh ✅.

### Việc 11. Xóa khách, Đã xóa

**Tệp:** tạo `DeleteCustomer.tsx`, `DeletedCustomers.tsx`. API đã có đủ.

- [ ] Hộp hỏi lại nói rõ số đơn còn nguyên; tab Đã xóa; Khôi phục báo khi SĐT đã thuộc khách mới. Kiểm khách có đơn chưa giao. Commit, báo điều phối đánh ✅.

### Việc 5. Menu Khách hàng

**Tệp:** `console/src/app/menu.ts`, `menu.test.ts`, `route.tsx`, `screens/feedback/route.tsx`.

- [ ] `LOCKED.customers` đúng chữ và thứ tự ở plan việc 5; Góp ý từ website thành dòng khóa, đường cũ chuyển về `/khach`; `/khach/:id/gop` chuyển về `/khach`. Kiểm, commit, báo điều phối đánh ✅.

### Việc 6. Tự kiểm trọn luồng

- [ ] Đi đủ 3 luồng ở plan việc 6, tại 1512, 768, 375; chụp ảnh; gửi chủ shop chốt. Đánh ✅.

### Việc 7. Nối API thật (sau khi chủ shop chốt và KH-1 đến KH-3 đã gộp)

- [ ] **Bước 1:** thay `pendingApi.ts` bằng client sinh.
- [ ] **Bước 2:** so số trên từng tab với số dòng; mở một khách, đếm số đơn Thành công so với Lần mua.
- [ ] **Bước 3:** tsc, eslint, `npx vitest run src/screens/khach src/screens/don src/app qa`; chạy lại các luồng. Commit, pull request, CI xanh → báo điều phối đánh ✅.
