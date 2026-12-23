#!/usr/bin/env bash
# Hook SessionStart (startup, resume, clear, compact): nhắc luật bắt buộc cho mọi phiên mới.
cat <<MSG
[CRM ELIMAZ] Phiên này làm trong apps/crm. Luật: CLAUDE.md; giao diện: DESIGN.md.
- Không sửa tay mã sinh, migration đã commit (hook chặn). Khi định báo xong, hook chạy build và vet phần vừa đổi.
- Commit không chờ test: test backend chạy trên pull request, CI xanh mới gộp vào main. Vùng rủi ro (tiền, đơn, quyền, database) cần reviewer ĐẠT trước khi commit. Không push, deploy, vào máy chủ, tạo tài khoản khi chủ shop chưa OK riêng.
- Báo chủ shop bằng tiếng Việt; nói rõ cái gì chưa làm, chưa kiểm.
MSG
