-- Sổ đêm mở (kế hoạch M7, Task 270 = M7-25). Chạy trong tenancy.WithTenant. Thứ tự khóa ADR-46 nhóm 12a:
-- launch_runs (FOR UPDATE) → launch_steps → launch_checkpoints. Câu đổi trạng thái có điều kiện trên trạng thái hiện tại.

-- name: InsertLaunchRun :one
INSERT INTO reporting.launch_runs (tenant_id, mode, planned_start_at, planned_window_minutes, decider_user_id, created_by,
                                   created_at)
VALUES (@tenant_id, @mode, @planned_start_at, @planned_window_minutes, @decider_user_id, @created_by, @created_at)
RETURNING id;

-- name: InsertLaunchStep :exec
INSERT INTO reporting.launch_steps (tenant_id, run_id, step_no, key, planned_minutes)
VALUES (@tenant_id, @run_id, @step_no, @key, @planned_minutes);

-- name: LockLaunchRun :one
-- Khóa dòng lượt chạy trước mọi thay đổi (cùng lượt: một đường ghi tại một thời điểm).
SELECT id, tenant_id, mode, status, planned_start_at, planned_window_minutes, decider_user_id, pre_check, started_at,
       finished_at, stop_reason, point_of_no_return_at, watch_closed_at, version, created_at
FROM reporting.launch_runs
WHERE id = @id
FOR UPDATE;

-- name: GetLaunchRunRow :one
SELECT r.id, r.mode, r.status, r.planned_start_at, r.planned_window_minutes, r.decider_user_id,
       coalesce(u.display_name, '')::text AS decider_name, r.pre_check, r.started_at, r.finished_at, r.stop_reason,
       r.point_of_no_return_at, r.watch_closed_at, r.version, r.created_at
FROM reporting.launch_runs AS r
LEFT JOIN identity.users_v AS u ON u.id = r.decider_user_id
WHERE r.id = @id;

-- name: ListLaunchRunRows :many
-- Mới nhất trước (id là uuidv7, tăng theo thời gian); after = Nil: trang đầu.
SELECT r.id, r.mode, r.status, r.planned_start_at, r.planned_window_minutes, r.decider_user_id,
       coalesce(u.display_name, '')::text AS decider_name, r.pre_check, r.started_at, r.finished_at, r.stop_reason,
       r.point_of_no_return_at, r.watch_closed_at, r.version, r.created_at
FROM reporting.launch_runs AS r
LEFT JOIN identity.users_v AS u ON u.id = r.decider_user_id
WHERE (@after::uuid = '00000000-0000-0000-0000-000000000000'::uuid OR r.id < @after::uuid)
ORDER BY r.id DESC
LIMIT @row_limit;

-- name: CountRunningLaunch :one
SELECT count(*)::int AS n FROM reporting.launch_runs WHERE status = 'running';

-- name: CountLiveCompleted :one
SELECT count(*)::int AS n FROM reporting.launch_runs WHERE mode = 'live' AND status = 'completed';

-- name: ListLaunchStepRows :many
SELECT s.run_id, s.step_no, s.key, s.planned_minutes, s.status, s.started_at, s.finished_at, s.note, s.actor_id,
       coalesce(u.display_name, '')::text AS actor_name, s.result
FROM reporting.launch_steps AS s
LEFT JOIN identity.users_v AS u ON u.id = s.actor_id
WHERE s.run_id = ANY (@run_ids::uuid[])
ORDER BY s.run_id, s.step_no;

-- name: LockLaunchSteps :many
-- Khóa mọi bước của lượt (sau khi đã khóa lượt).
SELECT step_no, status FROM reporting.launch_steps WHERE run_id = @run_id ORDER BY step_no FOR UPDATE;

-- name: StartLaunchRun :one
-- Bước 1 bắt đầu: planned → running. Chỉ số duy nhất launch_runs_one_running chặn lượt thứ hai.
UPDATE reporting.launch_runs SET status = 'running', started_at = @now, version = version + 1
WHERE id = @id AND status = 'planned'
RETURNING id;

-- name: StartLaunchStep :one
-- pending hoặc failed → running; giữ started_at đầu tiên.
UPDATE reporting.launch_steps
SET status = 'running', started_at = coalesce(started_at, @now::timestamptz), finished_at = NULL, actor_id = @actor_id,
    version = version + 1
WHERE run_id = @run_id AND step_no = @step_no AND status IN ('pending', 'failed')
RETURNING step_no;

-- name: FinishLaunchStep :one
UPDATE reporting.launch_steps
SET status = @status, finished_at = @now::timestamptz, note = @note, actor_id = @actor_id, result = @result,
    version = version + 1
WHERE run_id = @run_id AND step_no = @step_no AND status = 'running'
RETURNING step_no;

-- name: CompleteLaunchStepSeven :one
-- Mở bán: bước 7 xong (bắt đầu nếu chưa), kể cả khi còn pending.
UPDATE reporting.launch_steps
SET status = 'done', started_at = coalesce(started_at, @now::timestamptz), finished_at = @now::timestamptz,
    actor_id = @actor_id, version = version + 1
WHERE run_id = @run_id AND step_no = 7 AND status IN ('pending', 'running', 'failed')
RETURNING step_no;

-- name: StopLaunchRun :one
UPDATE reporting.launch_runs
SET status = 'stopped', stop_reason = @reason, finished_at = @now, version = version + 1
WHERE id = @id AND status IN ('planned', 'running')
RETURNING id;

-- name: CompleteLaunchRun :one
UPDATE reporting.launch_runs
SET status = 'completed', finished_at = @now, point_of_no_return_at = sqlc.narg(point_of_no_return_at),
    version = version + 1
WHERE id = @id AND status = 'running'
RETURNING id;

-- name: SetLaunchPreCheck :exec
UPDATE reporting.launch_runs SET pre_check = @pre_check, version = version + 1 WHERE id = @id;

-- name: InsertLaunchCheckpoint :one
INSERT INTO reporting.launch_checkpoints (tenant_id, run_id, key, passed, evaluated_at, result)
VALUES (@tenant_id, @run_id, @key, @passed, @evaluated_at, @result)
RETURNING id;

-- name: LatestLaunchCheckpoints :many
-- Lần đánh giá mới nhất của từng mốc của từng lượt.
SELECT DISTINCT ON (run_id, key) run_id, key, passed, evaluated_at, result
FROM reporting.launch_checkpoints
WHERE run_id = ANY (@run_ids::uuid[])
ORDER BY run_id, key, evaluated_at DESC, id DESC;

-- name: LaunchActiveWarehouses :many
-- Mốc A: mỗi kho đang hoạt động và phiên mở sổ đã đăng (applied) của nó (uuid rỗng: chưa đăng).
SELECT w.warehouse_id,
       coalesce((SELECT o.stocktake_id FROM inventory.opening_status_v AS o
                 WHERE o.warehouse_id = w.warehouse_id AND o.status = 'applied' LIMIT 1),
                '00000000-0000-0000-0000-000000000000'::uuid)::uuid AS stocktake_id
FROM inventory.warehouses_v AS w
WHERE w.status = 'active'
ORDER BY w.warehouse_id;

-- name: LaunchSmoke :one
-- Mốc B: năm việc trong khoảng [from_at, to_at].
SELECT
  EXISTS (SELECT 1 FROM ord.orders_v AS o
          WHERE o.conversation_id IS NOT NULL AND o.order_type <> 'customer_return' AND o.confirmed_at >= @from_at::timestamptz
            AND o.confirmed_at <= @to_at::timestamptz) AS chat_order_confirmed,
  EXISTS (SELECT 1 FROM ord.orders_v AS o
          WHERE o.channel = 'web' AND o.order_type <> 'customer_return' AND o.created_at >= @from_at::timestamptz
            AND o.created_at <= @to_at::timestamptz) AS web_order,
  EXISTS (SELECT 1 FROM fulfillment.shipments_v AS s
          WHERE s.label_printed_at >= @from_at::timestamptz AND s.label_printed_at <= @to_at::timestamptz) AS label_printed,
  EXISTS (SELECT 1 FROM fulfillment.shipments_v AS s
          WHERE s.tracking_code IS NOT NULL AND s.status <> 'creating' AND s.created_at >= @from_at::timestamptz
            AND s.created_at <= @to_at::timestamptz) AS carrier_shipment,
  EXISTS (SELECT 1 FROM ord.orders_v AS o
          WHERE o.order_type <> 'customer_return' AND o.cancelled_at >= @from_at::timestamptz AND o.cancelled_at <= @to_at::timestamptz) AS cancelled_order;

-- name: LaunchCarrierWebhooks :one
-- Bước 4: tài khoản hãng api đang bật; số tài khoản chưa có vận đơn tạo, chưa có sự kiện webhook nhận từ since.
SELECT count(*)::int AS accounts,
       count(*) FILTER (WHERE NOT EXISTS (
           SELECT 1 FROM fulfillment.shipments_v AS s
           WHERE s.carrier_account_id = a.id AND s.created_at >= @since::timestamptz))::int AS without_shipment,
       count(*) FILTER (WHERE NOT EXISTS (
           SELECT 1 FROM fulfillment.shipment_events_v AS e
           JOIN fulfillment.shipments_v AS s ON s.id = e.shipment_id
           WHERE s.carrier_account_id = a.id AND e.source = 'carrier_webhook'
             AND e.recorded_at >= @since::timestamptz))::int AS without_webhook
FROM fulfillment.carrier_accounts_v AS a
WHERE a.mode = 'api' AND a.status = 'active';

-- name: LaunchSellingPages :many
-- Bước 5: Page Facebook đang bán (active) và trạng thái mở gửi.
SELECT id, (send_mode = 'enabled' AND live_since IS NOT NULL AND live_since >= @since::timestamptz) AS live
FROM channel.channel_accounts_v
WHERE channel = 'facebook' AND status = 'active'
ORDER BY id;
