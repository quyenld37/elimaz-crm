# Sản phẩm, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn (cột, ô, chữ, chỗ khóa) nằm ở `docs/plan/san-pham.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-3-module.md` ngay việc đó.

**Mục tiêu:** màn Sản phẩm chạy bằng dữ liệu giả, khớp việc 1, 2, 3, 4, 7, 8, 9 của plan module; chủ shop chốt rồi mới nối API.

**Cách làm:** viết màn mới ở `console/src/screens/products/`, theo khuôn màn Đơn hàng (`screens/don/OrderList.tsx`, `OrderTable.tsx`, `orderColumns.ts`), chỉ nhập từ `shared/khung`. Dùng lại luật đã có, không viết lại.

**Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. **Spec:** `docs/plan/san-pham.md`, `DESIGN.md`. **Làn:** A.

## Chỗ dễ sai, người soát xem kỹ

1. Người không có quyền xem giá mở form Sửa rồi Lưu: không được gửi `costPrice`. Có test (việc 2).
2. Tạo sản phẩm xong mà phiếu tồn đầu lỗi: bấm lại chỉ làm tiếp phần tồn, không tạo sản phẩm lần hai. Có test (việc 2).
3. Đang tải hoặc lỗi API mà vẽ thành "0 sản phẩm" hay "Hết hàng". Kiểm tay (việc 1).
4. Danh sách đang lọc Trạng thái bán mà không báo, người dùng tưởng mất hàng. Kiểm tay (việc 1).
5. Gõ "den" khi đã có "Đen": phải chọn cái đã có, không tạo trùng. Có test (việc 2).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `editRules.ts`: `suggestSku`, `addOption`, `removeOption`, `validate`, `savePlan`, `apply*`, `bulkSet` | Form thêm, sửa |
| `productRules.ts`: `categoryOptions`, `coverPicture`, `turnPage` | Danh sách. `STATUS_CHIP`, `STATUSES` sửa theo bốn tên của Nhanh; `QUICK_*`, `sizeChips` không còn dùng thì xóa cùng test, ghi `Bỏ test:` |
| `imageRules.ts`, `useUpload.ts` | Khối Ảnh |
| `shared/khung`: `Pager`, `useColumns`, `ColumnMenu`, `Popup`, `FullDialog`, `useLeaveGuard`, `MoneyInput`, `PickField`, `Suggest`, `LockedItem`, `LoadingLines`, `EmptyBlock`, `ErrorBlock` | Mọi việc |

## Kiểu và hàm thêm vào `pendingApi.ts`

Làn B dùng đúng các tên này (`san-pham-may-chu.md`, `kho-hang-may-chu.md`).

```ts
export type SaleStatus = "draft" | "active" | "discontinued" | "out_of_stock"; // Mới, Đang bán, Ngừng bán, Hết hàng
export interface VariantStock { onHand: number; inTransit: number; onShelf: number; held: number; damaged: number; available: number }
export interface VariantRowApi { id: string; sku: string; barcode: string; color: string; size: string; price: number;
  costPrice?: number; avgCost?: number; status: VariantStatus; stock?: VariantStock }          // thiếu quyền: không có trường
export type ProductRowApi = Omit<ProductListItem, "status"> & { status: SaleStatus; variants: VariantRowApi[] };
export type ProductSort = "updated" | "code" | "name" | "cost" | "price" | "onHand";
export interface ProductQuery { q?: string; code?: string; status?: SaleStatus[]; categoryId?: string; warehouseId?: string;
  stock?: "in_stock" | "available"; sort?: ProductSort; dir?: "asc" | "desc"; cursor?: string; limit: number }
export const listProductRows: (q: ProductQuery) => Promise<{ items: ProductRowApi[]; total: number; nextCursor?: string }>;
export type CategoryRow = Category & { productCount: number };
export type AttributeValueRow = AttributeValue & { version: number; productCount: number };
export type AttributeRow = Omit<Attribute, "values"> & { version: number; productCount: number; values: AttributeValueRow[] };
export const updateAttribute: (key: string, b: { id: string; version: number; name?: string; position?: number }) => Promise<AttributeRow>;
export const deleteAttribute: (key: string, b: { id: string; version: number }) => Promise<void>;
export const updateAttributeValue: (key: string, b: { id: string; version: number; value?: string; position?: number }) => Promise<AttributeValueRow>;
export const deleteAttributeValue: (key: string, b: { id: string; version: number }) => Promise<void>;
```

Dòng của tab XNK dùng kiểu `MoveLine` khai ở `console/src/shared/moveLine.ts` (việc 3), để màn Kho dùng chung.

## Phần chọn thay cho plan module, đã ghi để người soát biết

- **Ô ID:** sản phẩm CRM không có số ID như Nhanh. Ô này khớp đúng mã cha, mã con hoặc mã vạch (`code`); cột ID hiện mã sản phẩm.
- **"Chưa có trạng thái"** trong ô Trạng thái bán: sản phẩm CRM luôn có trạng thái, nên dòng này hiện khóa.
- **Danh mục Ẩn** hiện khóa, Xóa là cất đi (đã chốt ở Rà 24/12).

---

### Việc 1. Danh sách, bộ lọc, phân trang

**Tệp:** tạo `ProductList.tsx`, `ProductTable.tsx`, `productColumns.ts`, `pendingApi.ts`, `console/qa/fakeSanPhamList.ts`; sửa `route.tsx`, `productRules.ts`, `productRules.test.ts`, `console/qa/devGia.ts`.

- [ ] **Bước 1: dữ liệu giả** 65 sản phẩm: 1 màu 1 size; 30 màu × 5 size; tên 120 ký tự; không ảnh; tồn 0; có thể bán −3; chưa có giá vốn; đủ bốn trạng thái. Có biến thiếu quyền kho và thiếu quyền giá.
- [ ] **Bước 2: dựng màn.** Bộ lọc nằm trên URL trừ ô tìm; đổi lọc thì về trang 1. Lọc khác mặc định thì ô Trạng thái bán hiện ngay trên hàng lọc. Nhóm cha con: mặc định mở, trạng thái thu gọn giữ khi sang trang rồi quay lại.
- [ ] **Bước 3: kiểm** theo luật chung; so từng cột với plan việc 1; ở 1512, 768, 375. Commit. Đánh ✅.

### Việc 2. Thêm, sửa sản phẩm

**Tệp:** tạo `ProductForm.tsx`, `FormInfo.tsx`, `FormPrice.tsx`, `FormImages.tsx`, `FormVariants.tsx`, `ValuePicker.tsx`, `OpeningStock.tsx`, `useSaveProduct.ts`, `saveSteps.ts`, `saveSteps.test.ts`; sửa `editRules.ts`, `editRules.test.ts`.

- [ ] **Bước 0:** mở Nhanh (chỉ xem), chọn một danh mục để hiện lưới Tồn đầu; chép cách bày vào `docs/luong-nhanh/san-pham.md`.
- [ ] **Bước 1: test đụng tiền và tồn** (đỏ trước):
  - `savePlan`: người thiếu quyền giá sửa giá bán → không bước nào có khóa `costPrice`.
  - `nextStep(progress)` ở `saveSteps.ts`: sau khi có `productId`, lỗi ở "tạo phiếu", "ghi dòng", "ghi sổ" → bước kế là đúng bước đang dở, không bao giờ là "tạo sản phẩm".
  - `findValue(values, text)`: "den", "ĐEN", " Đen " đều ra "Đen"; "Đen nhám" ra `null`.

```ts
export type SaveProgress = { productId?: string; documentId?: string; linesSaved?: boolean; posted?: boolean };
export type NextStep = "product" | "document" | "lines" | "post" | "done";
export function nextStep(p: SaveProgress, hasOpeningStock: boolean): NextStep;
export function findValue(values: readonly { id: string; value: string }[], text: string): { id: string; value: string } | null;
```

- [ ] **Bước 2: dựng form** theo thứ tự khối của plan việc 2. `ValuePicker`: gõ tên chưa có thì dòng đầu "Thêm màu '…'", Enter là thêm và chọn. Phiếu tồn đầu: loại Nhà cung cấp, ghi chú "Nhập tồn đầu khi thêm sản phẩm mới có thuộc tính", giá dòng lấy Giá nhập.
- [ ] **Bước 3: kiểm:** 10 màu × 5 size; trùng mã; mất mạng ở từng bước lưu; hai người cùng sửa. Commit. Đánh ✅.

### Việc 3. Chi tiết sản phẩm

**Tệp:** tạo `ProductDetail.tsx`, `DetailInfo.tsx`, `DetailStock.tsx`, `DetailImages.tsx`, `DetailMoves.tsx`, `console/src/shared/moveLine.ts`.

- [ ] **Bước 1:** khai kiểu dùng chung với Kho:

```ts
export interface MoveLine { id: string; at: string; warehouseId: string; warehouseName: string; direction: "in" | "out";
  source: "delivery" | "supplier" | "stocktake" | "other"; variantId: string; sku: string; productName: string; color: string; size: string;
  quantity: number; unitPrice?: number; total?: number; note: string; createdByName?: string; customerName?: string;
  moveKey: string; code: string; orderCode?: string }   // quantity luôn dương, dấu lấy từ direction
```

- [ ] **Bước 2:** dựng popup và bốn tab; các tab khóa hiện ổ khóa. Mỗi tab tự tải, tự có trạng thái lỗi.
- [ ] **Bước 3:** kiểm 1 kho, 2 kho, 50 dòng con, thiếu quyền kho, chưa có ảnh. Commit. Đánh ✅.

### Việc 8. Danh mục

**Tệp:** tạo `CategoryList.tsx`, `CategoryForm.tsx`, `categoryTree.ts`, `categoryTree.test.ts`, `console/qa/fakeDanhMuc.ts`; sửa `route.tsx` (`/san-pham/danh-muc`).

- [ ] **Bước 1:** `buildTree(rows: readonly CategoryRow[]): TreeRow[]` và `parentChoices(rows, id)` (bỏ chính nó và mọi con cháu). Test: ba cấp, xếp theo Thứ tự rồi tên, không chọn được con cháu làm cha.
- [ ] **Bước 2:** dựng bảng cây, form, nút thêm nhanh ở form sản phẩm. Lỗi `category_in_use` → câu có số sản phẩm, số danh mục con.
- [ ] **Bước 3:** kiểm, commit, báo điều phối đánh ✅.

### Việc 9. Thuộc tính

**Tệp:** tạo `AttributeList.tsx`, `AttributeForm.tsx`, `AttributeValues.tsx`, `console/qa/fakeThuocTinh.ts`; sửa `route.tsx` (`/san-pham/thuoc-tinh`).

- [ ] **Bước 1:** dựng danh sách, popup giá trị (88 màu: có ô lọc), sửa tên ngay tại dòng, xóa có hỏi lại. Sửa tên giá trị đang dùng → câu "Đổi tên ở N sản phẩm đang dùng". Đang dùng thì chặn xóa kèm số. Màu sắc, Size: không có mục Xóa.
- [ ] **Bước 2:** kiểm, commit, báo điều phối đánh ✅.

### Việc 7. Xóa sản phẩm, Đã xóa

**Tệp:** tạo `DeleteProduct.tsx`, `DeletedProducts.tsx`. API đã có đủ (`deleteProduct`, `restoreProduct`, `listDeletedProducts`).

- [ ] Dựng hộp hỏi lại (ảnh, tên, số còn tồn), tab Đã xóa, Khôi phục. Kiểm: còn tồn; vừa bị người khác sửa; quá 30 ngày. Commit, báo điều phối đánh ✅.

### Việc 4. Menu Sản phẩm

**Tệp:** `console/src/app/menu.ts`, `menu.test.ts`, `route.tsx`.

- [ ] `LOCKED.products`: Thương hiệu, Nhà cung cấp, Lô sản phẩm, Thời gian lưu kho, Tồn kho, In mã vạch. Màn con: Danh sách sản phẩm, Danh mục, Thuộc tính. `/san-pham/:id` mở danh sách kèm popup. Kiểm, commit, báo điều phối đánh ✅.

### Việc 5. Tự kiểm trọn luồng

- [ ] Đi đủ 3 luồng ở plan việc 5, tại 1512, 768, 375; chụp ảnh từng bước; gửi chủ shop chốt. Đánh ✅ khi luồng chạy đúng; cột "Chủ shop chốt" chỉ đổi khi chủ shop nói chốt.

### Việc 6. Nối API thật (sau khi chủ shop chốt và SP-1 đến SP-5 đã gộp)

- [ ] **Bước 1:** thay từng hàm của `pendingApi.ts` bằng client sinh; tệp trống thì xóa. Tab XNK giữ dữ liệu giả tới khi KHO-4 gộp.
- [ ] **Bước 2:** kiểm hai tài khoản: chủ shop, nhân viên bán hàng. Mở tab Network: nhân viên bán hàng không nhận được `costPrice`, `avgCost`.
- [ ] **Bước 3:** `npx tsc --noEmit -p .`, eslint, `npx vitest run src/screens/products src/app qa`; chạy lại 3 luồng. Commit, pull request, CI xanh → báo điều phối đánh ✅.

### Màn 13. Tab Website (mở khóa 28/12/2026)

**Tệp:** tạo `screens/products/WebsiteTab.tsx`, `ArticleEditor.tsx`; sửa `ProductForm.tsx`, `ProductDetail.tsx`, `editRules.ts`, `useSaveProduct.ts`. Nội dung: `san-pham.md` việc 13. Luật bài viết đã có ở `articleRules.ts`; bản soạn cũ xem ở `git log --diff-filter=D -- console/src/screens/products/ArticleEditor.tsx`.

- [x] **Bước 1:** mô tả ngắn, bốn loại khối, kéo đổi thứ tự, ảnh trong bài tải bằng đường tải ảnh đang dùng. Các ô khóa hiện đúng chỗ.
- [x] **Bước 2:** Hiện, Ẩn khỏi website; thiếu gì thì liệt kê bằng tiếng Việt, bấm vào nhảy tới đúng ô. Thêm mới mà chọn Đang bán: lưu ở Mới, tải ảnh, rồi mới đổi trạng thái; đổi không được thì nói rõ sản phẩm đã lưu ở Mới.
- [ ] **Bước 3:** nối SP-6, kiểm chung, 1512 và 375, chủ shop chốt: xong 28/12. Mở website xem đúng bài vừa lưu: 29/12 mới đúng mô tả ngắn, trang sản phẩm chưa vẽ bài viết (việc của mã web).
