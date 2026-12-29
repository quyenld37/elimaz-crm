# CTV, phần màn hình: plan kỹ thuật

> **Cho phiên code:** làm lần lượt, mỗi việc một commit. Nội dung màn nằm ở `docs/plan/ctv.md`, không chép lại ở đây.
> Đọc trước: `luat-chung-3-module.md`. Xong việc nào báo điều phối đánh ✅ ở `tien-do-cac-module-con-lai.md` ngay việc đó.

**Mục tiêu:** từ lúc CTV đăng ký tới lúc nhận tiền làm hết trên CRM, chạy bằng dữ liệu giả; chủ shop chốt rồi mới nối API.

**Cách làm:** thay `DangLamLai` ở các đường `/ctv…`. Giao diện cũ đã xóa ngày 19/12, dựng mới hoàn toàn. Số tiền luôn lấy từ máy chủ, màn không tự tính lại. **Công nghệ:** React 19, TypeScript, shadcn, TanStack Query, vitest. **Spec:** `docs/plan/ctv.md`, `DESIGN.md`. **Làn:** A.

**Đổi so với plan module (đối mã 25/12):**
- Hồ sơ đã xóa: xem được ở ô lọc Đã xóa, chỉ đọc, không hiện SĐT và email; mọi nút thao tác ẩn. Người đó đăng ký lại thì là hồ sơ mới.
- Danh sách ngân hàng chép sẵn trong màn từ danh sách mở của [VietQR](https://api.vietqr.io/v2/banks) (78 ngân hàng, có mã BIN); không gọi ra ngoài lúc chạy.
- Ô tìm ở Sổ hoa hồng và tổng số dòng chờ CTV-4.

## Chỗ dễ sai, người soát xem kỹ

1. Số CCCD, số tài khoản đầy đủ nằm lại trong bộ nhớ đệm, đường link hay log sau khi đóng popup. Có test (việc 3).
2. Bấm Ghi đã trả hai lần. Có test (việc 5).
3. Người lập kỳ vẫn thấy nút Duyệt bấm được. Có test (việc 5).
4. Lưu cài đặt làm mất ô người khác vừa sửa, hoặc bật lại ô tiền thu hộ. Có test (việc 6).
5. Hoa hồng chưa có quy tắc hiện "0 ₫" thay vì "Chưa có quy tắc". Kiểm tay (việc 4).

## Dùng lại

| Có sẵn | Dùng cho |
|---|---|
| `shared/khung`: `PageHeader`, `ColumnTable`, `useColumns`, `Pager`, `useCursors`, `StatusBadge`, `Popup`, `FullDialog`, `FormDialog`, `useLeaveGuard`, `MoneyInput`, `Suggest`, `VariantSearch`, `LockedItem`, `usePerms` | Mọi bảng, popup, form |
| `shared/khung/orderSlots.ts` `Peek` | Bấm mã đơn xem đơn ngay trên màn |
| `app/idempotency.ts` `useWriteAction` | Mọi thao tác ghi |
| `format.ts` `maskPhone`, `Money` | SĐT, tiền |

## Kiểu và hàm thêm vào `pendingApi.ts`

```ts
/** CTV-4 */ export interface AffiliateListQuery { status?: AffiliateStatus; tier?: AffiliateTier; q?: string; erased?: boolean; cursor?: string; limit?: number }
/** CTV-4 */ export interface AffiliateListTotal { total: number }
/** CTV-4 */ export interface CommissionListQuery { q?: string; status?: string; affiliateId?: string; cursor?: string }
```

Còn lại dùng client sinh. Dữ liệu giả: tạo `console/qa/fakeCtv.ts`, đăng ký ở `devGia.ts`. Số giả phải khớp nhau: số dư = tổng dòng sổ, tổng kỳ = tổng các khoản. Họ tên, SĐT, số tài khoản bịa.

## Các việc

### Việc 1. Danh sách CTV, thêm CTV, menu (Sonnet)

**Tệp:** tạo trong `screens/ctv/`: `AffiliateList.tsx`, `AffiliateForm.tsx`, `ctvRules.ts`; sửa `route.tsx`, `app/menu.ts`; tạo `console/qa/fakeCtv.ts`.

- [ ] **Bước 1:** dữ liệu giả 0, 1, 60 CTV đủ năm trạng thái, tên dài, số dư âm, 2 hồ sơ đã xóa, đủ 30 người đang hoạt động.
- [ ] **Bước 2:** menu CTV 5 mục (Quy tắc nằm trong Cài đặt; `/ctv/quy-tac` chuyển hướng sang tab đó). Danh sách, tab có số đếm, lọc Nhóm, ô lọc Đã xóa, cột, phân trang; thẻ ở 375.
- [ ] **Bước 3:** popup Thêm CTV; SĐT trùng báo dưới ô kèm link hồ sơ. Kiểm, commit, báo điều phối đánh ✅.

### Việc 2. Hồ sơ CTV (Sonnet)

**Tệp:** tạo `AffiliateDialog.tsx`, `AffiliateActions.tsx`, `InfoTab.tsx`, `BalanceTab.tsx`; sửa `ctvRules.ts`; tạo `ctvRules.test.ts`.

- [ ] **Bước 1: test đỏ trước** `actionsOf(affiliate, perms)`: Chờ duyệt chưa xác thực → Duyệt khóa kèm lý do; Đang hoạt động → Tạm dừng, Đóng, Đổi mã; còn số dư → Xóa khóa; đã xóa → không nút nào; thiếu `affiliate.adjust` → không có Điều chỉnh. `adjustPreview(balance, sign, amount)`: 100.000 trừ 150.000 → −50.000; lý do 9 chữ → không lưu được.
- [ ] **Bước 2:** đầu popup, dòng tiền, 4 tab, dải 3 bước, menu Thao tác. Hồ sơ mở từ link có mã; đóng về đúng chỗ. Đổi mã, Đóng, Xóa đều hỏi lại; Xóa phải gõ lại mã, người chưa có mã thì gõ họ tên.
- [ ] **Bước 3:** kiểm từng trạng thái, người khác vừa sửa (409 → tải bản mới, giữ phần đang gõ); commit, báo điều phối đánh ✅.

### Việc 3. Thông tin nhận tiền (Opus)

**Tệp:** tạo `PayoutProfileTab.tsx`, `PayoutProfileForm.tsx`, `RevealDialog.tsx`, `banks.ts` và test.

- [ ] **Bước 1: test đỏ trước.** Đóng `RevealDialog` → không còn số đầy đủ trong DOM và trong bộ đệm TanStack Query; đường link không chứa số. Đóng form → các ô về trống. `banks.ts`: BIN 6 số, không trùng; tìm "vcb", "vietcom" đều ra Vietcombank.
- [ ] **Bước 2:** số đầy đủ gọi bằng lệnh ghi (không phải query), giữ trong state của popup, tự đóng sau 60 giây. Nút Duyệt cần `affiliate.payout.approve`; tên chủ tài khoản khác tên CTV thì bắt nhập lý do.
- [ ] **Bước 3:** kiểm từng quyền, sửa hồ sơ đã duyệt → về Chờ duyệt; commit, báo điều phối đánh ✅.

### Việc 4. Sổ hoa hồng và Cần xem (Sonnet)

**Tệp:** tạo `LedgerScreen.tsx`, `CommissionTable.tsx`, `CommissionDrawer.tsx`, `ReviewList.tsx`.

- [ ] Bảng dùng chung cho màn này và tab Đơn và hoa hồng của hồ sơ. Ngăn kéo "Vì sao ra số này" đọc từ `getAffiliateCommission`; phép tính in ra phải bằng số máy chủ trả.
- [ ] Trạng thái Chờ duyệt ghi rõ ngày sẽ duyệt và đang chờ gì (chưa hết 14 ngày, có phiếu trả đang mở). Không nhắc tiền thu hộ.
- [ ] Cần xem ba nhóm; Không tính bắt nhập lý do; người khác xử lý trước → báo, tải lại. Xuất Excel tải ngay, tối đa 20.000 dòng, theo lọc Trạng thái và CTV (ô tìm chữ không áp vào tệp xuất, ghi rõ cạnh nút). Kiểm đơn 1 và 5 món, hoàn 1 trong 2 món, đã trả rồi hoàn, chưa có quy tắc; commit, báo điều phối đánh ✅.

### Việc 5. Kỳ chi (Opus)

**Tệp:** tạo `PayoutRuns.tsx`, `PayoutRunDialog.tsx`, `payoutRules.ts` và test.

- [ ] **Bước 1: test đỏ trước** `runActions(run, me, perms, settings)`: người lập → Duyệt khóa, câu "Người duyệt phải khác người lập"; sổ đang khóa → mọi nút chi khóa, có link Đối soát; chưa xác nhận thuế → kỳ thật không duyệt được; có khoản đã trả → không Hủy được; kỳ thử → không có Duyệt, Ghi đã trả, chỉ có Đối soát thử xong (máy chủ từ chối duyệt kỳ thử). Bấm Ghi đã trả hai lần liên tiếp → một yêu cầu, cùng khóa `Idempotency-Key`.
- [ ] **Bước 2:** danh sách; popup có dải 4 bước; bảng từng CTV, dòng tổng, khoản dồn và khoản bị chặn gom xuống dưới kèm lý do. Hỏi lại trước khi Duyệt, ghi tổng tiền. Màn luôn ghi rõ CRM không tự chuyển tiền.
- [ ] **Bước 3:** Xuất bảng chuyển khoản báo "Thao tác được ghi nhật ký". Kiểm 0, 1, 40 khoản, kỳ thử, hoàn hàng sau khi lập (bắt Làm mới); commit, báo điều phối đánh ✅.

### Việc 6. Cài đặt CTV (Sonnet)

**Tệp:** tạo trong `screens/ctv/settings/`: `CtvSettings.tsx`, `ProgramTab.tsx`, `RulesTab.tsx`, `TermsTab.tsx`, `ReconcileTab.tsx`, `settingsRules.ts` và test.

- [ ] **Bước 1: test đỏ trước.** `openConditions(settings, rules, terms, runs)` trả đúng bốn điều kiện, thiếu cái nào chỉ cái đó. `toRequest(form, server)`: giữ nguyên mọi trường màn không cho sửa, `requireCodSettled` luôn gửi `false`. `ratePercent`: 10% ↔ 1000, trên 30% → lỗi.
- [ ] **Bước 2:** bốn tab. Chọn sản phẩm bằng ô tìm, không dán mã. Quy tắc đã duyệt chỉ có Tạo phiên bản mới, Ngừng. Phát hành điều khoản hỏi lại, ghi rõ mọi CTV phải chấp nhận lại. Ô "Cần tiền thu hộ đã về" khóa, tắt.
- [ ] **Bước 3:** Chế độ: chọn Thử, Mở phải hỏi lại; phiên code **không tự bật**. Hai người cùng sửa → 409, tải bản mới. Kiểm, commit, báo điều phối đánh ✅.

### Việc 8. Tự kiểm trọn luồng (Opus)

- [ ] Bốn luồng ở việc 8 của plan module, tại 1512, 768, 375. Cộng tay một CTV: các dòng sổ = số dư = khoản trong kỳ chi. Tài khoản thiếu từng quyền `affiliate.*`.
- [ ] Gói ảnh ở `docs/plan/bang-chung/ctv/`, có mục "Chưa kiểm gì". Gửi chủ shop chốt.

### Việc 9. Nối API thật, chạy kỳ thử (Opus; nhánh và pull request riêng)

- [ ] Chờ CTV-1 đến CTV-4 gộp. Thay `pendingApi.ts` bằng client sinh.
- [ ] Ở bản dev: tạo quy tắc mặc định 10% dạng nháp, một đơn kênh web qua API web, chạy tới kỳ thử. So với số cộng tay, sai một đồng là dừng.
- [ ] **Chủ shop tự làm, phiên code không bấm hộ:** duyệt quy tắc 10%, phát hành điều khoản, xác nhận thuế sau khi hỏi kế toán, bật chương trình, kỳ chi thật. Kiểm, commit, báo điều phối đánh ✅.

Việc 7 (Báo cáo CTV): mở khóa 29/12, màn ở `screens/ctv/AffiliateReport.tsx`; Xuất dữ liệu còn khóa.
