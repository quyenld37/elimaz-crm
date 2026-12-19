# Task 722 — Lên đơn trong màn Đơn hàng

Kế hoạch: `docs/yeu-cau/2026-12-19-ke-hoach-buoc-4.md` (bước 4, module Đơn hàng: Lên đơn là phần cuối của 719); mẫu đã
chốt `console/src/khung1812/LenDon.tsx`. Chủ shop 20/12 giao điều phối duyệt giao diện thay ("giao diện m vẽ thì chốt
luôn"); điều phối: "Lên đơn mở trong màn Đơn hàng … tự chọn theo khuôn ListDetail … làm luôn". Loại việc (quy trình
mục 3): A, vùng tiền và đơn (chỉ màn hình: không đổi Go, OpenAPI, SQL), nên reviewer opus.

Form Lên đơn cũ (≈2.000 dòng trên bộ `src/ui` đã xóa ở Task 719) viết lại trên khung mới, mở ở khung phải của màn
Đơn (`/don?mo=moi`, `NEW_ID` của `ListDetail`). Luật tính và dựng yêu cầu giữ nguyên (`orderRules.ts`, `pricing.ts`
không đổi, đã có test).

## Ảnh hưởng

- Ký hiệu Go xuất ra ngoài sẽ đổi (LSP findReferences): không có.
- Gói phụ thuộc ngược (go list): không áp dụng: không đổi Go.
- Operation OpenAPI bị chạm, oasdiff: không đổi hợp đồng. Màn gọi (như form cũ): `createOrder` (POST, Idempotency-Key
  qua `useWriteAction`, giữ khóa khi tự gửi lại và khi bấm "Gửi lại"), `listCustomers`, `getCustomer`,
  `listAdminUnits`, `searchVariants`, `listWarehouses`, `listBalances`, `checkCoupon`, `checkOrderDuplicates`,
  `listTrafficSources`, `getOrderSettings`, `getMe`.
- Chỗ dùng trên màn hình:
  - `screens/len-don/` mới: `NewOrder.tsx` (form, `NewOrderPane` đọc `?khach=`, `NewOrderRedirect`),
    `CustomerBlock.tsx`, `AddressBlock.tsx`, `ProductsBlock.tsx`, `TotalsBlock.tsx`, `SearchPick.tsx` (ô gõ-tìm-chọn
    trên Combobox của shadcn); bỏ `useCombo.ts` (không còn ai dùng).
  - `len-don/route.tsx`: `/don/moi` (nút "Lên đơn" ở hồ sơ khách, đường cũ) chuyển sang `/don?mo=moi(&khach=…)`;
    đường, quyền, thứ tự không đổi (route.test giữ nguyên).
  - `don/OrderList.tsx`: nút "Lên đơn" mở form ở khung phải thay vì sang trang; `ListDetail` nhận `create` khi có
    quyền `order.create` (không ở chế độ chỉ đóng gói). Hỏi trước khi đóng form đã gõ (`dirty` của ListDetail).
  - `qa/manThat.ts`: ca module `len-don` (`form`, `form-kho`, `form-day` chọn khách và sản phẩm, `form-khong-quyen`).
- Đợt sửa sau khi điều phối xem trên 5163 và lượt do-vo 50515864554 (20/12):
  - `shared/khung/cells.tsx` `TagLine`: key theo vị trí (nhãn trùng chữ làm React báo hơn 450 lỗi "same key").
  - `NewOrder.tsx`: tiêu đề "Lên đơn" là h2 như khung chi tiết đơn (PageHeader ẩn tên trên điện thoại); gợi ý ô khách
    rút còn "Đuôi SĐT, tên hoặc mã KH (F2)" (390 bị cắt); địa chỉ đã lưu do form tự điền không tính là "có thay đổi"
    (reviewer).
  - `don/OrderList.tsx`: chưa tải xong quyền thì khung phải hiện `LoadingLines` ngay, không để bảng chiếm chỗ rồi nhảy.
  - `shared/khung/dialogs.tsx`: `form` của FormDialog và thân hộp lớn có `min-w-0` (hộp Nhận hàng trả tràn 455px ở
    390 vì mã SKU dài không ngắt; mọi hộp dùng chung đều được).
  - `qa/do-vo.ts`: `console.error` của trang tính là lỗi JS (trừ "Failed to load resource" do API giả cố ý trả lỗi),
    mỗi câu ghi một lần mỗi ca; ca sập ghi vào mục "Ca sập" (làm đỏ) rồi chạy tiếp ca sau.
  - `ProductsBlock.tsx`: mã SKU dài cắt "…" trong ô Sản phẩm (do-vo 50519556627: ở 1920 mã đè nút "Bớt 1").
  - `qa/manThat.ts` `dialogOf`: nút bị khóa ở đơn đầu thì sang đơn sau ("Dòng sau"), tối đa 10 đơn.
- Câu sqlc, bảng, pha migration: không có.
- Test sẽ chạy: `npx vitest run src/screens/len-don src/screens/don`, toàn bộ `npm test`, `npx tsc --noEmit`,
  `npx eslint .`, `prettier --check`; máy dò vỡ trên GitHub (commit tạm `ci/mau-1812`); `ci-task.sh`.

## Phần 2 (722b): sau do-vo 50520459978 và bản rà bảo mật tự động

Phần 1 đã commit (ad477c56, ci-task xanh run 50521684562). Phần này:
- `qa/fakeApi.ts`:
  - Ở hồ sơ `tron`, mã (`code`, `sku`) thêm số dòng ở đầu. Chữ khó lặp lại mỗi 5 dòng làm mã trùng nhau. Màn dùng mã
    làm key (tỉnh, xã, gợi ý), nên React báo "same key"; dữ liệu thật thì mã không trùng.
  - `currentShipmentId` bỏ ở dòng chẵn, và chi tiết đơn (dòng 0) chưa gửi hãng.
  - id: mỗi operation đếm từ một khoảng riêng (2^20 id). Trước đây mọi câu trả lời đều đếm từ 1, nên màn ghép danh sách
    từ hai đường (hồ sơ `thuong`, chi tiết đơn) có key uuid trùng. Test: `id không trùng giữa hai đường…` (`qa/fakeApi.test.ts`), đỏ khi id đếm từ 0 như cũ, xanh sau khi sửa.
  - `prepaid*` luôn 0, như phần lớn đơn thu hộ. Trước đây bằng tổng đơn nên đơn nào cũng "đã thu đủ".
- `qa/manThat.ts`: ca `don-hop-thu` dùng hồ sơ `kho`. Ở `tron`, tổng đơn của dòng 0 là 0 nên không ghi phiếu thu được.
- `len-don/ProductsBlock.tsx`: chọn bảng hay thẻ theo bề ngang của khối (`@container`, bảng từ `@3xl` 768px), không
  theo màn. Ở 1280, cột danh sách và khối Tổng chiếm chỗ, bảng bóp tên sản phẩm còn 8px.
- `len-don/AddressBlock.tsx`: cảnh báo SĐT thuộc hồ sơ khác và ô "Số này là của khách" hiện cả khi chọn địa chỉ đã
  lưu (bản rà bảo mật tự động báo; form cũ cũng vậy).
  - Ca lỗi: khách có sẵn chưa có SĐT mà có địa chỉ đã lưu. Ô bị ẩn nhưng cờ bật sẵn, nên đơn gắn số của địa chỉ vào
    hồ sơ mà nhân viên không thấy.
  - Test: `khách chưa có SĐT, chọn địa chỉ đã lưu…`. Đỏ trên code ad477c56, xanh sau khi sửa.

## Phần 3 (722c): key trùng ở chi tiết đơn (do-vo 50523358242)

Phần 2 đã commit: 3aec8865. Trên lượt do-vo đó: 0 lỗi bố cục, 0 ca sập, 5 lỗi JS mỗi máy. Cả 5 là key trùng ở khung
chi tiết đơn, thấy ở các ca don-mo, don-mo-kho, don-hop-thu, don-hop-mien.

- **Nguồn lỗi.** Khung chi tiết gọi `GET /returns/{returnId}` một lần cho mỗi phiếu trả. Id của API giả chỉ phụ thuộc
  operation, nên phiếu nào cũng ra cùng một bộ id, ghép lại thì trùng key.
- **Sửa ở `qa/fakeApi.ts`.** Khoảng id lấy theo mã băm 20 bit của `method + pathname`. Cùng đường thì id vẫn ổn định,
  khác tham số trong đường thì id khác nhau.
  - Test: `id không trùng giữa hai đường…`, thêm ca hai phiếu trả.
  - Kết quả: đỏ trên 3aec8865, xanh sau khi sửa.
- **Sửa ở `qa/do-vo.ts`.** Máy dò vỡ điền tham số của `console.error` vào khuôn `%s`, nên báo cáo ghi được giá trị key
  trùng.
- **Thử trên 5163.** Mở chi tiết đơn dòng đầu: console không có lỗi.
- **Sửa ở `do-vo.ts` (ghi chú của reviewer).** Nếu trang đóng trước khi đọc được tham số thì ghi chữ gốc, không ghi "?".
- **Sửa ở `shared/khung/form.tsx` (điều phối chuyển, Thợ B tìm ra).** Tên và dòng phụ của FormBar dùng `OneLine` thay cho
  `truncate`. Tên dài bị cắt thì có `data-cat-chu` và bấm vào xem được đủ. Trước đây do-vo báo `cat-chu-an` ở
  products-sp-mo và sp-bai-viet.
  - Không thêm test: hành vi cắt chữ của `OneLine` đã có test ở `cells.test.tsx`.

## Tái dùng

- Đã kiểm trong danh mục dùng chung và tìm theo tên, theo việc: `shared/khung` (`ListDetail`, `NEW_ID`,
  `useOpenParam`, `Section`, `Code`, `Phone`, `Clamp`, `TagLine`, `Money`, `LoadingLines`), `app/idempotency`
  (`useWriteAction`), `don/orderData.ts` (`usePerms`, `useSources`, `useOrderSettings`, `ORDER_TOPIC`), shadcn
  `Combobox`, `Select`, `Switch`, `Alert`, `Table`, `InputGroup`, `DropdownMenu`.
- jscpd: 8 dòng liệt kê nguồn đơn (`SelectItem` theo `sources`) giống ô lọc Nguồn đơn ở `don/OrderList.tsx`. Giữ
  riêng: ô lọc có "Mọi nguồn" và lọc danh sách, ô của form là trường nhập (chỉ nguồn đang dùng, tên dài xuống dòng);
  khác lý do thay đổi.
- Dùng lại / viết mới vì: luật (`orderRules.ts`, `pricing.ts`) và bộ giả lập API của test cũ (`orderTestkit.tsx`, chuyển
  từ `OrderForm.test.tsx` cũ) dùng lại nguyên. `SearchPick` viết mới vì ba ô (khách, sản phẩm, xã/phường) cùng một kiểu
  gõ-tìm-chọn trên máy chủ, Combobox của shadcn không có sẵn cách "chọn xong thì ô trống để tìm tiếp"; không đưa vào
  `shared/khung` khi chưa có màn thứ hai cần.

## Soát thiết kế

5.1–5.10: không áp dụng: không chạm module Go, dữ liệu, transaction, API, quyền máy chủ; màn chỉ vẽ hành vi máy chủ
đã có (lỗi out_of_stock, coupon_rejected, 403 kho, 503 gửi lại cùng khóa).
5.11: không thêm thư viện (Combobox là `@base-ui/react` đã có qua shadcn).
5.12: form ở thư mục màn `len-don` như trước; cách cũ (trang `/don/moi` riêng) bỏ, chỉ còn chuyển hướng cho liên kết cũ.
6.1–6.13: không áp dụng phía máy chủ. Phía màn: một lần ghi đang chạy thì khóa ba nút lưu; gửi lại dùng đúng thân và
khóa cũ; tạo xong thì form trống, đơn sau khóa mới (có test).

## Bằng chứng

Lệnh chung: `cd console && npx vitest run src/screens/len-don src/screens/don` → `Test Files 15 passed, Tests 369 passed`
(cộng 2 ca khung phải: `Tests 3 passed` khi lọc `-t "khung phải"`).

| Tiêu chí | Test (`len-don/NewOrder.test.tsx`) | Lệnh | Kết quả |
|---|---|---|---|
| Gõ đuôi SĐT, SĐT che giữa, ↓ Enter chọn khách | `gõ "5678" ở ô khách…` | vitest như trên | qua |
| Dưới 4 số không gọi API | `dưới 4 số…` | như trên | qua |
| F2 / F3, Enter ô số sang ô kế, Ctrl+S / Ctrl+Enter | nhóm "bàn phím (HV03)" | như trên | qua |
| Nút mờ kèm lý do; dirty chỉ khi đã gõ | `0 dòng, chưa khách…`, `chọn khách là có thay đổi…`, `khách truyền sẵn…` | như trên | qua |
| Số có thể bán, hết hàng / chưa biết khi còn trang sau | `gợi ý sản phẩm…`, `biến thể không có dòng số dư…` | như trên | qua |
| Tổng tiền 1.160.000, mã kiểm trên tạm tính sau giảm | `tổng tính trước…` | như trên | qua |
| Mã bị từ chối (check và 422) | `checkCoupon từ chối…`, `422 coupon_rejected…`, `Ctrl+Enter ngay trong ô mã…` | như trên | qua |
| SĐT hồ sơ khác, A-01, A-05 | `SĐT người nhận thuộc hồ sơ khác…`, hai ca A-01, ca A-05 | như trên | qua |
| Giảm tay vượt ngưỡng | `giảm tay vượt ngưỡng…` | như trên | qua |
| Kiểm trùng, mở đơn cũ ở tab mới | `kiểm trùng khi đã có khách và dòng…` | như trên | qua |
| 503 tự gửi lại cùng khóa; Gửi lại cùng khóa; đơn sau khóa mới | `503 hai lần rồi 201…`, `hết lượt gửi lại…` | như trên | qua |
| 409 tô dòng, 403 kho | `409 out_of_stock…`, `403 forbidden…` | như trên | qua |
| Chờ duyệt, Mở đơn ở khung phải, cảnh báo sau tạo, Lưu nháp | `đơn chờ duyệt…`, `cảnh báo sau khi tạo…` | như trên | qua |
| Giao tới (D14) | nhóm "Giao tới (D14)" | như trên | qua |
| `/don/moi?khach=` chuyển hướng, chọn sẵn khách; mã không có | nhóm "mở form ở khung phải" | như trên | qua |
| Tự điền địa chỉ đã lưu không làm "có thay đổi"; gõ thì có | `khách truyền sẵn (initialCustomer)…` (chờ ô Giao tới điền xong) | `npx vitest run src/screens/len-don src/screens/don src/shared qa` | `Test Files 32 passed, Tests 499 passed` |
| Không còn lỗi key trùng; tiêu đề, gợi ý ở 390; hộp Nhận hàng trả không tràn | xem tay trên 5163 (375): console sạch sau khi tải lại; hộp `scrollWidth 343 = clientWidth 343` | trình duyệt | qua |
| Cổng của task | toàn bộ | `ci-task.sh` | `CI-TASK XANH`, run 50521684562 |
| Bố cục 1512 / 1280 / 390 không tràn | ca `len-don`, `don-hop-*` của máy dò vỡ | workflow do-vo (commit tạm 39c58429, run 50520459978) | ĐỎ: còn key trùng (dữ liệu giả), dòng sản phẩm bóp ở 1280, "Ghi phiếu thu" khóa ở mọi đơn; sửa ở commit sau (722b) |
| 722b: lỗi bố cục, ca sập | toàn bộ máy dò vỡ | do-vo trên ab6eb795, run 50523358242 | 0 lỗi bố cục, 0 ca sập, 5 lỗi JS mỗi máy (key trùng ở chi tiết đơn, sửa ở 722c) |
| 722b: cổng | toàn bộ | `ci-task.sh` | `CI-TASK XANH`, run 50523548735 |
| 722c: hết key trùng, FormBar cắt chữ có data-cat-chu | toàn bộ máy dò vỡ, 4 máy | do-vo trên 7e7dcd05, run 50524894270; mau-giao-dien run 50524894239 | XANH: 0 lỗi, 0 ca sập, 0 lỗi JS; mau-giao-dien XANH |
| 722c: cổng | toàn bộ | `ci-task.sh` | `CI-TASK XANH`, run 50524887208 |

## Test bị xóa hoặc tắt

Các tệp test dưới đây bị xóa ở Task 719b (bỏ màn cũ trên bộ `src/ui`), cùng nhánh `ui/don-1812`, lý do đã ghi ở
`docs/tasks/task-719.md`; chép lại vì test-guard đọc tệp task đang chạy. Task 722 không xóa thêm tệp test nào.

719b (222 tệp test, đọc lại bằng `git show 41cddb47:console/<đường>`). Trong đó 30 tệp là test nghiệp vụ (luật, tính
tiền, hook) nằm cạnh màn cũ, task làm lại module nên lấy lại khi dùng lại luật đó: `birthday-gifts/birthdayRules.test.ts`, `cai-dat-don/settingsRules.test.ts`, `carriers/carrierRules.test.ts`, `carriers/exampleFor.test.ts`, `cod/codRules.test.ts`, `feedback/feedbackRules.test.ts`, `flash-sales/flashRules.test.ts`, `inbox/conversation/conversationRules.test.ts`, `inventory/WarehouseSelect.test.ts`, `inventory/m7.css.test.ts`, `inventory/stocktakeRules.test.ts`, `inventory/useBarcodeScan.test.ts`, `jobs/jobsRules.test.ts`, `khach/customerRules.test.ts`, `live/useLiveComments.test.ts`, `ma-giam-gia/couponRules.test.ts`, `order-requests/requestRules.test.ts`, `payments/paymentRules.test.ts`, `products/productRules.test.ts`, `reports/cover.test.ts`, `roles/roleRules.test.ts`, `service-keys/serviceKeyRules.test.ts`, `shipping/SendForm.test.ts`, `shipping/shipmentRules.test.ts`, `warehouse/warehouseRules.test.ts`, `web-banners/ProductPicker.test.ts`, `web-banners/listEditor.test.ts`, `web-campaigns/campaignRules.test.ts`, `web-carriers/webCarrierRules.test.ts`, `web-looks/lookRules.test.ts`.
  - `console/e2e/cai-dat-don.spec.ts`, `console/e2e/carriers.spec.ts`, `console/e2e/cod.spec.ts`, `console/e2e/don.spec.ts`, `console/e2e/errors.spec.ts`, `console/e2e/health.spec.ts`, `console/e2e/hoi-thoai.spec.ts`, `console/e2e/imports.spec.ts`, `console/e2e/inbox.spec.ts`, `console/e2e/inventory.spec.ts`, `console/e2e/khach.spec.ts`, `console/e2e/len-don.spec.ts`, `console/e2e/lost-files.spec.ts`, `console/e2e/ma-giam-gia.spec.ts`, `console/e2e/mo-so-hang-hoan.phone.spec.ts`, `console/e2e/order-requests.spec.ts`, `console/e2e/product-article.spec.ts`, `console/e2e/product-edit.spec.ts`, `console/e2e/product-images.spec.ts`, `console/e2e/products.spec.ts`, `console/e2e/roles.spec.ts`, `console/e2e/staff.spec.ts`, `console/e2e/stock-documents.spec.ts`, `console/e2e/stocktake.phone.spec.ts`, `console/e2e/suppliers.spec.ts`, `console/e2e/van-chuyen-sau-gui.spec.ts`, `console/e2e/van-chuyen.spec.ts`, `console/e2e/warehouse.spec.ts`, `console/e2e/web-looks.spec.ts`
  - `console/qa/testCu.test.ts`
  - `console/src/screens/audit/AuditLog.test.tsx`
  - `console/src/screens/auto-dispatch/AutoDispatchPage.test.tsx`, `console/src/screens/auto-dispatch/BreakerCard.test.tsx`, `console/src/screens/auto-dispatch/ShadowReport.test.tsx`
  - `console/src/screens/birthday-gifts/BatchList.test.tsx`, `console/src/screens/birthday-gifts/BirthdayGifts.test.tsx`, `console/src/screens/birthday-gifts/CustomersTab.test.tsx`, `console/src/screens/birthday-gifts/SettingsTab.test.tsx`, `console/src/screens/birthday-gifts/birthdayRules.test.ts`
  - `console/src/screens/bo-component/ComponentGallery.test.tsx`
  - `console/src/screens/cai-dat-don/OrderSettings.test.tsx`, `console/src/screens/cai-dat-don/settingsRules.test.ts`
  - `console/src/screens/carriers/CarrierAccountDetail.test.tsx`, `console/src/screens/carriers/CarrierAccountsPage.test.tsx`, `console/src/screens/carriers/FulfillmentSettingsPage.test.tsx`, `console/src/screens/carriers/carrierRules.test.ts`, `console/src/screens/carriers/exampleFor.test.ts`
  - `console/src/screens/cod/ImportDialog.test.tsx`, `console/src/screens/cod/ListsPage.test.tsx`, `console/src/screens/cod/StatementDetailPage.test.tsx`, `console/src/screens/cod/StatementsPage.test.tsx`, `console/src/screens/cod/codRules.test.ts`
  - `console/src/screens/ctv/ActionDialog.test.tsx`, `console/src/screens/ctv/CtvList.test.tsx`, `console/src/screens/ctv/CtvProfile.test.tsx`, `console/src/screens/ctv/LedgerPage.test.tsx`, `console/src/screens/ctv/PayoutRuns.test.tsx`, `console/src/screens/ctv/ProfileInList.test.tsx`, `console/src/screens/ctv/ReportPage.test.tsx`, `console/src/screens/ctv/SettingsPage.test.tsx`
  - `console/src/screens/dispatch-review/DispatchReviewPage.test.tsx`
  - `console/src/screens/don/DuplicatePairs.test.tsx`, `console/src/screens/don/OrderDetail.test.tsx`, `console/src/screens/don/OrderList.test.tsx`, `console/src/screens/don/OrderWork.test.tsx`, `console/src/screens/don/ReturnDialog.test.tsx`
  - `console/src/screens/errors/ErrorsPage.test.tsx`
  - `console/src/screens/feedback/FeedbackList.test.tsx`, `console/src/screens/feedback/feedback640.test.tsx`, `console/src/screens/feedback/feedbackRules.test.ts`
  - `console/src/screens/flash-sales/FlashSaleEditor.test.tsx`, `console/src/screens/flash-sales/FlashSaleList.test.tsx`, `console/src/screens/flash-sales/flashRules.test.ts`
  - `console/src/screens/health/route.test.tsx`
  - `console/src/screens/imports/ImportPage.test.tsx`
  - `console/src/screens/inbox/ConversationList.test.tsx`, `console/src/screens/inbox/FollowUps.test.tsx`, `console/src/screens/inbox/InboxPage.test.tsx`, `console/src/screens/inbox/conversation/AssigneePill.test.tsx`, `console/src/screens/inbox/conversation/AttachmentView.test.tsx`, `console/src/screens/inbox/conversation/CommentActions.test.tsx`, `console/src/screens/inbox/conversation/Composer.test.tsx`, `console/src/screens/inbox/conversation/ConversationView.test.tsx`, `console/src/screens/inbox/conversation/MessageBubble.test.tsx`, `console/src/screens/inbox/conversation/PostCard.test.tsx`, `console/src/screens/inbox/conversation/PresenceBar.test.tsx`, `console/src/screens/inbox/conversation/SendStatus.test.tsx`, `console/src/screens/inbox/conversation/TagBar.test.tsx`, `console/src/screens/inbox/conversation/conversationRules.test.ts`, `console/src/screens/inbox/platform.test.tsx`, `console/src/screens/inbox/side-panel/CallResultDialog.test.tsx`, `console/src/screens/inbox/side-panel/CustomerCard.test.tsx`, `console/src/screens/inbox/side-panel/OrderPanel.test.tsx`, `console/src/screens/inbox/side-panel/SidePanel.test.tsx`
  - `console/src/screens/inventory/Balances.test.tsx`, `console/src/screens/inventory/DocumentEdit.test.tsx`, `console/src/screens/inventory/DocumentList.test.tsx`, `console/src/screens/inventory/Stocktake.test.tsx`, `console/src/screens/inventory/SupplierPicker.test.tsx`, `console/src/screens/inventory/Suppliers.test.tsx`, `console/src/screens/inventory/WarehouseSelect.test.ts`, `console/src/screens/inventory/legacy/LegacyReturn.test.tsx`, `console/src/screens/inventory/m7.css.test.ts`, `console/src/screens/inventory/opening/CountImport.test.tsx`, `console/src/screens/inventory/opening/OpeningStocktakePage.test.tsx`, `console/src/screens/inventory/stocktakeRules.test.ts`, `console/src/screens/inventory/useBarcodeScan.test.ts`
  - `console/src/screens/jobs/JobsPage.test.tsx`, `console/src/screens/jobs/jobsRules.test.ts`
  - `console/src/screens/kenh/AutomationForms.test.tsx`, `console/src/screens/kenh/ChannelsPage.test.tsx`, `console/src/screens/kenh/FacebookCallback.test.tsx`, `console/src/screens/kenh/SystemTokenForm.test.tsx`, `console/src/screens/kenh/TemplatesPage.test.tsx`
  - `console/src/screens/khach/CustomerList.test.tsx`, `console/src/screens/khach/CustomerProfile.test.tsx`, `console/src/screens/khach/ImportDialog.test.tsx`, `console/src/screens/khach/MergeView.test.tsx`, `console/src/screens/khach/ProfileFeedback.test.tsx`, `console/src/screens/khach/ProfileInList.test.tsx`, `console/src/screens/khach/TagRuleEditor.test.tsx`, `console/src/screens/khach/customerRules.test.ts`, `console/src/screens/khach/khach640.test.tsx`
  - `console/src/screens/len-don/OrderForm.test.tsx`, `console/src/screens/len-don/OrderPage.test.tsx`
  - `console/src/screens/live/ClaimPanel.test.tsx`, `console/src/screens/live/LiveCommentList.test.tsx`, `console/src/screens/live/PendingDraftsPage.test.tsx`, `console/src/screens/live/useLiveComments.test.ts`
  - `console/src/screens/ma-giam-gia/CouponDetail.test.tsx`, `console/src/screens/ma-giam-gia/CouponList.test.tsx`, `console/src/screens/ma-giam-gia/couponRules.test.ts`
  - `console/src/screens/ops-lists/CallbackHistory.test.tsx`, `console/src/screens/ops-lists/CallbacksPage.test.tsx`, `console/src/screens/ops-lists/OtherLists.test.tsx`
  - `console/src/screens/order-requests/DetailInList.test.tsx`, `console/src/screens/order-requests/RequestDetail.test.tsx`, `console/src/screens/order-requests/RequestList.test.tsx`, `console/src/screens/order-requests/requestRules.test.ts`
  - `console/src/screens/payments/CodAdjustmentDialog.test.tsx`, `console/src/screens/payments/OrderRefundsCard.test.tsx`, `console/src/screens/payments/PaymentsBox.test.tsx`, `console/src/screens/payments/RefundObligationsPage.test.tsx`, `console/src/screens/payments/paymentRules.test.ts`
  - `console/src/screens/products/ArticleEditor.test.tsx`, `console/src/screens/products/ImageManager.test.tsx`, `console/src/screens/products/ProductEdit.test.tsx`, `console/src/screens/products/ProductList.test.tsx`, `console/src/screens/products/VariantGrid.test.tsx`, `console/src/screens/products/productRules.test.ts`
  - `console/src/screens/reports/BestSellers.test.tsx`, `console/src/screens/reports/CarriersReport.test.tsx`, `console/src/screens/reports/Dashboard.test.tsx`, `console/src/screens/reports/DashboardCharts.test.tsx`, `console/src/screens/reports/DiscountsReport.test.tsx`, `console/src/screens/reports/DrilldownPanel.test.tsx`, `console/src/screens/reports/MovementsReport.test.tsx`, `console/src/screens/reports/OrdersReport.test.tsx`, `console/src/screens/reports/OrdersSummary.test.tsx`, `console/src/screens/reports/PeriodPicker.test.tsx`, `console/src/screens/reports/ProductsExportButton.test.tsx`, `console/src/screens/reports/ReportBanners.test.tsx`, `console/src/screens/reports/RunsPage.test.tsx`, `console/src/screens/reports/StockReport.test.tsx`, `console/src/screens/reports/cover.test.ts`
  - `console/src/screens/returns/CorrectionDialog.test.tsx`
  - `console/src/screens/roles/roleRules.test.ts`
  - `console/src/screens/service-keys/ServiceKeys.test.tsx`, `console/src/screens/service-keys/serviceKeyRules.test.ts`
  - `console/src/screens/shipping/AddressFeePreview.test.tsx`, `console/src/screens/shipping/SendForm.test.ts`, `console/src/screens/shipping/ShipmentCard.test.tsx`, `console/src/screens/shipping/ShippingPanel.test.tsx`, `console/src/screens/shipping/shipmentRules.test.ts`
  - `console/src/screens/warehouse/LabelBatchDialog.test.tsx`, `console/src/screens/warehouse/PickingListPrint.test.tsx`, `console/src/screens/warehouse/ReturnReceiptPage.test.tsx`, `console/src/screens/warehouse/ShipmentsToPackPage.test.tsx`, `console/src/screens/warehouse/warehouseRules.test.ts`
  - `console/src/screens/web-banners/BannerEditor.test.tsx`, `console/src/screens/web-banners/ProductPicker.test.ts`, `console/src/screens/web-banners/listEditor.test.ts`
  - `console/src/screens/web-campaigns/CampaignEditor.test.tsx`, `console/src/screens/web-campaigns/CampaignList.test.tsx`, `console/src/screens/web-campaigns/campaignRules.test.ts`
  - `console/src/screens/web-carriers/WebCarriers.test.tsx`, `console/src/screens/web-carriers/webCarrierRules.test.ts`
  - `console/src/screens/web-intake/WebIntake.test.tsx`
  - `console/src/screens/web-looks/LookEditor.test.tsx`, `console/src/screens/web-looks/lookRules.test.ts`
  - `console/src/ui/ActionMenu.test.tsx`, `console/src/ui/BulkResult.test.tsx`, `console/src/ui/Button.test.tsx`, `console/src/ui/Calendar.test.tsx`, `console/src/ui/Choice.test.tsx`, `console/src/ui/Combobox.test.tsx`, `console/src/ui/DataTable.test.tsx`, `console/src/ui/DateFields.test.tsx`, `console/src/ui/DateInput.test.ts`, `console/src/ui/Dialog.test.tsx`, `console/src/ui/Display.test.tsx`, `console/src/ui/Fields.test.tsx`, `console/src/ui/FileDrop.test.tsx`, `console/src/ui/Form.test.tsx`, `console/src/ui/FormDialog.test.tsx`, `console/src/ui/Guide.test.tsx`, `console/src/ui/Input.test.tsx`, `console/src/ui/Layout.test.tsx`, `console/src/ui/Notice.test.tsx`, `console/src/ui/PageState.test.tsx`, `console/src/ui/SaveBar.test.tsx`, `console/src/ui/Stack.test.tsx`, `console/src/ui/WorkPanel.test.tsx`, `console/src/ui/cn.test.ts`, `console/src/ui/deletedStatus.test.ts`, `console/src/ui/dialogHost.test.tsx`, `console/src/ui/fieldFormat.test.ts`, `console/src/ui/statusTone.test.ts`, `console/src/ui/toast.test.tsx`, `console/src/ui/useConflict.test.tsx`, `console/src/ui/useLongPress.test.tsx`, `console/src/ui/useUnsavedGuard.test.tsx`
- Sửa, không xóa: `shell/Layout.test.tsx` (bỏ 2 ca mục lục Cài đặt cũ; ca ⌘K theo hộp tìm mới; ca không có quyền đọc
  chữ thay vì heading; ca lề `.main` đổi thành không còn lề), `shell/settings.test.tsx` (bỏ 4 ca mục lục Cài đặt cũ),
  `shell/SearchPalette.test.tsx` (viết lại theo Command: 13 ca, thêm "chưa gõ → Đi tới màn", "ngừng gõ 0,3 giây tự
  tìm"), `src/lint-guard.test.ts` (bỏ 3 ca soát `src/ui` và CSS cũ), `screens/don/labels.test.ts` (bỏ kiểm `tone`),
  `screens/ops-lists/route.test.tsx` (chưa có số đếm).


- `shell/Layout.test.tsx` viết lại cho vỏ mới: bỏ các ca của vỏ cũ không còn (mục mở xuống của menu trái, ☰ và menu
  trượt, nút tài khoản trên điện thoại, đường dẫn `.top-trail` ở thanh trên); thay bằng ca hàng tab con, tấm "Thêm" (mở,
  đi tới màn, Esc trả focus), ảnh tài khoản, màn `khung: true`. `settings.test.tsx`: số trên mục Cài đặt và góc tài
  khoản đọc theo vỏ mới (aria-label thay lớp `.nav-n`, `.side-user`). `ui/Layout.test.tsx`: ca "ô #top-crumb đưa đường
  dẫn lên thanh trên" thay bằng ca đường dẫn trong trang (vỏ mới không có ô đó).
- `console/qa/so-anh.spec.ts`: `test.skip` khi một ca chưa có ảnh chuẩn chủ shop OK. Không do task này thêm: có từ
  Task 718 (commit 269e2ad8 trên nhánh gốc `ui/khung-1812`, chưa gộp vào main, lý do ghi ở `docs/tasks/task-718.md`
  mục này); test-guard so với điểm tách của main nên báo lại ở đây.

Phần của Task 722:

- `OrderForm.test.tsx`, `OrderPage.test.tsx` cũ đã mất cùng form cũ ở Task 719; ca của chúng chuyển vào
  `NewOrder.test.tsx`, trừ ca chế độ sửa đơn và ca hội thoại M4 (form mới không có hai phần đó, xem dưới).
- Ca A-05 cũ dùng số `0987 654 321` (đã thuộc hồ sơ KH001877) mà vẫn mong thấy ô "Số này là của khách": chỉ qua nhờ chạy
  nhanh hơn lượt tra chủ số. Ca mới dùng số chưa ai giữ; luật màn giữ nguyên (số đã có chủ thì không có ô đó).

## Khác kế hoạch

- Lên đơn mở ở khung phải của màn Đơn (`?mo=moi`), không còn trang `/don/moi` (điều phối 20/12).
- Chưa làm, để sau: sửa đơn trong form (form cũ có chế độ sửa; màn Đơn hiện sửa ở chi tiết đơn), props hội thoại M4,
  đổi biến thể ngay trên dòng như mẫu, nhãn rủi ro giao hàng (DeliveryStatsBadge) ở thẻ khách. `?khach=` ở lại trên
  đường sau khi tạo đơn. Ô xã/phường chỉ hiện danh sách khi đã gõ (form cũ hiện ngay khi bấm vào ô).
- Trang trắng 1–2 giây lần đầu mở (điều phối thấy ở 1512): đo lại trên 5163, lượt tải ấm xong yêu cầu API cuối ở
  ~0,3 s; lần đầu chậm là Vite dev biên dịch lần đầu, và vỏ app chờ `/me` (mọi màn như nhau), không phải form chờ truy
  vấn. Đã sửa phần của màn: khung phải hiện ngay khi chưa biết quyền.

## Việc phát hiện thêm

- (Reviewer 722b, có từ form cũ.) Trường hợp: khách có sẵn chưa có SĐT, số người nhận lại thuộc hồ sơ khác. Ô "Số này là
  của khách" bị ẩn và cảnh báo nói số sẽ không gắn vào hồ sơ. Nhưng `buildRequest` (orderRules.ts) vẫn gửi
  `phoneIsCustomers: true`, vì cờ mặc định bật, và máy chủ lấy số người nhận cho khách (`create_m2.go:326`).
  Việc cần làm:
  - Kiểm máy chủ làm gì khi số đã có chủ.
  - Không gửi cờ khi `other` có giá trị.
- (Reviewer 722b, có từ trước.) Ở bố cục bảng, bấm Enter ở ô "Giảm dòng" của dòng cuối thì con trỏ nhảy vào ô của danh
  sách thẻ đang ẩn, nên đứng yên.

- `SearchPick`: Combobox của Base UI tự xóa chữ khi đóng danh sách mà không chọn (`input-clear`); nếu nhận lý do này
  thì bấm vào ô xã/phường rồi rời ô sẽ xóa xã/phường đã chọn. Màn chỉ nhận chữ người dùng gõ (`input-change`).

## Reviewer

Phần 2 (722b), opus, 3 lượt:
- Lượt 1: soát trước khi thêm phần id theo đường.
- Lượt 2: CẦN SỬA. Regex của test id không khớp uuid, nên test qua cả trên code cũ; đã sửa.
- Lượt 3: ĐẠT, cho toàn bộ phần đã stage.
- ci-task XANH, run 50523548735.

Phần 3 (722c), Sonnet: lượt 1 ĐẠT cho phần qa; lượt 2, gồm cả form.tsx và do-vo.ts: ĐẠT.


Lượt 1 (opus, phần đã stage trước đợt sửa): CẦN SỬA, một phát hiện: địa chỉ đã lưu do form tự điền làm form báo "có
thay đổi" (ListDetail hỏi Bỏ / Ở lại dù chưa gõ gì). Đã sửa (`NewOrder.tsx`, so với địa chỉ đã lưu của khách) và test
chờ địa chỉ điền xong. Ghi chú không bắt buộc, không sửa: "Mở đơn" sau khi tạo không hỏi khi đã gõ đơn kế (như form
cũ); ô xã/phường chỉ tải khi gõ (form cũ tải khi bấm vào ô; ghi ở Khác kế hoạch); ca "đơn sau khóa mới" dùng thân khác.

Lượt 2 (opus, bản đã sửa): ĐẠT, không phát hiện phải sửa. Ghi chú không bắt buộc: `dialogOf` ngay sau "Dòng sau" có thể
đọc nút của đơn cũ, nặng nhất là bỏ qua một đơn hoặc ghi "ca sập" (không làm sai kết quả đạt).

Lượt 3 (opus, cắt mã SKU): ĐẠT. Lượt 4 (opus, `wrap-anywhere` ở ô Nguồn đơn để bỏ đoạn trùng jscpd, danh sách test
xóa ở 719b chép cho test-guard): ĐẠT.

Kết luận: ĐẠT
