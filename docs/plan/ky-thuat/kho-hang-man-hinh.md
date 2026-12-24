# Kho hàng, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/kho-hang.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-3-module.md` ngay việc đó.

**Mục tiêu:** màn Kho hàng chạy bằng dữ liệu giả, khớp việc 1, 2, 3, 4, 4b, 5, 8, 9 của plan module; chủ shop chốt rồi mới nối API.

**Cách làm:** viết màn mới ở `console/src/screens/inventory/`, theo khuôn màn Đơn hàng, chỉ nhập từ `shared/khung`. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. **Spec:** `docs/plan/kho-hang.md`, `DESIGN.md`. **Làn:** A.

## Chỗ dễ sai, người soát xem kỹ

1. Mất mạng giữa ba bước lưu: bấm lại phải đi tiếp đúng phiếu dở, không sinh hai phiếu. Có test (việc 2).
2. Máy quét gõ rất nhanh, 20 lần liền: không mất lần nào, cùng mã thì cộng 1. Có test (việc 2).
3. Xuất quá số có thể bán: chỉ đúng dòng, giữ nguyên mọi ô đã gõ. Có test (việc 3).
4. Phiếu do đơn sinh ra và phiếu Bù trừ không được có Sửa, Xóa. Có test (việc 4b).
5. Người thiếu quyền giá sửa phiếu nhập: không được gửi giá rỗng làm mất giá cũ. Có test (việc 4b).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `documentRules.ts`: `addScanned`, `stepQty`, `checkLines`, `toApiLines`, `fromApiLines`, `sameLines`, `totals`, `MAX_LINES` | Form nhập, xuất, sửa |
| `stockRules.ts`: `groupByProduct`, `inShelf` | Số tồn cạnh dòng |
| `screens/products/saveSteps.ts` | Chuyển `nextStep` sang `console/src/shared/stockDocSteps.ts` ở việc 2, hai màn cùng dùng |
| `console/src/shared/moveLine.ts` | Việc 9 |

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
export type Party = "supplier" | "other";
export type MoveSource = "delivery" | "supplier" | "stocktake" | "other"; // Giao hàng, Nhà cung cấp, Bù trừ kiểm kho, Khác
export interface MoveRow { key: string; code: string; at: string; warehouseId: string; warehouseName: string; direction: "in" | "out";
  source: MoveSource; skus: number; units: number; total?: number; note: string; createdByName?: string; customerName?: string;
  orderCode?: string; documentId?: string; stocktakeId?: string; editable: boolean }   // units luôn dương, dấu lấy từ direction
export interface MoveItem { variantId: string; productId: string; sku: string; productName: string; color: string; size: string;
  quantity: number; unitPrice?: number; total?: number; image?: string }
export interface MoveQuery { warehouseId?: string; code?: string; direction?: "in" | "out"; source?: MoveSource; from?: string; to?: string; cursor?: string; limit: number }
export const listStockMoves: (q: MoveQuery) => Promise<{ items: MoveRow[]; total: number; nextCursor?: string }>;
export const getStockMove: (key: string) => Promise<MoveRow & { lines: MoveItem[]; version?: number }>;
export const listStockMoveLines: (q: MoveQuery & { variantId?: string; productId?: string }) => Promise<{ items: MoveLine[]; total: number; nextCursor?: string }>;
export interface EditLineBody { variantId: string; quantity: number; unitCost?: number | null }   // không gửi: giữ giá cũ; null: bỏ giá
export const editPostedStockDocument: (key: string, b: { id: string; version: number; party: Party; note: string; lines: EditLineBody[] }) => Promise<StockDocument>;
export const deletePostedStockDocument: (key: string, b: { id: string; version: number }) => Promise<void>;
export type NewDocument = CreateStockDocumentRequest & { party: Party };
export type PostDocument = StockDocumentVersion & { updateImportPrice?: boolean };
```

## Phần chọn thay cho plan module, đã ghi để người soát biết

- **Khoảng ngày mặc định 30 ngày,** ô Ngày hiện rõ chữ "30 ngày". Gõ ID thì tìm mọi ngày.
- **Kiểu Giao hàng** xuất hiện khi đơn sang **Thành công**, không phải lúc gửi hãng, đúng như Nhanh đang chạy (`docs/luong-nhanh/kho-hang.md`). Plan module ghi gọn là "đơn gửi đi".
- **Sửa phiếu** không đổi được kho và chiều nhập, xuất; muốn đổi thì xóa phiếu rồi lập phiếu khác.

---

### Việc 1. Danh sách phiếu

**Tệp:** tạo `MoveList.tsx`, `MoveTable.tsx`, `moveColumns.ts`, `pendingApi.ts`, `console/qa/fakeKho.ts`; sửa `route.tsx` (`/kho/phieu`), `console/qa/devGia.ts`.

- [ ] **Bước 1: dữ liệu giả** 120 phiếu: đủ bốn kiểu; phiếu 1 món, 60 món; ghi chú 500 ký tự; phiếu không giá; hai kho. `fakeKho.ts` giữ tồn trong bộ nhớ và cộng trừ theo phiếu, để luồng việc 6 chạy được. Có biến thiếu quyền giá, thiếu quyền ghi sổ.
- [ ] **Bước 2:** dựng bảng, bộ lọc, hai tab, nút Thêm mới. Kiểm, commit, báo điều phối đánh ✅.

### Việc 2. Nhập kho

**Tệp:** tạo `DocForm.tsx`, `DocLines.tsx`, `VariantFinder.tsx`, `SizeGrid.tsx`, `useSaveDoc.ts`; tạo `console/src/shared/stockDocSteps.ts` và test; sửa `documentRules.ts` và test.

- [ ] **Bước 1: test đỏ trước.** `nextStep` cho phiếu kho: lỗi ở từng bước thì đi tiếp đúng bước đó, dùng lại `documentId`; sửa dòng sau khi đã ghi dòng thì quay lại bước ghi dòng. `addScanned` 20 lần liền cùng mã → SL 20; hai mã xen kẽ → 10 và 10.
- [ ] **Bước 2: dựng form.** Loại: "Khác" chọn sẵn. Giá điền sẵn bằng Giá nhập của sản phẩm. Quét mã không có: tiếng báo và một câu; mã Ngừng bán, Hết hàng: câu của plan, đúng tên trạng thái. Công tắc cập nhật giá nhập: khóa cho tới việc 7. Thiếu `inventory.documents.create` hoặc `inventory.documents.post`: không hiện nút Nhập kho, Xuất kho.
- [ ] **Bước 3:** kiểm 1 món, 60 món, dừng ở từng bước. Commit, báo điều phối đánh ✅.

### Việc 3. Xuất kho

**Tệp:** `DocForm.tsx`, `DocLines.tsx`, `documentRules.ts` và test.

- [ ] **Bước 1: test đỏ trước.** `insufficientLine(err: unknown, lines: readonly EditLine[]): { variantId: string; available: number } | null` chỉ đúng dòng thiếu; lỗi khác ra `null`.
- [ ] **Bước 2:** cột Có thể bán; ba nút Hỏng, Mất, Dùng nội bộ điền vào Ghi chú, không xóa chữ đã gõ. Kiểm, commit, báo điều phối đánh ✅.

### Việc 4. Xem một phiếu

**Tệp:** tạo `MoveDetail.tsx`.

- [ ] Dựng popup cho mọi kiểu phiếu; phiếu Giao hàng có link mở đơn; phiếu Bù trừ có link mở phiếu kiểm. Thiếu giá: "—". Kiểm 60 dòng, 375. Commit, báo điều phối đánh ✅.

### Việc 4b. Sửa phiếu, Xóa phiếu

**Tệp:** tạo `DeleteMove.tsx`, `moveActions.ts`, `moveActions.test.ts`; sửa `DocForm.tsx`, `documentRules.ts`.

- [ ] **Bước 1: test đỏ trước.** `moveActions(m: MoveRow, can: { post: boolean }): ("view" | "edit" | "delete" | "openOrder")[]`: phiếu tay có đủ; phiếu Giao hàng, Bù trừ không có `edit`, `delete`; thiếu quyền thì không có. `toEditLines(lines, base, seeCost)`: thiếu quyền giá thì không dòng cũ nào có khóa `unitCost`.
- [ ] **Bước 2:** form mở lại điền sẵn, kho chỉ đọc; hộp Xóa có ID, loại, kho, tổng SL. Làm tồn âm: chỉ đúng dòng, thiếu bao nhiêu. Người khác vừa sửa: tải lại, không đè. Kiểm, commit, báo điều phối đánh ✅.

### Việc 8. Kiểm kho

**Tệp:** tạo `StocktakeList.tsx`, `StocktakeCount.tsx`, `stocktakeRules.ts` và test, `console/qa/fakeKiemKho.ts`; sửa `route.tsx` (`/kho/kiem-kho`).

- [ ] **Bước 1: test đỏ trước.** `diffTabs(lines)`: Khớp, Thừa, Thiếu, Thừa thiếu và ba số tổng.
- [ ] **Bước 2:** dựng danh sách, màn đếm, hộp Bù trừ ghi rõ thừa bao nhiêu, thiếu bao nhiêu. Dữ liệu giả cho nhiều phiếu mở cùng kho. Quét liên tục, mất mạng giữa chừng: số nào chưa lưu thì báo ở dòng đó. Kiểm, commit, báo điều phối đánh ✅.

### Việc 9. Tab Sản phẩm xuất nhập kho

**Tệp:** tạo `MoveLines.tsx`, `moveLineColumns.ts`.

- [ ] Dựng bảng; ba đường vào, đường từ Sản phẩm mở `/kho/phieu?tab=san-pham&variant=<id>`. Kiểm một mã 200 lần nhập xuất. Commit, báo điều phối đánh ✅.

### Việc 5. Menu Kho hàng

**Tệp:** `console/src/app/menu.ts`, `menu.test.ts`, `route.tsx`, `screens/warehouse/route.tsx`.

- [ ] `LOCKED.stock` đúng chữ và thứ tự ở plan việc 5. Các đường cũ `/kho/ton`, `/kho/nha-cung-cap`, `/kho/mo-so`, `/kho/hang-hoan-cu` ẩn khỏi menu và chuyển về `/kho/phieu`. Không đụng `/warehouse/returns/receive` (màn Đơn hàng đang dùng). Kiểm, commit, báo điều phối đánh ✅.

### Việc 6. Tự kiểm trọn luồng

- [ ] Đi đủ 3 luồng ở plan việc 6, thêm: sửa phiếu nhập, xóa phiếu nhập đã bán một phần (bị chặn), hai phiếu kiểm cùng mở. Ở 1512, 768, 375; chụp ảnh; gửi chủ shop chốt. Đánh ✅.

### Việc 7. Nối API thật (sau khi chủ shop chốt và KHO-1 đến KHO-6 đã gộp)

- [ ] **Bước 1:** thay `pendingApi.ts` bằng client sinh; mở công tắc cập nhật giá nhập; nối tab XNK của Sản phẩm.
- [ ] **Bước 2:** kiểm bằng tài khoản Kho (lưu phiếu được, thấy giá) và Bán hàng (chỉ xem, không thấy giá nhập). Đi lại bảng số Giá vốn ở KHO-2 bằng tay trên màn: phải ra 150.000, 240.000, 292.000.
- [ ] **Bước 3:** tsc, eslint, `npx vitest run src/screens/inventory src/screens/products src/shared src/app qa`; chạy lại các luồng. Commit, pull request, CI xanh → báo điều phối đánh ✅.
