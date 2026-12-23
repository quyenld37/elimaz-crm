---
paths:
  - "cmd/**/*.go"
  - "internal/**/*.go"
  - "tools/**/*.go"
  - "tests/**/*.go"
---

# Luật Go của CRM

Chỉ ghi luật linter không tự bắt được hết. Phần linter bắt được nằm ở `.golangci.yml`.

1. Interface đặt ở phía **dùng**, không đặt cạnh bản hiện thực "để mock". Hàm khởi tạo trả kiểu cụ thể. Chỉ thêm interface khi có từ hai bản hiện thực, hoặc một chỗ cắm bản giả thật sự cần (đồng hồ, dịch vụ bên ngoài, database trong test đặc biệt). Không thêm interface trước cho mọi struct.
2. Lỗi: bọc một lần bằng `%w` với tên việc đang làm (không viết "failed to"); kiểm bằng `errors.Is`/`errors.As`; xử lý một lần (hoặc trả lên, hoặc log ở mép, không cả hai). Sentinel và kiểu lỗi của nghiệp vụ nằm trong module sinh ra nó; đổi sang HTTP chỉ ở nhóm tệp `internal/httpapi/errors*.go`.
3. `context.Context` là tham số đầu tiên, truyền tường minh; không cất trong struct. Mọi lời gọi ra ngoài và mọi truy vấn nhận `ctx`.
4. Không biến toàn cục thay đổi được, không `init()`. Phụ thuộc được truyền vào hàm khởi tạo và nối trong `cmd/crm/main.go`. Được phép ở cấp gói: hằng, lỗi mẫu `var ErrX = errors.New(...)`, biểu thức `regexp.MustCompile` (giống những gì linter `gochecknoglobals` cho phép).
5. Mỗi goroutine có chủ chờ nó kết thúc và có đường dừng qua `ctx`. Không `go f()` rồi bỏ đó.
6. Tên gói là danh từ nói rõ việc gói cung cấp; không `util`, `common`, `helpers`, `shared`, `misc`. Không lặp tên gói trong tên kiểu (`queue.Worker`, không `queue.QueueWorker`).
7. Module nghiệp vụ (`internal/modules/**`) không nhập `net/http`, `internal/httpapi/**` hay mã ogen. Lớp HTTP chỉ đọc yêu cầu, kiểm quyền, gọi public API của module, trả kết quả.
8. Phần riêng của module nằm trong `internal/modules/<tên>/internal/`. Module khác chỉ dùng phần công khai.
9. Tiền là `int64` đồng, không dùng số thực. Thời gian lưu và so sánh bằng UTC.
10. Test: gói `testing` chuẩn, test bảng (table-driven) khi có nhiều ca, `rapid` cho quy luật phải luôn đúng, PostgreSQL thật qua `internal/testkit`. Không giả database bằng mock cho câu SQL.
11. Mã chung chỉ ở `internal/platform/<việc>`. Logic nghiệp vụ ở lại trong module; chỉ gộp hai đoạn khi cùng mục đích **và** cùng lý do thay đổi (cảnh báo `dupl`, jscpd: gộp, hoặc giữ và nói lý do). Trước khi viết hàm dùng chung: đọc `docs/danh-muc-dung-chung.md`.
12. Thêm một lỗi: `errors_<vùng>.go`, `x-error-codes` của `openapi.yaml`, `errors_snapshot_test.go`. Body lỗi `{"error": "<mã>", "request_id": "<id>"}`. Log chỉ bằng `log/slog`.
13. Truy vấn chạy bằng role `crm_app`, trong `tenancy.WithTenant` khi chạm bảng có `tenant_id`. SQL tĩnh ở `queries/` qua sqlc; SQL dựng lúc chạy chỉ ở `*_dynsql.go` có `*_dynsql_test.go` trên PostgreSQL thật. Cấm simple protocol của pgx.
14. Test mới của gói lớn có database riêng thì `t.Parallel()`.
15. Module mẫu: đọc `identity` + `GET /api/v1/me`; người bán `catalog`; sổ chỉ ghi thêm `inventory`; đường ghi `POST /api/v1/platform/jobs/{id}/retry`; lệnh nhiều module `order`; gọi ngoài: adapter `internal/adapters/<tên>` + `commands` (`Enqueue` trong transaction, không chắc đã gửi → `in_doubt`, không tự gửi lại).

## Bẫy đã gặp

- RLS áp cả cho chủ bảng: câu chạm bảng có `tenant_id` (kể cả trong test) chạy trong `tenancy.WithTenant`; không thì ra 0 dòng mà không lỗi.
- `sum()`, `max()` trên tập rỗng trả NULL: `coalesce(…, 0)` + ca test tập rỗng.
- Hàm trong `db.RetryTx` có thể chạy lại: gán lại mọi biến kết quả, không cộng dồn, không gửi ra ngoài.
- Khóa nhiều bảng đúng thứ tự `docs/adr/0046-thu-tu-khoa.md`, có test hai đường song song không deadlock.
- Mốc "đã gửi/đã xong" ghi khi việc thật sự xong.
- Đổi tên hay chữ ký: grep mọi chỗ gọi (test, console, `docs/views.md`, `docs/quyen.md`) trước khi stage.
- Lỗi pgx tạm thời (57014, 57P01, 57P03, 53300, lỗi lúc nối) phân loại là tạm thời, có test.
- Test không lấy một route hay ca "chưa làm" cụ thể của mã thật làm mẫu: dò tự động hoặc handler giả.
- Thử lại: bận/429/503 chờ theo `Retry-After`, có trần; mọi đường lỗi tới `dead` có cảnh báo; không chắc đã gửi thì `in_doubt`; mỗi nhánh một test.
- Chỉ đưa kết quả transaction vào biến sau khi commit thành công; bản kê chỉ tin khi đối chiếu được kho thật.
- Test so thời gian dùng một đồng hồ; chờ theo sự kiện, giờ thật chỉ làm chốt chống treo.
