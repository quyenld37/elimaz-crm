# Đề xuất sửa CLAUDE.md theo quy trình chốt 16/12 (17/12, chưa áp, chờ chủ shop)

Agent bị bộ phân loại an toàn chặn sửa ("Undermining Oversight", vì bớt reviewer), nên chủ shop tự áp hoặc tự cho phép.

Đề xuất thay (cũ → mới):

- Dòng "Kế hoạch": `Số task: danh-so-task-toan-cuc.md cùng thư mục.` → `Số task: scripts/so/next-task.sh tự đánh (sổ chỉ để tra). Số migration: scripts/so/next-migration.sh.`
- Tiêu đề: `(chủ shop chốt 06/12/2026)` → `(chủ shop chốt 06/12, đổi 16/12/2026)`
- Nhỏ: `làm luôn → test…` → `làm luôn trên main → test…`
- Thêm dưới "Lớn / API ngoài": `- Vừa, lớn: mỗi task một nhánh; các task cùng module chung một nhánh, mỗi task một commit. Worktree chỉ khi chạy song song hai việc tách rời, và phiên mở ngay trong worktree đó. Gộp xong thì xóa nhánh, worktree.`
- Bảng skill, dòng Review → `agent reviewer model: opus, chỉ khi chạm tiền, đơn, kho, quyền, migration, dữ liệu khách; còn lại không reviewer, chỉ test GitHub`
- Thay dòng "Mỗi task một phiên ngang hàng mở từ phiên điều phối… chỉ phiên điều phối gộp, push, deploy. Tối đa 2 phiên…" bằng 3 dòng:
  - `Mỗi task làm liền một mạch trong một phiên, không chia vì ngữ cảnh (lưới 400 nghìn token). Xong thì phiên tự gộp vào main (bước 8). Mặc định tối đa 2 phiên viết code cùng lúc (chủ shop có thể cho thêm).`
  - `Đợi CI ngay trong lượt (chạy nền hoặc Monitor), không kết thúc lượt để chờ. Cấm claude -p, phiên ngầm, agent con viết code (agent con chỉ đọc, soát). Test chỉ trên GitHub: không Docker, không database test trên Mac.`
  - `Push, deploy chỉ khi chủ shop bảo.`
- Bước 0 → `Tạo nhánh (git switch -c <tên> main), rồi tệp task: scripts/agent/new-task.sh "$(scripts/so/next-task.sh)" "Tên task" (số có sẵn thì kiểm trước: scripts/so/next-task.sh --check NN). Migration mới: scripts/so/next-migration.sh.`
- Bước 7, đầu câu → `git add <tệp>. Không chạm tiền, đơn, kho, quyền, migration, dữ liệu khách: không reviewer, cổng commit cần cờ crm-review-bo của task + dấu ci-task xanh (xem .githooks/pre-commit). Có chạm: chạy agent reviewer (model Opus, theo…`
- Bước 8, cuối → `… rồi finish-task.sh. Gộp: git rebase main → ci-task.sh → git -C <apps/crm> merge --ff-only <nhánh>. Trùng code mà phải đoán ý thì dừng và báo. Rồi báo chủ shop.`


Bản vá new-task.sh: `docs/de-xuat/2026-12-17-new-task-tu-danh-so.patch`.
