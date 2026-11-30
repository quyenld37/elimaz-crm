-- Cờ dọn dữ liệu cá nhân của khách đã xóa quá 30 ngày (Task 607, migration 0745). Chỉ datadeletion.WithErasure dùng.

-- name: SetErasureFlag :exec
-- Bật (on) hay tắt ('') cờ app.erasure tới hết transaction: trigger chỉ ghi thêm của các bảng có nội dung của khách
-- cho UPDATE (chỉ cột dữ liệu cá nhân được GRANT) khi cờ bật.
SELECT set_config('app.erasure', @value::text, true);
