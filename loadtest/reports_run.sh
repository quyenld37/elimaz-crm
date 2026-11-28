#!/usr/bin/env bash
# Bài thử tải BC05 (kế hoạch M6 Task 243; chạy bằng `make perf-reports-load`, ngoài make ci): như m2_run.sh (cùng
# api, worker, loadkit, seedperf, compose dev riêng; không chạy trên bộ chung crm-shared) nhưng nạp 730.000 đơn và chạy
# k6/reports.js: giai đoạn A (5 đơn/giây, 3 phút), giai đoạn B (cùng tải cộng 4 người xem báo cáo kỳ 366 ngày mỗi 5
# giây, 3 phút); chấm p95 tạo đơn, số phiên báo cáo trong pg_stat_activity, mọi lần chạy nền kết thúc. Kết quả
# $LOADTEST_OUT/m2-<giờ>/reports.md. Biến như m2_run.sh, thêm A_DUR, B_DUR. Chạy khói: A_DUR=20s B_DUR=20s kèm DURATION=1m.
set -euo pipefail
export M2_PHASE=reports
exec "$(cd "$(dirname "$0")" && pwd)/m2_run.sh" "$@"
