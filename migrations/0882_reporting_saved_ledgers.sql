-- Sổ kế toán đã lưu (docs/plan/ke-toan.md việc 3). Pha mở rộng: thêm một bảng, index, GRANT.
-- - reporting.saved_ledgers: một sổ doanh thu (S1a, S2a, S2b) kèm bộ lọc và toàn bộ số liệu lúc lưu. Sổ đã lưu không đổi
--   số khi đơn đổi sau đó, nên bảng chỉ ghi thêm: crm_app chỉ có SELECT, INSERT.
-- - full_scope: lúc lưu người lưu xem được mọi Page (report.sales.read toàn shop); không thì page_ids là các Page lúc lưu.
--   Người xem được mọi Page mở được mọi sổ. Người chỉ có vài Page chỉ mở được sổ do chính mình lưu, và chỉ khi quyền
--   hiện tại còn phủ hết page_ids (bị thu quyền sau khi lưu thì không mở lại được).
-- - seller_id, saved_by là bản ghi lịch sử, không khóa ngoại sang module khác (như report_runs).
-- - Thứ tự khóa: ADR-46 nhóm 12a, ngay sau stock_daily_snapshots. Bảng chỉ chèn dòng mới, không khóa dòng có sẵn.

-- +goose Up
CREATE TABLE reporting.saved_ledgers (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    seller_id    uuid NOT NULL,
    ledger       text NOT NULL CHECK (ledger IN ('s1a', 's2a', 's2b')),
    period_from  date NOT NULL,
    period_to    date NOT NULL,
    channels     text[] NOT NULL DEFAULT '{}',
    -- Thuế suất tính bằng phần vạn (1% là 100).
    vat_rate     int CHECK (vat_rate BETWEEN 0 AND 10000),
    pit_rate     int CHECK (pit_rate BETWEEN 0 AND 10000),
    industry     text NOT NULL DEFAULT '' CHECK (char_length(industry) <= 200),
    row_count    int NOT NULL CHECK (row_count >= 0),
    total_amount bigint NOT NULL,
    total_vat    bigint,
    total_pit    bigint,
    result       jsonb NOT NULL,
    full_scope   boolean NOT NULL,
    page_ids     uuid[] NOT NULL DEFAULT '{}',
    saved_by     uuid NOT NULL,
    saved_at     timestamptz NOT NULL DEFAULT now(),
    UNIQUE (tenant_id, id),
    CONSTRAINT saved_ledgers_period_check CHECK (period_from <= period_to),
    -- Sổ cả shop không ghi Page; sổ theo Page ghi đủ các Page lúc lưu.
    CONSTRAINT saved_ledgers_scope_check CHECK (full_scope = (cardinality(page_ids) = 0)),
    -- S1a không có thuế; S2a có GTGT và TNCN; S2b chỉ có GTGT.
    CONSTRAINT saved_ledgers_vat_check CHECK ((ledger = 's1a') = (vat_rate IS NULL)),
    CONSTRAINT saved_ledgers_pit_check CHECK ((ledger = 's2a') = (pit_rate IS NOT NULL)),
    CONSTRAINT saved_ledgers_total_vat_check CHECK ((vat_rate IS NULL) = (total_vat IS NULL)),
    CONSTRAINT saved_ledgers_total_pit_check CHECK ((pit_rate IS NULL) = (total_pit IS NULL))
);
SELECT platform.enable_tenant_rls('reporting.saved_ledgers');
CREATE INDEX saved_ledgers_recent ON reporting.saved_ledgers (tenant_id, saved_at DESC, id DESC);
GRANT SELECT, INSERT ON reporting.saved_ledgers TO crm_app;
