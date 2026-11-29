-- Sổ đêm mở (kế hoạch M7, Task 270 = M7-25; MO04, MO05, Q10, Q25). Pha mở rộng: chỉ CREATE, INDEX, GRANT.
-- - reporting.launch_runs: một lượt chạy đêm mở (diễn tập `drill` hay thật `live`), một người quyết (decider_user_id).
--   Chỉ số duy nhất một phần: mỗi shop một lượt `running`; mỗi shop một lượt `live` đã `completed` (điểm không quay
--   lại chỉ qua một lần). point_of_no_return_at chỉ có khi lượt live hoàn tất; stop_reason có đúng khi lượt `stopped`.
--   Không khóa ngoại sang identity: người quyết, người tạo là bản ghi lịch sử (module chỉ đọc view của module khác).
-- - reporting.launch_steps: bảy bước của lượt (step_no 1–7), dự kiến, thực tế (started_at, finished_at), ghi chú, kết
--   quả kiểm tự động (result chỉ có mã và số đếm). Khóa ngoại ghép (tenant_id, run_id).
-- - reporting.launch_checkpoints: mỗi lần đánh giá mốc readiness, A, B một dòng, chỉ ghi thêm (crm_app không có UPDATE,
--   DELETE); lấy dòng mới nhất. result chỉ có mã và số đếm.
-- Thứ tự khóa: ADR-46 nhóm 12a (launch_runs → launch_steps → launch_checkpoints), sau report_runs và hai bảng chụp tồn.

-- +goose Up
CREATE TABLE reporting.launch_runs (
    id                    uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id             uuid NOT NULL REFERENCES platform.tenants (id),
    mode                  text NOT NULL CHECK (mode IN ('drill', 'live')),
    status                text NOT NULL DEFAULT 'planned' CHECK (status IN ('planned', 'running', 'stopped', 'completed')),
    planned_start_at      timestamptz NOT NULL,
    planned_window_minutes int NOT NULL CHECK (planned_window_minutes > 0),
    decider_user_id       uuid NOT NULL,
    pre_check             jsonb,
    started_at            timestamptz,
    finished_at           timestamptz,
    stop_reason           text,
    point_of_no_return_at timestamptz,
    watch_closed_at       timestamptz,
    watch_closed_by       uuid,
    version               int NOT NULL DEFAULT 1 CHECK (version >= 1),
    created_by            uuid NOT NULL,
    created_at            timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CONSTRAINT launch_runs_started_check CHECK (status = 'planned' OR started_at IS NOT NULL OR status = 'stopped'),
    CONSTRAINT launch_runs_stop_reason_check CHECK ((status = 'stopped') = (stop_reason IS NOT NULL)),
    CONSTRAINT launch_runs_finished_check CHECK ((status IN ('stopped', 'completed')) = (finished_at IS NOT NULL)),
    CONSTRAINT launch_runs_no_return_check CHECK (
        point_of_no_return_at IS NULL OR (mode = 'live' AND status = 'completed')),
    CONSTRAINT launch_runs_live_no_return_check CHECK (
        NOT (mode = 'live' AND status = 'completed') OR point_of_no_return_at IS NOT NULL)
);
SELECT platform.enable_tenant_rls('reporting.launch_runs');
CREATE UNIQUE INDEX launch_runs_one_running ON reporting.launch_runs (tenant_id) WHERE status = 'running';
CREATE UNIQUE INDEX launch_runs_one_live_completed ON reporting.launch_runs (tenant_id)
    WHERE mode = 'live' AND status = 'completed';
CREATE INDEX launch_runs_list ON reporting.launch_runs (tenant_id, id DESC);

CREATE TABLE reporting.launch_steps (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id       uuid NOT NULL REFERENCES platform.tenants (id),
    run_id          uuid NOT NULL,
    step_no         int NOT NULL CHECK (step_no BETWEEN 1 AND 7),
    key             text NOT NULL CHECK (key IN ('web_checkout_maintenance', 'opening_count', 'publish_and_switch_web',
                                                 'carrier_webhooks', 'inbox_live', 'smoke_checklist', 'open_sales')),
    planned_minutes int NOT NULL CHECK (planned_minutes >= 0),
    status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'running', 'done', 'failed', 'skipped')),
    started_at      timestamptz,
    finished_at     timestamptz,
    note            text,
    actor_id        uuid,
    result          jsonb,
    version         int NOT NULL DEFAULT 1 CHECK (version >= 1),
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, run_id, step_no),
    FOREIGN KEY (tenant_id, run_id) REFERENCES reporting.launch_runs (tenant_id, id)
);
SELECT platform.enable_tenant_rls('reporting.launch_steps');

CREATE TABLE reporting.launch_checkpoints (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    run_id       uuid NOT NULL,
    key          text NOT NULL CHECK (key IN ('readiness', 'A', 'B')),
    passed       boolean NOT NULL,
    evaluated_at timestamptz NOT NULL DEFAULT now(),
    result       jsonb NOT NULL DEFAULT '{}',
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, run_id) REFERENCES reporting.launch_runs (tenant_id, id)
);
SELECT platform.enable_tenant_rls('reporting.launch_checkpoints');
CREATE INDEX launch_checkpoints_latest ON reporting.launch_checkpoints (tenant_id, run_id, key, evaluated_at DESC, id DESC);

GRANT SELECT, INSERT ON reporting.launch_runs, reporting.launch_steps, reporting.launch_checkpoints TO crm_app;
GRANT UPDATE (status, pre_check, started_at, finished_at, stop_reason, point_of_no_return_at, watch_closed_at,
              watch_closed_by, version) ON reporting.launch_runs TO crm_app;
GRANT UPDATE (status, started_at, finished_at, note, actor_id, result, version) ON reporting.launch_steps TO crm_app;
