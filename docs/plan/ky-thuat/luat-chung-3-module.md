# Luật chung cho plan Sản phẩm, Kho hàng, Khách hàng

Áp cho sáu plan: `san-pham-*`, `kho-hang-*`, `khach-hang-*`. `CLAUDE.md` và `.claude/rules/` vẫn đứng trên tệp này.

## Đánh trạng thái (chủ shop 24/12)

"Làm xong task nào thì phải đánh trạng thái đã pass, để nắm tổng quan tiến độ."

- Bảng tiến độ duy nhất của ba module: `tien-do-3-module.md`. Bốn trạng thái: `⬜ Chưa` · `🔄 Đang làm` · `✅ Đã pass` · `⛔ Dừng`.
- Bắt đầu một task: đổi sang 🔄, ghi nhánh. **Xong task nào đánh ✅ ngay task đó**, không gom cuối ngày.
- Chỉ đánh ✅ khi đã kiểm, kèm ngày và bằng chứng trong cùng dòng:
  - Task màn hình: lệnh kiểm và kết quả, ảnh đã xem ở 1512 và 375.
  - Task máy chủ: số pull request và CI xanh. Viết code xong mà CI chưa xanh vẫn là 🔄.
- Hỏng lại sau khi đã ✅: đổi về 🔄, ghi lý do.
- Sửa dòng "Tổng" đầu tệp cùng lúc. Xong cả một phần thì đổi thêm ô của module trong `docs/plan/trang-thai.md`.
- Chỉ chủ shop chốt giao diện; phiên code không tự đánh cột đó.

## Mọi task màn hình (làn A)

- Kiểm trong `console/`: `npx tsc --noEmit -p .` · `npx eslint <tệp đã sửa>` · `npx vitest run src/screens/<màn> src/app qa`. Xem `npm run dev:gia` (cổng 5163) ở 1512 và 375; việc Tự kiểm thêm 768.
- Không viết test giao diện, trừ luật đụng tiền, tồn, quyền, dữ liệu riêng tư (đã ghi ở từng việc).
- Chỉ dùng component shadcn và `console/src/shared/khung`; không nhập từ thư mục màn khác; hai màn cùng cần thì chuyển sang `console/src/shared/`.
- Lệnh ghi đi qua `useWriteAction`; đang ghi thì khóa mọi nút của hộp đó. Không `any`, không `as` trên dữ liệu API.
- Thiếu quyền: ẩn hẳn. Ổ khóa chỉ cho chức năng chưa làm. Đang tải, lỗi, rỗng là ba hình khác nhau.
- Tab, bộ lọc nằm trên URL; chữ tìm và SĐT thì không.

## Mọi PR máy chủ (làn B)

- Một PR một nhánh. Test viết trước. Máy Mac chỉ chạy `go build ./...`, `go vet`, `make gen`, test thuần; test cần database đọc đỏ, xanh ở CI của pull request.
- Trước khi mở pull request: agent `reviewer` một lần trên cả nhánh, ĐẠT mới mở, chép kết luận vào mô tả. Agent tự push và sửa tới CI xanh; chủ shop gộp.
- Migration đánh số tiếp theo số lớn nhất trên `main` lúc mở nhánh (`08xx` trong plan là chỗ trống). Không sửa migration đã commit, không sửa tay mã sinh.
- Hợp đồng chỉ mở rộng. View chỉ nối cột vào cuối, cập nhật `docs/views.md` cùng commit.
- Lỗi mới: sentinel trong module → `internal/httpapi/errors_<vùng>.go` → `x-error-codes` → cả hai bảng của `errors_snapshot_test.go`.
- Khóa theo ADR-46; bảng mới thêm vào ADR-46 cùng commit. Hàm trong `WriteTx` chạy lại được.
- Bảng mới có `tenant_id`, `platform.enable_tenant_rls`, và test tenant khác không đọc được.
- Tiền là `int64` đồng. Không ghi SĐT, địa chỉ, ghi chú vào log hay audit.
- Bỏ hay thay test cũ: dòng `Bỏ test: <tệp> — <lý do>` trong thông điệp commit.

## Khác plan

Gặp code khác plan, hoặc câu plan chưa trả lời: dừng, đổi task sang ⛔, ghi dòng **DỪNG** vào `trang-thai.md`, hỏi. Sửa một lỗi hai lần không được cũng dừng.

## Thứ tự

Làn A: Sản phẩm → Kho → Khách. Màn dựng bằng dữ liệu giả nên không chờ máy chủ. Làn B: SP-1 → SP-2 → SP-3 → SP-4 → SP-5 → KHO-1 → KHO-2 → KHO-3 → KHO-4 → KHO-5 → KHO-6 → KH-1 → KH-2 → KH-3. SP-4, SP-5, KHO-6, KH-1, KH-3 không chờ PR nào, chen lên trước được. Tối đa hai phiên viết code cùng lúc.
