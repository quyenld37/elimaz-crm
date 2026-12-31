# Đơn hàng, phần màn hình còn lại: plan kỹ thuật

> **Cho phiên code:** làm lần lượt 6 việc, mỗi việc một commit, mỗi việc một phiên mới. Bước nào xong đánh dấu `- [x]`.
> Bản gọt 24/12 (chủ shop duyệt): giao diện không viết test, trừ hai luật đụng quyền và tiền (việc 2, việc 5).

**Mục tiêu:** màn Đơn hàng chạy bằng dữ liệu giả khớp hết `docs/plan/don-hang.md` bản 24/12: việc 11, việc 10, việc 7 bổ sung (7a, 7d, 7e) và các chỗ màn đã chốt 23/12 còn lệch quyết định 24/12.

**Cách làm:** sửa màn đang có ở `console/src/screens/don/`, không viết lại. API chưa có thì khai ở `pendingApi.ts` và trả lời bằng máy chủ giả `console/qa/fakeDon.ts`.

**Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. Không thêm thư viện.

**Spec:** `docs/plan/don-hang.md` (việc 1, 2, 3, 7a, 7d, 7e, 10, 11), `docs/plan/tong.md`, việc 1 của `giao-hang.md`, `tien-cod.md`, `website.md`, `kenh-ban.md`, và `DESIGN.md`.

**Làn:** A (màn hình). Không sửa `internal/`, `openapi/`, `queries/`, `migrations/`, `console/src/api/**`.

## Luật chung của mọi việc

- Chạy trong `console/`. Kiểm cuối mỗi việc: `npx tsc --noEmit -p .` · `npx eslint <tệp đã sửa>` · `npx vitest run src/screens/don src/app qa` (test cũ không được đỏ; test cũ sai vì plan đã đổi thì sửa kỳ vọng theo plan, không xóa).
- Xem màn: `npm run dev:gia` (cổng 5163), ở 1512 và 375, với tên khách dài, đơn 6 món, 0 dòng.
- Chỉ dùng component shadcn và `console/src/shared/khung`. Không `any`, không `as` trên dữ liệu API.
- Lệnh ghi đi qua `useWriteAction` (có `Idempotency-Key`). Đang ghi thì khóa mọi nút của hộp đó.
- Thiếu quyền: **ẩn hẳn** mục đó. Ổ khóa chỉ cho chức năng chưa làm.
- Tên trạng thái chỉ dùng tên của Nhanh trong "Bảng trạng thái" của `don-hang.md`.
- Câu chữ chép đúng từ plan; plan không ghi thì giữ câu đang có trên màn.
- Commit: `git add <tệp>` từng tệp, không `-A`, không `--no-verify`.
- Khác plan hoặc plan không nói: dừng, ghi dòng **DỪNG** vào `docs/plan/trang-thai.md`.

## Chỗ dễ sai, người soát xem kỹ

1. Đơn đã hủy **còn mã vận đơn**: không được hiện Xóa, Sửa, Xác nhận. Có test (việc 2).
2. Người không có quyền `order.delete`: không thấy mục Xóa. Có test (việc 2).
3. Trả quá số đã mua vẫn bị chặn khi đơn gốc chưa Thành công. Có test (việc 5).
4. Bấm Xóa hai lần hoặc mất mạng rồi bấm lại: chỉ một lần xóa. Kiểm tay (việc 4).
5. Đơn 0 chặng hãng báo, đơn gửi lại hãng lần hai: popup hành trình không trắng, không lẫn chặng của vận đơn cũ. Kiểm tay (việc 6).

## Kiểu và hàm thêm vào `pendingApi.ts`

Làn B đưa vào `openapi.yaml` đúng các tên này (`don-hang-may-chu.md`). Viết theo mẫu `reopenOrder` đang có trong tệp.

```ts
export type OrderKind = "sale" | "customer_return";
export type OrderRow = OrderListItem & {
  /* các trường đang có */
  kind?: OrderKind;
  sourceOrderCode?: string;       // đơn trả: mã đơn gốc
  returnOrderCodes?: string[];    // đơn gốc: mã các đơn trả
  labelBefore?: OrderLabel;       // nhãn trước khi gửi hãng hoặc trước khi báo hãng hủy
};
export type CancelKind = "customer" | "out_of_stock";
export const cancelOrderV2: (key: string, b: { id: string; version: number; kind?: CancelKind; reason: CancelReasonKey }) => Promise<Order>;
export const deleteOrder: (key: string, b: { id: string; version: number }) => Promise<void>;   // POST /api/v1/orders/{id}/delete
export interface DeleteLogRow { orderId: string; orderCode: string; at: string; actor?: Actor; action: "delete";
  customerName: string; customerPhone: string; address: string; label: OrderLabel; cancelKind?: OrderCancelKind }
export const listOrderDeleteLog: (q: { cursor?: string; limit?: number }) => Promise<{ items: DeleteLogRow[]; nextCursor?: string }>; // GET /api/v1/deleted-orders
export type NewReturn = CreateReturnRequest & { returnFee?: number; returnOrderStatus: "delivered" | "shipping" };
// Tham số lọc thêm của danh sách đơn: trackingCode, variantId.
```

---

### Việc 1. Menu: gỡ Giao hàng, hiện mục phụ có khóa (don-hang việc 11)

**Tệp:** `console/src/app/menu.ts`, `menu.test.ts`, `console/src/shell/Layout.tsx`, `console/src/shell/icons.ts`, `route.tsx` của `ops-lists`, `cod`, `payments`, `dispatch-review`, `order-requests`, `web-banners`, `web-looks`, `web-carriers`, `web-intake`, `don`.

```ts
export type MenuKey = "home" | "chat" | "orders" | "live" | "products" | "stock" | "customers" | "promo"
  | "affiliate" | "website" | "channels" | "cod" | "reports" | "settings";   // bỏ "delivery", thêm "channels"
export interface LockedGroup { title?: string; items: readonly string[] }
export const LOCKED: Readonly<Partial<Record<MenuKey, readonly LockedGroup[]>>>;
export interface MenuItem { key: MenuKey; label: string; path: string | null; children: Screen[]; locked: readonly LockedGroup[] }
```

| Mục | Dòng khóa, đúng chữ và thứ tự |
|---|---|
| `orders` | Đơn trùng, Đóng gói, Biên bản bàn giao, Chờ gửi vận chuyển, Chờ duyệt gửi, Khiếu nại, Xác nhận thanh toán, Yêu cầu về đơn hàng |
| `cod` | Đối soát, Lệch đối soát, Chưa chuyển tiền, Tiền phải hoàn khách |
| `website` | Banner, Bộ phối, Hãng giao, Nhận đơn, Khóa kết nối, Nội dung, Cài đặt, Menu, Tin tức, Tag, Album, Liên hệ, Newsletter, Javascript, Ngôn ngữ, User đăng nhập |
| `channels` | nhóm "Cửa hàng": Tìm hóa đơn, Bán lẻ, Bán sỉ, Hóa đơn nháp, Hóa đơn điện tử, Nợ quà tặng · nhóm "Sàn TMĐT": Shopee, Tiktok, Lazada, Tiki, Facebook Shop |

- `LAYOUT`: bỏ `delivery`; thêm `{ key: "channels", label: "Kênh bán" }` sau `website` trong khu "Khách và bán".
- `buildMenu`: mục có `LOCKED` mà không còn màn con vẫn hiện, `path: null`. Riêng `orders` cần ít nhất một màn con được thấy.
- Màn nhóm "Vận chuyển", "Tiền", "Website" (trừ đường cài đặt theo `isSettingsPath`), `/don/trung`, màn của `order-requests`, và `/warehouse/pack`, `/warehouse/picking-list` (màn Đóng gói làm dở, thêm 24/12 khi dựng): `hidden: true`, `element: <Navigate to="/don" replace />`. `MENU_OF_GROUP["Vận chuyển"]` → `"orders"`.
- `Layout.tsx` `MainItem`: `path === null` thì là `button` mở, đóng danh sách khóa, không điều hướng. Mục `orders` đang mở: sau các màn con vẽ các dòng khóa (`aria-disabled`, chữ mờ, `Lock` cỡ `size-3.5`, không `Link`). Cuối sidebar có dòng `TEXT_LATER`.

- [x] **Bước 1:** sửa các tệp trên. Trong `menu.test.ts` sửa kỳ vọng cũ cho khớp và thêm **một** ca quyền:

```ts
it("thiếu order.read thì không thấy mục Đơn hàng; mục khóa hết thì không có đường để bấm", () => {
  const items = (g: Grant[]) => buildMenu(SCREENS, g).flatMap((s) => s.items);
  expect(items([grant("catalog.read")]).some((i) => i.key === "orders")).toBe(false);
  expect(items(ALL).some((i) => (i.key as string) === "delivery")).toBe(false);
  for (const k of ["cod", "website", "channels"] as const) expect(items(ALL).find((i) => i.key === k)?.path).toBeNull();
});
```

- [x] **Bước 2:** kiểm chung. Xem tay ở 1512 và 375: gõ `/ops/callbacks`, `/ops/stuck`, `/ops/review`, `/ops/carrier-cancelled`, `/ops/aged-holds`, `/ops/dispatch-review`, `/cod/statements`, `/cod/discrepancies`, `/cod/overdue`, `/refund-obligations`, `/don/trung`, `/website/banner` → đều về `/don`, không trang trắng.
- [x] **Bước 3: commit** "Menu: gỡ Giao hàng; mục phụ Đơn hàng, Tiền COD, Website, Kênh bán hiện có khóa".

### Việc 2. Tên trạng thái và menu trạng thái theo bản 24/12

**Tệp:** `labels.ts`, `labels.test.ts`, `tabs.ts`, `listRules.ts`, `timelineRules.ts`, `timelineRules.test.ts`, `orderMenu.ts`, `orderMenu.test.ts`, `StatusMenu.tsx`, `orderActions.ts`, `useOrderJobs.tsx`, `OrderForm.tsx`, `OrderDetail.tsx`, `OrderTable.tsx`, `pendingApi.ts`, `qa/fakeDon.ts`.

```ts
// labels.ts
export function chipText(o: { label: OrderLabel; labelBefore?: OrderLabel; cancelKind?: OrderCancelKind; cancelReason?: CancelReason;
  cancelledViaCarrier?: boolean; backAtShop?: boolean }): string;
export function chipNote(o: { label: OrderLabel; createState?: string }): string | null;   // dòng chữ nhỏ dưới nhãn
// orderMenu.ts
export type ActKey = "view" | "confirm" | "wait" | "unwait" | "ship" | "edit" | "cancel" | "carrierCancel" | "askReturn"
  | "receive" | "makeReturn" | "check" | "reopen" | "reopenShip" | "delete" | "copy";      // bỏ "approve"
export interface MenuOrder { label: OrderLabel; cancelKind: OrderCancelKind; /** Đơn đang còn mã vận đơn. */ tracking: boolean; backAtShop?: boolean }
```

**Tên trạng thái:**

| Nhãn máy chủ | `chipText` | `chipNote` |
|---|---|---|
| `draft`, `awaiting_discount_approval`, `new` | Mới | null |
| `awaiting_customer` | Chờ xác nhận | null |
| `sending` | chữ của `labelBefore`, thiếu thì "Đã xác nhận" | "Đang gửi hãng"; `createState === "unknown"` → "Chưa rõ hãng đã nhận"; `"not_sent"` → "Chưa gửi được hãng" |
| `cancel_requested` | chữ của `labelBefore`, thiếu thì "Đang chuyển" | "Đã báo hãng hủy" |
| `returning` + `backAtShop` | Xác nhận hoàn | null |
| `cancelled` | theo loại hủy như đang có | null |

- Mọi chỗ còn "Chờ khách xác nhận" (`labels.ts`, `OrderForm.tsx` dòng 105, `orderMenu.ts`, hai câu toast ở `useOrderJobs.tsx`) → "Chờ xác nhận".
- `tabs.ts`: bỏ mục lọc riêng `draft`, `awaiting_discount_approval`, gộp vào lát của "Mới"; `sending` gộp vào lát "Đã xác nhận" của ô lọc. `listRules.ts` `EMPTY_HINT`: bỏ hai câu của `draft`, `awaiting_discount_approval`.
- `timelineRules.ts`: bỏ nhánh "Mới → Đang xác nhận"; đổi nhân viên ra dòng "Sửa đơn hàng". `OrderDetail.tsx` `EditTab` (quanh dòng 347–357): bỏ việc tự nhận đơn khi mở tab Xác nhận.
- Mọi chỗ vẽ nhãn đơn: thêm `chipNote` dưới nhãn, `text-xs text-foreground-mid`. `fakeDon.ts`: sang `sending`, `cancel_requested` thì ghi `labelBefore`.

**Menu trạng thái:**

- Quyền: `delete` → `order.delete` (khóa mới, làn B thêm); `copy` → `order.create`. Thiếu quyền: **bỏ mục khỏi mảng**, không còn `why: "Cần quyền …"`.
- `delete`: chữ "Xóa", `danger`. `copy`: chữ "Copy đơn hàng", cuối các mục làm được, mọi trạng thái; bỏ khỏi `LATER`. Bỏ `RETURN_LOCK`, `DELETE_LOCK`, `approve`.
- `sending`, `cancel_requested`: ba mục khóa "Sửa", "Hủy đơn", "Xóa" giữ `why: "Đang chờ hãng trả lời"`.
- "Khiếu nại" (khóa): có ở `delivery_failed` và `returning` khi `backAtShop !== true`.
- Nơi gọi truyền `tracking: o.shipment?.trackingCode !== undefined`.

- [x] **Bước 1: test thất bại** (luật quyền, giữ). Thay bảng `it.each` và ca "đơn đã hủy" trong `orderMenu.test.ts`:

```ts
const acts = (o: Partial<MenuOrder> & { label: OrderLabel }, can = all) =>
  orderMenu({ cancelKind: "customer", tracking: false, ...o }, can).flatMap((m) => m.act ?? []);

it.each<[OrderLabel, string[]]>([
  ["draft", ["confirm", "ship", "wait", "edit", "cancel", "delete", "makeReturn", "copy"]],
  ["new", ["confirm", "ship", "wait", "edit", "cancel", "delete", "makeReturn", "copy"]],
  ["awaiting_discount_approval", ["confirm", "ship", "wait", "edit", "cancel", "delete", "makeReturn", "copy"]],
  ["awaiting_customer", ["confirm", "ship", "unwait", "edit", "cancel", "delete", "makeReturn", "copy"]],
  ["out_of_stock", ["confirm", "ship", "wait", "edit", "cancel", "delete", "makeReturn", "copy"]],
  ["confirmed", ["ship", "edit", "cancel", "delete", "makeReturn", "copy"]],
  ["packing", ["ship", "edit", "cancel", "delete", "makeReturn", "copy"]],
  ["packed", ["ship", "edit", "cancel", "delete", "makeReturn", "copy"]],
  ["awaiting_pickup", ["carrierCancel", "makeReturn", "copy"]],
  ["shipping", ["carrierCancel", "makeReturn", "copy"]],
  ["delivery_failed", ["view", "askReturn", "makeReturn", "copy"]],
  ["returning", ["receive", "makeReturn", "copy"]],
  ["delivered", ["makeReturn", "copy"]],
  ["sending", ["check", "view", "copy"]],
  ["cancel_requested", ["check", "view", "copy"]],
  ["returned", ["view", "makeReturn", "copy"]],
])("%s", (label, want) => { expect(acts({ label })).toEqual(want); });

it("đơn đã hủy theo loại hủy và mã vận đơn", () => {
  expect(acts({ label: "cancelled" })).toEqual(["reopen", "reopenShip", "edit", "delete", "makeReturn", "copy"]);
  expect(acts({ label: "cancelled", cancelKind: "out_of_stock" })).toEqual(["reopen", "reopenShip", "edit", "delete", "makeReturn", "copy"]);
  expect(acts({ label: "cancelled", cancelKind: "system" })).toEqual(["reopenShip", "edit", "delete", "makeReturn", "copy"]);
  expect(acts({ label: "cancelled", cancelKind: "carrier" })).toEqual(["reopenShip", "edit", "delete", "makeReturn", "copy"]);
  for (const cancelKind of ["customer", "carrier", "system", "out_of_stock"] as const)
    expect(acts({ label: "cancelled", cancelKind, tracking: true })).toEqual(["carrierCancel", "view", "makeReturn", "copy"]);
});
it("thiếu quyền thì mục biến mất, không hiện mờ", () => {
  const menu = orderMenu({ label: "new", cancelKind: "customer", tracking: false }, (p) => p !== "order.delete");
  expect(menu.map((m) => m.text)).not.toContain("Xóa");
  expect(menu.every((m) => m.why === undefined || !m.why.startsWith("Cần quyền"))).toBe(true);
});
```

- [x] **Bước 2:** `npx vitest run src/screens/don/orderMenu.test.ts` → FAIL.
- [x] **Bước 3:** sửa các tệp. Nhánh `delete`, `copy` của các `switch` trên `ActKey` tạm chưa mở hộp nào (việc 3, 4 nối).
- [x] **Bước 4:** kiểm chung; sửa kỳ vọng các ca cũ của `labels.test.ts`, `timelineRules.test.ts` còn đòi tên đã bỏ.
- [x] **Bước 5: commit** "Đơn hàng: tên trạng thái của Nhanh; menu trạng thái có Xóa, Copy, phiếu trả ở mọi trạng thái".

### Việc 3. Form: Copy đơn, bắt địa chỉ, trạng thái Hết hàng, hai ô lọc

**Tệp:** `formRules.ts`, `formRules.test.ts` (chỉ sửa kỳ vọng cũ), `OrderForm.tsx`, `OrderList.tsx`, `useOrderJobs.tsx`, `pendingApi.ts`, `qa/fakeDon.ts`.

```ts
// formRules.ts
/** Giá trị đầu của form Thêm đơn khi copy. Không mang: mã đơn, trạng thái, vận đơn, mã giảm giá, phí ship. */
export function copyDraft(o: Order): FormDraft;    // FormDraft: kiểu giá trị đầu OrderForm đang nhận khi sửa đơn, dùng lại
```

1. **Copy đơn hàng** (plan việc 2): mang khách (SĐT, tên, địa chỉ), từng dòng (biến thể, SL, đơn giá, chiết khấu dòng), chiết khấu cả đơn, nguồn đơn, nhân viên bán hàng, ghi chú khách. Ghi chú CSKH = "Copy từ đơn hàng <mã đơn gốc>". `useOrderJobs.run("copy")` mở `OrderForm` ở chế độ thêm mới. Lưu ra đơn mới, đơn gốc không đổi.
2. **Bắt nhập địa chỉ khi nhân viên thêm đơn mới:** `addressErrors(a, true)` ở mọi trạng thái đích; câu ở ô địa chỉ: "Bạn chưa nhập địa chỉ khách hàng". Sửa đơn có sẵn giữ luật cũ.
3. **Ô Trạng thái của form** (plan việc 3 bước 4): Đã xác nhận (mặc định), Mới, Chờ xác nhận, Hết hàng; "Hệ thống hủy", "Thất bại" hiện mà khóa. `Target` thêm `"out_of_stock"`: lưu xong gọi `setOrderPending` lý do `out_of_stock`.
4. **Lọc theo Mã vận đơn và Sản phẩm** (plan việc 1): hai ô trong khung "Lọc thêm" của `OrderList`: "Mã vận đơn" (ô chữ), "Sản phẩm" (`Suggest` + `searchVariants`); gửi `trackingCode`, `variantId`; hiện thành chip. `fakeDon.ts` `match()` lọc theo hai tham số này.

- [x] **Bước 1:** làm bốn mục. **Bước 2:** kiểm chung. Xem tay: copy đơn Thành công 4 món → form đủ, Lưu ra đơn Mới; thêm đơn thiếu địa chỉ → không lưu, có câu báo; lưu đơn Hết hàng → nằm ở tab Cần xử lý, tab con Hết hàng; lọc một mã vận đơn → đúng một đơn.
- [x] **Bước 3: commit** "Đơn hàng: Copy đơn, form bắt địa chỉ, trạng thái Hết hàng, lọc theo mã vận đơn và sản phẩm".

### Việc 4. Hủy đơn theo lý do của Nhanh (7a), Xóa đơn và Lịch sử sửa xóa (7e)

**Tệp:** tạo `cancelReasons.ts`, `DeleteOrder.tsx`, `DeleteLog.tsx`; sửa `CancelOrder.tsx`, `ReasonDialog.tsx`, `labels.ts`, `labels.test.ts` (sửa kỳ vọng cũ), `route.tsx`, `useOrderJobs.tsx`, `pendingApi.ts`, `console/src/app/errors.ts`, `qa/fakeDon.ts`.

```ts
// cancelReasons.ts
export type CancelReasonKey = "wrong_product" | "shipping_fee_high" | "no_prepay" | "duplicate" | "unreachable"
  | "customer_changed_mind" | "slow_delivery" | "bought_in_store" | "out_of_stock" | "other";
export const REASON_TEXT: Readonly<Record<CancelReasonKey, string>>;
export const STAFF_REASONS: Readonly<Record<CancelKind, readonly CancelReasonKey[]>>;
```

| Kiểu | Khóa → chữ, đúng thứ tự của Nhanh |
|---|---|
| `customer` (Khách hủy) | `wrong_product` Đặt nhầm sản phẩm · `shipping_fee_high` Phí vận chuyển cao · `no_prepay` Không muốn chuyển khoản · `duplicate` Đơn trùng · `unreachable` Không gọi được khách · `customer_changed_mind` Khách không mua nữa · `slow_delivery` Thời gian giao hàng lâu · `bought_in_store` Đã mua tại quầy · `other` Lý do khác |
| `out_of_stock` (Hết hàng) | `out_of_stock` Hết hàng · `other` Lý do khác |

**Hủy đơn:**
- `ReasonDialog` thêm prop: `kinds?: readonly { key: string; text: string }[]` (có thì vẽ hàng chọn kiểu trước danh sách lý do, đổi kiểu thì bỏ lý do đã chọn); `note?: boolean` (mặc định `true`; hủy đơn truyền `false`); `pick?: "first" | "none"` (hủy đơn truyền `"none"`: chưa chọn lý do thì nút xác nhận `disabled`).
- `CancelOrder`: đơn chưa gửi hãng → chọn kiểu (Khách hủy, Hết hàng) rồi lý do của kiểu đó. Đơn đã gửi hãng → không hỏi kiểu, lý do theo danh sách `customer`, không gửi `kind`. Gọi `cancelOrderV2`. Dòng "Ngay bây giờ" của đơn đã gửi hãng: "Đơn giữ trạng thái đang có, có dòng Đã báo hãng hủy".
- `historyReasonText` đọc thêm `REASON_TEXT`. Giữ `CANCEL_REASON_TEXT` cũ để đọc đơn cũ; xóa `STAFF_CANCEL_REASONS`.
- `fakeDon.ts` `POST cancel`: nhận `kind`, `reason`; đơn hủy có `cancelKind = kind`.

**Xóa đơn:**
- `DeleteOrder({ o, onClose })`: `Popup` `tone="danger"`, tiêu đề "Bạn có chắc chắn muốn xóa?", `OrderBrief`, không hỏi lý do, nút đỏ "Xóa", nút bỏ "Hủy". Xong: `toast.success("Xóa thành công")`, `invalidateQueries(queryKey(ORDER_TOPIC))`, đóng popup chi tiết nếu đang mở đơn đó.
- `errors.ts`: thêm `order_not_deletable` → "Bạn không thể xóa đơn hàng đang chuyển, thành công hoặc đã chuyển hoàn"; gặp lỗi này thì tải lại đơn.
- `DeleteLog`: màn `/don/lich-su-sua-xoa`, nhãn "Lịch sử sửa xóa", `group: "Đơn hàng"`, `permission: "order.read"`, `order: 26`, `khung: true`. Bảng theo quy ước chung (`Pager`, `LoadingLines`, `EmptyBlock`, `ErrorBlock`; còn `nextCursor` thì chưa phải hết). Cột: ID đơn hàng · Người thao tác (tên, `formatDateTime`) · Hành động ("Xóa đơn hàng") · Khách hàng (tên, `displayPhone`, địa chỉ) · Trạng thái (`chipText`). Điện thoại: mỗi dòng một thẻ. Trống: "Chưa có đơn nào bị xóa".
- `fakeDon.ts`: `POST /orders/{id}/delete` chỉ nhận nhãn `new`, `draft`, `awaiting_customer`, `awaiting_discount_approval`, `out_of_stock`, `confirmed`, `packing`, `packed`, hoặc `cancelled` không còn mã vận đơn; khác → `422 order_not_deletable`. Xóa: trả hàng đang giữ (`hold(r, -1)` nếu đơn chưa hủy), gỡ khỏi `ROWS`, thêm vào `DELETED`, trả `204`. `GET /deleted-orders`: mới nhất trước, có `nextCursor`.

- [x] **Bước 1:** làm phần Hủy đơn. **Bước 2:** làm phần Xóa đơn, thêm màn vào `route.tsx`, nối `run("delete")`; `menu.test.ts` thêm `/don/lich-su-sua-xoa` vào kỳ vọng màn con của `orders` nếu có ca ghim.
- [x] **Bước 3:** kiểm chung. Xem tay ở 1512 và 375: hủy đơn Mới kiểu Hết hàng (chưa chọn lý do thì nút mờ; đơn sang tab con Hết hàng; lịch trình đúng chữ lý do); xóa đơn Mới và đơn Khách hủy; đơn Đang chuyển không có mục Xóa; đổi hồ sơ quyền của máy chủ giả sang người không có `order.delete` → không thấy Xóa; ngắt mạng lúc bấm Xóa rồi bấm lại → một dòng lịch sử.
- [x] **Bước 4: commit** "Đơn hàng: hủy đơn theo lý do của Nhanh; Xóa đơn và Lịch sử sửa xóa (dữ liệu giả)".

### Việc 5. Phiếu trả hàng ở mọi trạng thái, sinh đơn trả (7d)

**Tệp:** `returnRules.ts`, `returnRules.test.ts`, `ReturnForm.tsx`, `ReturnList.tsx`, `OrderTable.tsx`, `OrderDetail.tsx`, `pendingApi.ts`, `qa/fakeDon.ts`.

```ts
// returnRules.ts
export function returnNotice(label: OrderLabel): string | null;      // "Đơn gốc chưa giao xong…" (29/12: khóa nhận hàng); đơn Thành công → null
export function returnErrors(lines: readonly { remaining: number; qty: number }[]): string[];   // rỗng là lưu được
```

- Bấm "Tạo phiếu trả hàng": `Popup` nhỏ "Tạo phiếu trả hàng", ô **Hình thức**: "Đơn giao hàng" (mặc định), "Mua tại quầy" (khóa), nút "Tạo phiếu" → mở `ReturnForm`.
- `ReturnForm`: dòng nhắc `returnNotice`; ô **Trạng thái đơn trả**: "Thành công" (hiện phần nhập tình trạng như đang có, lưu là nhập kho và ghi tiền hoàn), "Đang chuyển" (chỉ tạo phiếu, không nhập kho). Mặc định "Đang chuyển" như Nhanh. Ô "Cần trả khách" điền sẵn tiền hàng trả, sửa được.
- `fakeDon.ts` `addReturn`: bỏ điều kiện đơn phải `delivered`; sinh thêm một đơn trả: `kind: "customer_return"`, mã riêng, `sourceOrderCode`, hãng "Tự vận chuyển", nguồn như đơn gốc, chỉ có món trả với giá và chiết khấu lúc mua, tiền thu **âm**, nhãn `delivered` hoặc `shipping`, ghi chú "Trả từ đơn: <mã đơn gốc>". Đơn gốc thêm mã vào `returnOrderCodes`, giữ nhãn.
- Danh sách đơn: dòng đơn trả có chữ "Khách trả lại hàng" và link "Từ đơn hàng <mã>". Chi tiết đơn trả chỉ có tab Thông tin. Chi tiết đơn gốc có dòng "Đơn khách trả lại hàng: <mã>".
- `ReturnList`: cột Ghi chú có "Trả từ đơn: <mã đơn gốc>" và link "ID đơn hàng" tới đơn trả.

- [x] **Bước 1: test thất bại** (luật tiền, giữ) trong `returnRules.test.ts`:

```ts
it("đơn gốc chưa Thành công: có dòng nhắc, không chặn", () => {
  expect(returnNotice("new")).toBe("Đơn gốc chưa giao xong");
  expect(returnNotice("shipping")).toBe("Đơn gốc chưa giao xong");
  expect(returnNotice("delivered")).toBeNull();
});
it("trả quá số còn trả được thì chặn; chưa chọn món nào cũng chặn", () => {
  expect(returnErrors([{ remaining: 1, qty: 2 }])).toHaveLength(1);
  expect(returnErrors([{ remaining: 1, qty: 1 }])).toEqual([]);
  expect(returnErrors([{ remaining: 2, qty: 0 }])).toHaveLength(1);
});
```

- [x] **Bước 2:** chạy → FAIL. **Bước 3:** sửa các tệp. **Bước 4:** kiểm chung. Xem tay: trả 1 trong 2 món của đơn Đang chuyển, trạng thái Đang chuyển → có đơn trả, tồn chưa đổi; đơn Thành công, trạng thái Thành công → tồn tăng, có tiền hoàn; trả lần hai quá số → không lưu được.
- [x] **Bước 5: commit** "Đơn hàng: phiếu trả hàng ở mọi trạng thái, sinh đơn trả như Nhanh (dữ liệu giả)".

### Việc 6. Lịch trình dạng đường kẻ, Xem hành trình đơn (việc 10)

**Tệp:** tạo `Steps.tsx`, `Journey.tsx`; sửa `OrderDetail.tsx` (`History`, bỏ `HistoryTable`), `timelineRules.ts`, `qa/fakeDon.ts`.

```ts
// Steps.tsx: các mốc nối bằng đường kẻ dọc, mới nhất ở trên
export function Steps({ items }: { items: readonly { key: string; title: ReactNode; meta: ReactNode; body?: ReactNode }[] }): ReactNode;
// timelineRules.ts
export interface JourneyStep { key: string; at: string; text: string }
/** Các chặng hãng báo của một vận đơn, mới nhất trước; bỏ tin có ignoredReason và tin không có status. */
export function journeySteps(events: readonly ShipmentEvent[]): JourneyStep[];
```

- `History`: nội dung giữ nguyên (`historyRows`), vẽ bằng `Steps`: `title` = hành động, `meta` = người làm + giờ, `body` = trạng thái trước → sau và dòng chi tiết.
- Đầu khối Lịch trình: link "Xem hành trình đơn", chỉ có khi `o.currentShipmentId !== undefined`.
- `Journey({ o, onClose })`: `Popup` `size="lg"`, từ trên xuống: địa chỉ nhận hàng (SĐT qua `maskPhone`), sản phẩm (ảnh, tên, giá, SL, số giảm), tổng tiền hàng, chiết khấu, phí vận chuyển, tổng thanh toán, rồi **Vận chuyển**: tên hãng, mã vận đơn, các chặng bằng `Steps` (`text` lấy từ `STATUS_TEXT` của `../shipping/shipmentRules`). Đọc `listShipmentEvents({ path: { id: o.currentShipmentId } })`, còn `nextCursor` thì đọc tiếp cho hết. "Sao chép liên kết": hiện, khóa.
- Đang tải `LoadingLines`; 0 chặng → "Hãng chưa cập nhật hành trình"; lỗi → `ErrorBlock` có Thử lại.
- `fakeDon.ts`: thêm `GET /shipments/{id}/events`, trả chặng của **vận đơn đó** (dựng từ `shipSteps`), có `nextCursor`.

- [x] **Bước 1:** làm. **Bước 2:** kiểm chung. Xem tay ở 1512 và 375: đơn chưa gửi (không có link), đơn Đang chuyển nhiều chặng, đơn Đã hoàn, đơn gửi lại hãng lần hai (chỉ chặng của vận đơn hiện tại), đơn 0 chặng.
- [x] **Bước 3: commit** "Đơn hàng: lịch trình dạng đường kẻ, popup hành trình đơn".

---

## Kết thúc: gói bằng chứng cho chủ shop

- [x] Chạy lại kiểm chung cho cả nhánh, ghi số ca qua và hỏng.
- [x] Đi lại ba đường của việc 8 trong `don-hang.md`, thêm: xóa đơn, copy đơn, hủy kiểu Hết hàng, trả hàng đơn Đang chuyển, xem hành trình.
- [x] Chụp ở 1512 và 375 vào `docs/plan/bang-chung/don-hang/` (`<việc>-<trạng thái>-<rộng>.png`): menu mở Đơn hàng và Kênh bán; menu trạng thái của đơn Mới, Đang chuyển, đã hủy còn mã vận đơn; hộp Hủy đơn; hộp Xóa; Lịch sử sửa xóa (có dòng, trống); form trả hàng (đơn chưa giao xong); danh sách có đơn trả; Lịch trình; popup hành trình (nhiều chặng, 0 chặng).
- [x] `docs/plan/bang-chung/don-hang/README.md`: mỗi ảnh một dòng "việc nào, đã kiểm gì"; mục **Chưa kiểm**: in ra giấy, gửi SPX thật, mọi thứ chạy với máy chủ thật.
- [x] Đánh dấu `[x]` các việc 7 bổ sung, 10, 11 ở `docs/plan/don-hang.md`; việc 1 ở `giao-hang.md`; thêm dòng nhật ký vào `docs/plan/trang-thai.md`. Commit "Đơn hàng: gói bằng chứng phần màn hình còn lại".
- [ ] Gửi chủ shop chốt. Trong lúc chờ: làn A sang dựng màn giả của Sản phẩm (không chờ). Chưa chốt thì chưa nối API của Đơn hàng.

## Ngoài plan này

- Nối API thật (việc 9 của `don-hang.md`): `don-hang-may-chu.md`.
- Khóa mục Live và Sổ kế toán trên menu: thuộc `live.md`, `ke-toan.md`.
- Việc 12 đến 16: đang khóa.

---

# Đợt mở khóa 28/12/2026 (Đơn hàng và Giao hàng)

Nội dung màn: `don-hang.md` việc 15, 17; `giao-hang.md` việc 2, 3. Không chép lại ở đây. API của Màn 7, 9, 10 đã đủ nên dựng thẳng bằng client sinh, dữ liệu giả đặt ở `console/qa/`. Màn cũ đã xóa ở commit `2d2a8ecab`; xem lại bằng `git show 2d2a8ecab^:<tệp>`, chỉ mượn luật, không mượn giao diện.

**Chỗ dễ sai:** gửi nhầm ghi chú nội bộ cho khách (Màn 7); số "Thu khách" trên form khác số thu hộ gửi hãng (Màn 8); bấm Giao lại hai lần (Màn 9).

### Màn 7. Yêu cầu về đơn hàng

**Tệp:** `screens/order-requests/`: `RequestList.tsx`, `RequestDetail.tsx`, `requestRules.ts` và test; sửa `route.tsx`, `app/menu.ts`.

- [ ] **Bước 1: test đỏ trước** `requestRules.ts`: `actionsOf(kind, status)` đúng bảng nút của plan, "Đồng ý đổi" chỉ ở Đổi hàng; ghi chú nội bộ và trả lời khách là hai thân gửi khác nhau.
- [ ] **Bước 2:** danh sách, popup, số trên menu tự đổi theo báo hiệu `order_request.changed`. Dữ liệu giả: đủ 4 loại × 8 trạng thái, 0 ảnh và 5 ảnh, lời khách 1.000 chữ, món đổi hết hàng.
- [ ] **Bước 3:** kiểm chung, xem 1512 và 375, chủ shop chốt.

### Màn 8. Đặt cọc, Chuyển khoản

**Tệp:** `screens/don/OrderForm.tsx`, `compactBlocks.tsx`, `OrderDetail.tsx`; `pendingApi.ts` cho tới khi PR 15 gộp.

- [ ] **Bước 1: test đỏ trước:** Thu khách = tổng − cọc − chuyển khoản; vượt tổng → lỗi ô; đơn đã gửi hãng → không gửi `prepaid`.
- [ ] **Bước 2:** hai ô thay chỗ khóa, giữ khóa Quẹt thẻ. Có ở cả form thường và form gọn trong Hộp chat.
- [ ] **Bước 3:** chờ PR 15, nối API, bỏ phần tạm. Kiểm chung, 1512 và 375, chủ shop chốt.

### Màn 9. Cần gọi lại

**Tệp:** tạo `screens/don/CallbackList.tsx`, `CallbackPanel.tsx`; sửa `tabs.ts`. Luật cũ còn ở `screens/ops-lists/opsRules.ts`: dùng lại, chuyển vào `screens/don/`.

- [ ] Tab con, bộ lọc, ngăn Ghi kết quả với 5 lựa chọn. Đang ghi thì khóa cả ngăn. SĐT lấy từ `getOrder`, che theo quyền như màn đơn.
- [ ] Dữ liệu giả: quá hạn, thất bại lần 3, lệnh giao lại bị hãng từ chối, việc vừa bị người khác đóng. Kiểm chung, 1512 và 375, chủ shop chốt.

### Màn 10. Chuyển chậm (Haiku hoặc Sonnet)

**Tệp:** tạo `screens/don/StuckList.tsx`; sửa `tabs.ts` (`cham`).

- [ ] Danh sách, lọc, số trên tab, bấm mở chi tiết đơn. Kiểm chung, 1512 và 375.

### Nghiệm thu đợt này

- [ ] Trên máy chủ thật: gửi yêu cầu từ website rồi xử lý; đơn cọc 200.000đ gửi SPX bản thử, đối tiền thu hộ; ghi kết quả gọi. Đăng nhập thêm một tài khoản CSKH để thử quyền.
