# Thanh toán trực tuyến, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit, cả phần A trên một nhánh. Nội dung màn nằm ở `docs/plan/thanh-toan-truc-tuyen.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào tự đánh ✅ ở `tien-do-cac-module-con-lai.md` ngay việc đó. Tên tệp, số dòng lấy từ `main` ngày 30/12: khác thì theo mã.

**Mục tiêu:** năm việc màn của plan module chạy bằng dữ liệu giả: Cài đặt tài khoản ngân hàng, đơn chờ chuyển khoản, link thanh toán, màn Xác nhận thanh toán, tab Cần xử lý.

**Cách làm:** màn giao dịch và popup QR nằm ở `console/src/screens/payments/` (thư mục này được phép nhập từ `don`, `eslint.config.js:83-101`); màn cài đặt ở `screens/cai-dat-thanh-toan/`. API chưa có ghi ở `screens/payments/pendingApi.ts`, dữ liệu giả ở `qa/fakeThanhToan.ts`. Lấy `screens/order-requests/` làm khung cho màn danh sách, `screens/cai-dat-don/CarrierAccounts.tsx` làm khung cho màn cài đặt. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest, `uqr` (đã có, vẽ QR). **Spec:** `docs/plan/thanh-toan-truc-tuyen.md`, `docs/luong-nhanh/thanh-toan-truc-tuyen.md`, `DESIGN.md`. **Làn:** A.

**Đổi so với plan module** (lý do ở `thanh-toan-truc-tuyen-may-chu.md`, bảng đầu): khóa đã nhập hiện "Đã có khóa", không hiện 4 ký tự cuối; Khôi phục đơn đưa đơn về **Đã xác nhận**; giao dịch không khớp đơn nào thì "Hoàn tiền khách" là đánh dấu Đã hoàn tay kèm ghi chú.

## Chỗ dễ sai, người soát xem kỹ

1. Mở khóa mục menu làm **mất cả nhóm mục khóa** của Đơn hàng với người thiếu quyền (`groupsFor`, `app/menu.ts`). Có test (việc 4).
2. Thêm đường dẫn cho mục Thanh toán làm nhóm "Kết nối" của Cài đặt biến mất với người đang thấy nó. Có test (việc 1).
3. Khóa API, khóa webhook còn nằm trong bộ nhớ màn sau khi gửi. Kiểm tay (việc 1).
4. Đồng hồ còn hạn tính theo giờ máy nhân viên, lệch giờ máy chủ. Có test (việc 2).
5. Popup QR không tự đổi sang "Đã nhận" vì máy chủ giả không phát realtime. Dùng hỏi lại định kỳ khi popup mở (việc 3).
6. Nút xử lý tiền hiện cho người thiếu quyền, hoặc hiện sai ca. Có test (việc 5).
7. Form đơn cho sửa ô Tiền chuyển khoản xuống dưới số hệ thống đã ghi. Có test (việc 2).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `screens/order-requests/{RequestList,RequestDetail,requestRules,route}.tsx`, `RequestNavCount` | Khung màn Xác nhận thanh toán: tab có số, lọc trên URL, bảng, thẻ điện thoại, phân trang, số trên menu |
| `Export` trong `screens/ctv/CommissionTable.tsx:219-257` | Nút Xuất dữ liệu. Hai màn cùng dùng: chuyển sang `shared/khung` |
| `DebtButtons` (`screens/don/RefundDebt.tsx:91`) | Nút theo quyền trên dòng Cần xử lý |
| `orderSlots()?.Peek` (`RequestList.tsx:88,204`) | Mở đơn tại chỗ từ dòng giao dịch |
| `screens/cai-dat-don/CarrierAccounts.tsx`: `useKeys()` (:315), `KeyPopup`, `checkText()`, vòng hỏi kết quả (:92-114); `shared/SettingsPage.tsx` | Màn cài đặt, ô khóa, Kiểm tra kết nối |
| `Switch` như `tich-diem/LoyaltySettingsPage.tsx:122` | Hai công tắc |
| `screens/ctv/banks.ts` (78 ngân hàng, có BIN) | Ô chọn ngân hàng. Chuyển sang `shared/nganHang.ts` |
| `renderSVG` của `uqr` (`shared/in/printData.ts:45`) | Vẽ QR từ `qrPayload` |
| `chipNote()` (`don/labels.ts:102`), `OrderStatusBadge` (`don/orderBits.tsx:16`) | Dòng nhỏ "Chờ chuyển khoản, còn N phút" |
| `useNow()` (`app/useNow.ts`, 30 giây một nhịp) | Số phút còn lại ở danh sách |
| `useOrder(id)` (`don/orderData.ts:65`, tự tải lại theo `order.changed`) | Chi tiết đơn và popup tự đổi khi tiền về |
| `shared/khung`: `ListTabs`, `ListBody`, `menuTable`, `useColumns`, `ColumnMenu`, `ListPager`, `Popup`, `PopupError`, `MoneyInput`, `DateField`, `StatusBadge`, `LockedItem`, `ErrorBlock`, `EmptyBlock`, `usePerms`, `PERM.paymentRecord` | Mọi màn |
| `useWriteAction` (`app/idempotency.ts:150`) | Mọi lệnh ghi; `id` và `version` nằm trong `body` |

## Kiểu và hàm thêm vào `screens/payments/pendingApi.ts`

Tên hàm trùng `operationId` của plan máy chủ để lúc nối API chỉ đổi chỗ nhập.

```ts
export interface PaySettings { webCheckoutEnabled: boolean; orderLinkEnabled: boolean; expiresMinutes: number; version: number }
export interface PayAccount { id: string; provider: "sepay"; bankBin: string; bankName: string; accountNumber: string; accountName: string;
  hasApiKey: boolean; hasWebhookKey: boolean; webhookUrl?: string; status: "active" | "paused";
  lastCheckAt?: string; lastCheckResult?: string; lastWebhookAt?: string; version: number }
export interface PayAttempt { id: string; origin: "web_checkout" | "order_link"; amount: number; transferCode: string; qrPayload: string;
  bankName: string; accountNumber: string; accountName: string; status: "pending" | "paid" | "expired" | "cancelled";
  expiresAt: string; paidAt?: string; linkUrl?: string; serverNow: string; version: number }
export type ReviewReason = "order_cancelled" | "order_shipped" | "underpaid" | "overpaid" | "unmatched";
export type Resolution = "refund_opened" | "refunded_manually" | "not_order_money" | "waiting_more";
export interface BankTxn { id: string; attemptId?: string; orderId?: string; orderCode?: string; payerName?: string; payerAccount?: string;
  providerTxnId?: string; occurredAt?: string; content?: string; amount: number; expected?: number;
  state: "waiting" | "matched" | "review" | "resolved"; reviewReason?: ReviewReason; resolution?: string;
  confirmedBy?: string; expiresAt?: string; version: number }
export interface TxnQuery { tab: "all" | "waiting" | "paid" | "review"; from?: string; to?: string; amountFrom?: number; amountTo?: number;
  q?: string; orderCode?: string; account?: string; cursor?: string; size?: number }

export function getPaymentSettings(): Promise<PaySettings>;
export function putPaymentSettings(b: PaySettings): Promise<PaySettings>;
export function listPaymentAccounts(): Promise<PayAccount[]>;
export function savePaymentAccount(b: Omit<PayAccount, "id" | "version" | "hasApiKey" | "hasWebhookKey"> & { id?: string; version?: number }): Promise<PayAccount>;
export function putPaymentAccountCredentials(id: string, b: { apiKey?: string; webhookKey?: string; version: number }): Promise<PayAccount>;
export function checkPaymentAccount(id: string): Promise<{ jobId: string }>;
export function getOrderPaymentAttempt(orderId: string): Promise<PayAttempt | null>;
export function recheckOrderPayment(orderId: string): Promise<PayAttempt | null>;
export function switchOrderToCOD(orderId: string, version: number): Promise<void>;
export function createOrderPaymentLink(orderId: string): Promise<PayAttempt>;
export function cancelOrderPaymentLink(orderId: string, version: number): Promise<void>;
export function listBankTransactions(q: TxnQuery): Promise<{ items: BankTxn[]; nextCursor?: string }>;
export function countBankTransactions(q: Omit<TxnQuery, "tab" | "cursor" | "size">): Promise<Record<TxnQuery["tab"], number>>;
export function pullBankTransactions(b: { from: string; to: string }): Promise<{ added: number; skipped: number }>;
export function exportBankTransactions(q: TxnQuery): Promise<Blob>;
export function attachBankTransaction(id: string, b: { orderId: string; version: number }): Promise<BankTxn>;
export function restoreOrderFromTransaction(id: string, version: number): Promise<BankTxn>;
export function resolveBankTransaction(id: string, b: { resolution: Resolution; note?: string; version: number }): Promise<BankTxn>;
export function convertRemainderToCOD(id: string, version: number): Promise<BankTxn>;
```

Dòng đơn và chi tiết đơn (kiểu sinh `OrderListItem`, đơn chi tiết) chưa có `paymentExpiresAt`, `paymentAttempt`, nhãn `awaiting_payment`: ở phần A đọc qua `pendingApi.ts` và dữ liệu giả; không sửa `console/src/api/**`.

## Máy chủ giả `qa/fakeThanhToan.ts`

- Hàm `thanhToanGia(method, url, body, key, account)` trả `Reply | undefined`, đăng ký trong `qa/devGia.ts` (thêm tiền tố đường dẫn ở biểu thức :207 và vào chuỗi `??` :247-264). Trợ giúp `ok`, `errOf`, `uuid`, `ago` ở `qa/reply.ts`.
- Dữ liệu cứng đủ ca: đơn web đang chờ còn 28 phút; còn 1 phút; đã trả đủ do Hệ thống ghi; quá hạn đã hủy; đơn nhân viên có link còn hạn; link hết hạn. Giao dịch: 12 dòng khớp, mỗi `ReviewReason` ít nhất một dòng, một dòng tên người chuyển dài, một dòng không có tài khoản người chuyển; hơn một trang.
- Giả lập tiền về: `?thu=tien-ve-<mã đơn>` làm lượt của đơn đó thành `paid` ở lần hỏi kế, để xem popup tự đổi.
- Quyền: đọc `?as=`, `?thu=bo-<quyền>` như `caiDatGia`. Tài khoản giả ngoài chủ shop chưa có `cash.payments.record` trong `qa/matrixData.ts`: thêm cho đúng các vai trò mặc định ở `docs/quyen.md:223`, không tự bịa. `payment.settings.manage`: chỉ chủ shop.
- Lỗi giả: khóa sai (`?thu=khoa-sai`), nhà cung cấp chết (`?thu=sepay-loi`), 409 lệch `version`.

## Các việc

### Việc 1. Cài đặt → Thanh toán → Tài khoản ngân hàng

**Tệp:** tạo `screens/cai-dat-thanh-toan/{PaymentSettings.tsx,BankAccountForm.tsx,payRules.ts,payRules.test.ts,route.tsx,route.test.tsx}`, `shared/nganHang.ts` (chuyển từ `ctv/banks.ts`), `screens/payments/pendingApi.ts`, `qa/fakeThanhToan.ts`; sửa `shell/settingsGroups.ts` (:58), `shell/settingsGroups.test.ts`, `shared/khung/perms.ts` (`PERM.paymentSettings`), `qa/devGia.ts`, `docs/danh-muc-ghi-chu.yaml`.

- [ ] **Bước 1: test đỏ trước** `payRules.ts`:
  - `validateAccount`: thiếu ngân hàng, số tài khoản không phải 6 đến 19 chữ số, thiếu chủ tài khoản → lỗi đúng ô.
  - `validateExpiry`: 9 và 121 phút → lỗi; 10, 30, 120 → nhận.
  - `canEnable(account)`: chưa có tài khoản, thiếu một trong hai khóa, tài khoản `paused` → không bật được, kèm câu lý do.
  - `connectionLine(account, now)`: "Chưa nối" · "Đã nối, giao dịch gần nhất 14:02 hôm nay" · "Đã nối, chưa thấy SePay gọi về".
- [ ] **Bước 2:** đường dẫn `/cai-dat/thanh-toan`, quyền `payment.settings.manage`. Mục "Thanh toán" trong `settingsGroups.ts` tách hai dòng: **Tài khoản ngân hàng** (có `path`) và **MoMo** (khóa). Sửa ca test nhóm "Kết nối": người có `order.settings.manage` mà không có quyền mới vẫn thấy nhóm với các mục khóa; thêm test cho điều đó.
- [ ] **Bước 3:** bảng tài khoản (Ngân hàng, Số tài khoản, Chủ tài khoản, Trạng thái), nút Thêm mới tắt khi đã có một dòng (ghi "Đợt này dùng một tài khoản"). Form: Nhà cung cấp (SePay, ô khóa cho lựa chọn khác), Ngân hàng (`PickField` từ `shared/nganHang.ts`), Số tài khoản, Chủ tài khoản, Khóa API, Khóa webhook.
- [ ] **Bước 4:** hai ô khóa theo `useKeys()`: kiểu mật khẩu, `autoComplete="new-password"`, gọi `keys.take()` rồi `keys.clear()` ngay khi gửi; đã có thì ghi "Đã có khóa", nút Đổi khóa. Ô Địa chỉ nhận webhook chỉ đọc, nút Chép.
- [ ] **Bước 5:** Kiểm tra kết nối (vòng hỏi 1,5 giây, tối đa 20 lần), dòng tình trạng, Hạn thanh toán, hai công tắc. Công tắc tắt và mờ khi `canEnable` sai, lý do ngay dưới. 409 → tải lại, giữ số đang gõ.
- [ ] **Bước 6:** `npx tsc --noEmit -p .`, `npx eslint` các tệp đổi, `npx vitest run src/screens/cai-dat-thanh-toan src/shell src/app qa`, `make catalog`. Xem ở 1512 và 375 bằng `?as=chu`, `?as=giamdoc`. Commit, đánh ✅.

### Việc 2. Đơn chờ chuyển khoản: danh sách, chi tiết đơn

**Tệp:** tạo `screens/payments/{attemptRules.ts,attemptRules.test.ts,PayAttemptBlock.tsx}`; sửa `screens/don/{tabs.ts,labels.ts,orderBits.tsx,OrderList.tsx,OrderDetail.tsx,orderMenu.ts,StatusMenu.tsx,useOrderJobs.tsx,OrderForm.tsx}`, `qa/fakeDon.ts`, test đang có của các tệp đó.

- [ ] **Bước 1: test đỏ trước** `attemptRules.ts`:
  - `minutesLeft(expiresAt, serverNow, clientNow, clientAtFetch)`: tính theo giờ máy chủ; máy nhân viên lệch 10 phút vẫn ra đúng; âm → 0.
  - `attemptNote(attempt, …)`: "Chờ chuyển khoản, còn 24 phút" · "Chờ chuyển khoản, sắp hết hạn" (dưới 1 phút) · "Đã chuyển khoản 450.000đ" · null.
  - `holdReason(order)`: đơn đang chờ → "Chờ khách chuyển khoản" cho các mục trạng thái, gửi hãng, in.
  - `bankFloor(payments)`: tổng tiền chuyển khoản do Hệ thống ghi; form đơn không cho gõ dưới số này.
- [ ] **Bước 2:** `tabs.ts:25`: tab `cho-tien` thêm `slice: { labels: ["awaiting_payment"] }`; bỏ `disabled` theo đó (`OrderList.tsx:634`). `sliceCount` đọc số từ `OrderCounts.labels`. Máy chủ giả trả nhãn và số này.
- [ ] **Bước 3:** `chipNote()` nối thêm dòng của `attemptNote`; cả bảng máy tính và thẻ điện thoại dùng chung `Status` nên không sửa hai chỗ. `CANCEL_REASON_TEXT` (`labels.ts:135`) thêm `payment_timeout: "Quá hạn thanh toán"`; `cancelKindOf` (`orderMenu.ts`) xếp vào `system`.
- [ ] **Bước 4:** `PayAttemptBlock` đặt trong `Total` (`OrderDetail.tsx` ~662), trên `LockedItems` (:715): Phương thức, mã chuyển khoản (nút Chép), số tiền, hạn, tình trạng; khi đã trả: giờ nhận, mã giao dịch, tài khoản người chuyển nếu có. Tab "Thanh toán" của chi tiết đơn (`LockedTabs`, :335) **vẫn khóa**.
- [ ] **Bước 5:** hai nút trong khối, theo quyền `order.update`: **Kiểm tra lại** (`recheckOrderPayment`), **Chuyển sang COD** (`switchOrderToCOD`, hộp hỏi lại). Lỗi `payment_provider_unavailable` → "Chưa hỏi được ngân hàng, thử lại sau"; `payment_just_received` → "Khách vừa chuyển khoản", tải lại đơn.
- [ ] **Bước 6:** `orderMenu.ts`: đơn đang chờ thì các mục đổi trạng thái, gửi hãng, in mang `why: "Chờ khách chuyển khoản"` (mờ, không bấm). Hủy đơn vẫn bấm được.
- [ ] **Bước 7:** `OrderForm.tsx` (`bankField`, :1012): gõ dưới `bankFloor` → đỏ dưới ô "Hệ thống đã ghi nhận 450.000đ chuyển khoản", không cho lưu. Ô Quẹt thẻ (:1334) giữ khóa.
- [ ] **Bước 8:** lịch trình: không sửa; kiểm dòng "Hệ thống" hiện đúng với dữ liệu giả không có `actor` (`timelineRules.ts:114`). Kiểm, commit, đánh ✅.

### Việc 3. Tạo link thanh toán trên đơn

**Tệp:** tạo `screens/payments/{PayLinkDialog.tsx,QrBox.tsx}`, `shared/qr.ts` (bọc `renderSVG`, chuyển chỗ dùng ở `shared/in/` sang đây); sửa `screens/don/{orderMenu.ts,StatusMenu.tsx,useOrderJobs.tsx,OrderDetail.tsx}`, `screens/payments/attemptRules.ts` và test.

- [ ] **Bước 1: test đỏ trước** thêm vào `attemptRules.ts`:
  - `linkAvailability(order, settings)`: đơn Mới, Chờ xác nhận, Đã xác nhận, chưa có vận đơn, còn tiền phải thu → bấm được; công tắc tắt → khóa kèm "Chưa bật ở Cài đặt → Thanh toán"; đã trả đủ, đã gửi hãng, đơn trả hàng → không hiện.
  - `countdown(expiresAt, …)`: "29:59", "00:05", "Hết hạn".
- [ ] **Bước 2:** `orderMenu.ts`: thêm `ActKey` `payLink`, điền `NEED` (`order.update`) và `TEXT`, thêm vào `entries()` theo trạng thái, **bỏ "Tạo link thanh toán" khỏi `LATER`**; `useOrderJobs.tsx` mở `PayLinkDialog`. `OrderDetail.tsx:715`: `LockedItems` chỉ còn "Sửa COD"; thêm nút Tạo link thanh toán thật.
- [ ] **Bước 3:** `PayLinkDialog` (`Popup`, cỡ `md`): tóm tắt đơn, số tiền (chỉ đọc), `QrBox` (SVG từ `qrPayload`, nền trắng, có chữ thay thế), ngân hàng, số tài khoản, nội dung chuyển khoản, link, nút Chép link, Tải ảnh QR (SVG sang PNG bằng `canvas`), đồng hồ (nhịp 1 giây, dừng khi đóng), tình trạng, nút Hủy link.
- [ ] **Bước 4:** popup đang mở và lượt `pending`: `refetchInterval` 5 giây trên `getOrderPaymentAttempt` (máy chủ giả không phát realtime; máy chủ thật có `order.changed` thì vẫn giữ nhịp này làm lưới đỡ). Sang `paid` → dấu xanh "Đã nhận 600.000đ", tắt đồng hồ. Hết hạn → nút Tạo lại.
- [ ] **Bước 5:** bấm hai lần không ra hai link (`useWriteAction`, lần hai trả link cũ). SePay lỗi → `PopupError` "Chưa tạo được link, thử lại". Kiểm, commit, đánh ✅.

### Việc 4. Màn Xác nhận thanh toán

**Tệp:** tạo `screens/payments/{TxnList.tsx,TxnFilters.tsx,txnRules.ts,txnRules.test.ts,TxnNavCount.tsx,route.test.tsx}`; sửa `screens/payments/route.tsx` (giữ dòng chuyển hướng ẩn đang có), `app/menu.ts` (:125), `app/menu.test.ts` (:89), `app/queryClient.ts` (`LIVE_TOPICS`), `shared/khung` (nhận `Export`).

- [ ] **Bước 1: test đỏ trước.**
  - `txnRules.ts`: `tabOf(params)`, `queryOf(params)` (tab, ngày, khoảng tiền, ID đơn, số tài khoản nằm trên URL; **chữ tìm nội dung và số tài khoản thì không**, vì là dữ liệu cá nhân); `confirmedByText(txn)` → "Hệ thống" hoặc tên; `rowTone(txn)`.
  - `menu.test.ts`: người **không** có `cash.payments.record` vẫn thấy các mục khóa còn lại của nhóm Đơn hàng. Cách làm: gỡ "Xác nhận thanh toán" khỏi `LOCKED.orders[0].items` (như "Yêu cầu về đơn hàng"), không để `groupsFor` thay chỗ.
  - `route.test.tsx`: đường dẫn, quyền, `order` không trùng (đang dùng 20, 23, 24, 25, 26, 40; lấy 27).
- [ ] **Bước 2:** đường dẫn `/don/xac-nhan-thanh-toan`, nhóm "Đơn hàng", quyền `cash.payments.record`, `badge: <TxnNavCount />` (số dòng Cần xử lý; khóa truy vấn bắt đầu bằng `bank_transaction.changed`, thêm chủ đề này vào `LIVE_TOPICS` để có nhịp 20 giây dự phòng).
- [ ] **Bước 3:** `ListTabs` bốn tab có số: Tất cả thanh toán, Chờ thanh toán, Đã thanh toán, Cần xử lý. Bộ lọc: Ngày tạo (`PeriodPicker`), Số tiền (từ, đến), Mã (nội dung) giao dịch (`SearchBox`), ID đơn hàng, Ngân hàng, Số tài khoản; Cửa hàng, Loại giao dịch là `LockedField`.
- [ ] **Bước 4:** bảng bằng `menuTable` + `useColumns("txn", …)` + `ColumnMenu`: ID đơn hàng (bấm mở `Peek`), Khách chuyển khoản, Mã giao dịch, Số tài khoản, Ngày giao dịch, Nội dung giao dịch (cột `flex`), Số tiền (canh phải, `tabular-nums`), Người xác nhận. Cột Cửa hàng nằm ở `later` của `ColumnMenu`. Điện thoại: thẻ. `ListPager`; còn `nextCursor` thì chưa phải hết.
- [ ] **Bước 5:** **Tải giao dịch** (popup chọn khoảng ngày, tối đa 31 ngày; xong báo "Thêm 3, đã có 9") và **Xuất dữ liệu** (`Export`, theo bộ lọc đang bật). Băng vàng đầu màn khi tài khoản mất kết nối (mẫu `HolderNote`, `reports/ledger/LedgerActions.tsx:18`), kèm link tới Cài đặt.
- [ ] **Bước 6:** ba hình riêng: đang tải (`TableLoading`), lỗi (`ErrorBlock`, 403 có câu riêng), rỗng (`EmptyBlock` + Xóa lọc). Kiểm, commit, đánh ✅.

### Việc 5. Tab Cần xử lý: tiền về lệch

**Tệp:** tạo `screens/payments/{ReviewActions.tsx,AttachDialog.tsx,ResolveDialog.tsx,reviewRules.ts,reviewRules.test.ts}`; sửa `TxnList.tsx`, `screens/don/OrderDetail.tsx`, `app/errors.ts` (`ERROR_MESSAGES`).

- [ ] **Bước 1: test đỏ trước** `reviewRules.ts` (đụng tiền và quyền nên có test):
  - `reasonText(reason)`: năm câu của cột Vì sao.
  - `actionsFor(txn, can)`: đúng bảng của plan module việc 5; thiếu `cash.payments.record` → rỗng; `state = resolved` → rỗng.
    - `order_cancelled` → Khôi phục đơn · Hoàn tiền khách
    - `underpaid` → Chờ khách chuyển thêm · Chuyển phần còn lại sang COD · Hoàn tiền khách và hủy đơn
    - `overpaid` → Xem khoản phải hoàn
    - `unmatched` → Gắn vào đơn · Đã hoàn tay · Không phải tiền đơn hàng
    - `order_shipped` → Hoàn tiền khách
  - `validateNote(resolution, note)`: `refunded_manually`, `not_order_money` bắt buộc 5 đến 300 ký tự.
  - `restoreErrorText(err)`: hết hàng → "Không đủ hàng: Áo X size M còn 0" (đọc danh sách món thiếu từ lỗi).
- [ ] **Bước 2:** cột **Vì sao** và `ReviewActions` chỉ hiện ở tab Cần xử lý. Mỗi nút một `Popup` có tóm tắt giao dịch, đơn liên quan, và câu "bấm xong thì chuyện gì xảy ra" (`DESIGN.md:120`).
- [ ] **Bước 3:** `AttachDialog`: gõ ID đơn hoặc SĐT (chữ gõ không lên URL), chọn đơn, thấy tổng đơn, đã trả, còn phải thu và kết quả sẽ ra (đủ, thiếu, thừa) trước khi bấm Gắn. Đơn đã trả đủ → chặn, ghi rõ đã trả bao nhiêu.
- [ ] **Bước 4:** Khôi phục đơn: câu báo đơn sẽ về **Đã xác nhận**; hết hàng → lỗi ngay trong popup, gợi ý Hoàn tiền khách. "Hoàn tiền khách" với giao dịch có đơn: mở khoản phải hoàn của đơn (`RefundDebt`), nhân viên ghi đã hoàn như hiện nay; hiện sẵn tài khoản người chuyển nếu có.
- [ ] **Bước 5:** 409 (người khác vừa xử lý) → `PopupReload`. Đang ghi → khóa mọi nút của hộp. Xử lý xong dòng rời tab, số trên tab và trên menu giảm.
- [ ] **Bước 6:** chi tiết đơn có giao dịch `review`: dòng nhỏ "Có tiền cần xử lý" trong `PayAttemptBlock`, bấm tới `/don/xac-nhan-thanh-toan?nhom=can-xu-ly&don=<mã>`. Mã lỗi mới của plan máy chủ thêm câu tiếng Việt vào `ERROR_MESSAGES`. Kiểm, commit, đánh ✅.

### Việc 6. Tự kiểm trọn luồng (Opus)

- [ ] Ở 1512, 768, 375, bằng `?as=chu`, `?as=giamdoc`, `?as=banhang`, `?as=thukho`: cài tài khoản (khóa sai, khóa đúng) → bật công tắc → đơn web đang chờ → giả lập tiền về → đơn sang tab Xác nhận → tạo link cho đơn nhân viên → hết hạn → tạo lại → mở Xác nhận thanh toán → xử lý đủ năm ca Cần xử lý.
- [ ] Mở từng popup, từng menu ra xem (không chỉ đọc tên component). Tên người chuyển dài, nội dung chuyển khoản dài, 0 dòng, hơn một trang, đang tải, lỗi mạng, 403.
- [ ] So lại từng mục với bảng "So từng mục với nguồn" của `docs/luong-nhanh/thanh-toan-truc-tuyen.md`: mục nào làm, mục nào khóa, không mục nào lặng lẽ biến mất.
- [ ] Gói ảnh ở `docs/plan/bang-chung/thanh-toan-truc-tuyen/` (`<việc>-<tên>-1512.png`, `-375.png`) và `README.md` có kết quả lệnh kiểm, mục "Chưa kiểm gì". Gửi chủ shop chốt giao diện.

### Việc 9. Nối API thật (Opus; nhánh và pull request riêng)

- [ ] Chờ TT-1 tới TT-8 đã gộp. Thay `pendingApi.ts` bằng client sinh từ `src/api`, xóa `pendingApi.ts` và phần giả không còn dùng; nhãn `awaiting_payment`, `paymentAttempt`, `paymentExpiresAt` đọc từ kiểu sinh.
- [ ] Mọi mã lỗi của TT-2 tới TT-8 có câu trong `ERROR_MESSAGES`. Lặp luồng của việc 6 trên bản dev với máy chủ thật.
- [ ] Nối SePay thật trên bản thử: chủ shop tự dán khóa. Chưa có thì ghi "chưa kiểm" và vẫn xong phần còn lại. Kiểm, commit, đánh ✅.
