# Luật chung cho plan Sản phẩm, Kho hàng, Khách hàng

Áp cho sáu plan: `san-pham-*`, `kho-hang-*`, `khach-hang-*`. `CLAUDE.md` và `.claude/rules/` vẫn đứng trên tệp này.

## Điều phối và chia model (chủ shop chốt 24/12)

**Phiên điều phối** đứng ở thư mục chính `apps/crm`, nhánh `main` mới nhất, không viết code. Nó giao việc, tự kiểm bằng chứng, đánh ✅, báo chủ shop. Model: Opus.

- Trước khi giao mỗi việc: `git fetch`, tách nhánh từ `origin/main` mới nhất, mỗi nhánh một worktree riêng. Máy chủ: mỗi PR một nhánh. Màn hình: mỗi module một nhánh, mỗi việc một commit; nối API là nhánh và PR riêng.
- PR sau cần PR trước thì chờ PR trước gộp vào `main` rồi mới tách nhánh.
- Tối đa hai agent viết code cùng lúc: một làn A, một làn B.
- Tiến độ: xong task nào thì pull request của task đó sửa luôn dòng của task và bảng tổng (mục "Đánh trạng thái"). Hai làn sửa cùng chỗ mà conflict thì giữ cả hai phía, cộng lại số.
- Mỗi agent chỉ nhận: tệp này, plan module, plan kỹ thuật và đúng một task.

| Model | Task |
|---|---|
| Haiku | Menu: Sản phẩm màn 4, Kho màn 5, Khách màn 5 |
| Sonnet | 18 việc màn hình còn lại; 3 lần nối API; SP-3, SP-4, SP-5, KHO-1, KHO-4, KH-1, KH-2, KH-3 |
| Opus | SP-1, SP-2, KHO-2, KHO-3, KHO-5, KHO-6; tự kiểm trọn luồng: Sản phẩm màn 5, Kho màn 6, Khách màn 6 |

- **Soát:** mỗi PR máy chủ, agent `reviewer` chạy một lần. Sáu PR máy chủ của Opus thì gọi `reviewer` với `model: opus`; còn lại giữ Sonnet mặc định.
- **Không tự đổi model giữa chừng.** Sửa một lỗi hai lần không được: dừng, báo chủ shop kèm đề xuất có nên chuyển lên model cao hơn không.

**Trước khi bắt đầu code:** PR chứa plan này đã gộp vào `main`; thư mục chính đã chuyển về `main` (giữ nguyên các tệp chưa theo dõi đang có); chủ shop đã OK bắt đầu.

## Đánh trạng thái (chủ shop 24/12)

"Làm xong task nào thì phải đánh trạng thái đã pass, để nắm tổng quan tiến độ."

- Bảng tổng duy nhất: `docs/plan/trang-thai.md`, mục "Đang ở đâu". Từng task: `tien-do-3-module.md`, `tien-do-cac-module-con-lai.md`. Bốn trạng thái: `⬜ Chưa` · `🔄 Đang làm` · `✅ Đã pass` · `⛔ Dừng`.
- Phiên làm task tự đánh. Bắt đầu một task: đổi sang 🔄, ghi nhánh. **Xong task nào đánh ✅ ngay task đó**, không gom cuối ngày. Plan nào còn ghi "báo điều phối đánh ✅" thì hiểu là tự đánh.
- Chỉ đánh ✅ khi đã kiểm, kèm ngày và bằng chứng trong cùng dòng:
  - Task màn hình: lệnh kiểm và kết quả, ảnh đã xem ở 1512 và 375.
  - Task máy chủ: số pull request và CI xanh. Viết code xong mà CI chưa xanh vẫn là 🔄.
- Hỏng lại sau khi đã ✅: đổi về 🔄, ghi lý do.
- Sửa số của module ở bảng "Đang ở đâu" cùng lúc. Không thêm bảng tổng ở tệp khác.
- Cột "Chủ shop chốt giao diện" chỉ đánh sau khi chủ shop nói chốt.

## Mọi task màn hình (làn A)

- Kiểm trong `console/`: `npx tsc --noEmit -p .` · `npx eslint <tệp đã sửa>` · `npx vitest run src/screens/<màn> src/app qa`. Xem `npm run dev:gia` (cổng 5163) ở 1512 và 375; việc Tự kiểm thêm 768.
- Không viết test giao diện, trừ luật đụng tiền, tồn, quyền, dữ liệu riêng tư (đã ghi ở từng việc).
- Chỉ dùng component shadcn và `console/src/shared/khung`; không nhập từ thư mục màn khác; hai màn cùng cần thì chuyển sang `console/src/shared/`.
- Lệnh ghi đi qua `useWriteAction`; đang ghi thì khóa mọi nút của hộp đó. Không `any`, không `as` trên dữ liệu API.
- Thiếu quyền: ẩn hẳn. Ổ khóa chỉ cho chức năng chưa làm. Đang tải, lỗi, rỗng là ba hình khác nhau.
- Tab, bộ lọc nằm trên URL; chữ tìm và SĐT thì không.

## Mọi PR máy chủ (làn B)

- Một PR một nhánh. Test viết trước. Máy Mac chỉ chạy `go build ./...`, `go vet`, `make gen`, test thuần; test cần database đọc đỏ, xanh ở CI của pull request.
- Trước khi mở pull request: agent `reviewer` một lần trên cả nhánh, ĐẠT mới mở, chép kết luận vào mô tả. Agent tự push và sửa tới CI xanh; gộp theo `CLAUDE.md` (bật tự gộp, CI xanh là gộp).
- Migration đánh số tiếp theo số lớn nhất trên `main` lúc mở nhánh (`08xx` trong plan là chỗ trống). Không sửa migration đã commit, không sửa tay mã sinh.
- Hợp đồng chỉ mở rộng. View chỉ nối cột vào cuối, cập nhật `docs/views.md` cùng commit.
- Lỗi mới: sentinel trong module → `internal/httpapi/errors_<vùng>.go` → `x-error-codes` → cả hai bảng của `errors_snapshot_test.go`.
- Khóa theo ADR-46; bảng mới thêm vào ADR-46 cùng commit. Hàm trong `WriteTx` chạy lại được.
- Bảng mới có `tenant_id`, `platform.enable_tenant_rls`, và test tenant khác không đọc được.
- Tiền là `int64` đồng. Không ghi SĐT, địa chỉ, ghi chú vào log hay audit.
- Bỏ hay thay test cũ: dòng `Bỏ test: <tệp> — <lý do>` trong thông điệp commit.

## Khác plan

Gặp code khác plan, hoặc câu plan chưa trả lời: agent dừng và báo phiên điều phối; phiên điều phối đổi task sang ⛔, ghi dòng **DỪNG** vào `trang-thai.md`, hỏi chủ shop. Sửa một lỗi hai lần không được cũng dừng.

## Thứ tự

Làn A: Sản phẩm → Kho → Khách. Màn dựng bằng dữ liệu giả nên không chờ máy chủ. Làn B: SP-1 → SP-2 → SP-3 → SP-4 → SP-5 → KHO-1 → KHO-2 → KHO-3 → KHO-4 → KHO-5 → KHO-6 → KH-1 → KH-2 → KH-3. SP-4, SP-5, KHO-6, KH-1, KH-3 không chờ PR nào, chen lên trước được. Tối đa hai phiên viết code cùng lúc.
