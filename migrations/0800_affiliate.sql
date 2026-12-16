-- Module CTV (affiliate): CTV, điều khoản, hồ sơ nhận tiền, link, lượt bấm, quy tắc, ghi nhận đơn, hoa hồng theo dòng
-- đơn, sổ hai vế, kỳ chi, đối soát (kế hoạch 2026-11-18-crm-p2-affiliate.md, Task 281–313; spec 03, 05 mục 4; ADR-24,
-- ADR-29). Chủ dữ liệu: module affiliate. Không khóa ngoại ra ngoài schema (QĐ15: tắt module thì bán hàng không đổi).
-- Pha mở rộng: schema, bảng, hàm mới; ord.orders_v nối cột referral_ref vào cuối (R3).
-- Thứ tự khóa: docs/adr/0046-thu-tu-khoa.md nhóm 12. Mọi đường đổi tiền khóa dòng affiliates của CTV trước.
-- Không đa cấp (spec 03 mục 4): không cột người giới thiệu CTV, không phí tham gia.

-- +goose Up
CREATE SCHEMA affiliate;
GRANT USAGE ON SCHEMA affiliate TO crm_app;

-- Bảng chỉ ghi thêm: chặn sửa, xóa cả với chủ bảng.
-- +goose StatementBegin
CREATE FUNCTION affiliate.append_only() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
    RAISE EXCEPTION 'affiliate.%: append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END
$fn$;
-- +goose StatementEnd

-- (1) Điều khoản có phiên bản; bản đã phát hành không sửa được.
CREATE TABLE affiliate.terms_versions (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    version      text NOT NULL CHECK (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(\.[0-9]{1,2})?$'),
    title        text NOT NULL CHECK (length(title) BETWEEN 1 AND 160),
    body         text NOT NULL CHECK (length(body) BETWEEN 1 AND 50000),
    created_by   uuid NOT NULL,
    created_at   timestamptz NOT NULL DEFAULT now(),
    published_by uuid,
    published_at timestamptz,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, version),
    CHECK ((published_at IS NULL) = (published_by IS NULL))
);
SELECT platform.enable_tenant_rls('affiliate.terms_versions');
GRANT SELECT, INSERT ON affiliate.terms_versions TO crm_app;
GRANT UPDATE (published_at, published_by) ON affiliate.terms_versions TO crm_app;
-- +goose StatementBegin
CREATE FUNCTION affiliate.terms_frozen() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
    IF OLD.published_at IS NOT NULL THEN
        RAISE EXCEPTION 'affiliate.terms_versions: published' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END
$fn$;
-- +goose StatementEnd
CREATE TRIGGER terms_versions_frozen BEFORE UPDATE ON affiliate.terms_versions
    FOR EACH ROW EXECUTE FUNCTION affiliate.terms_frozen();

-- (2) CTV. Mã rỗng tới khi duyệt; SĐT dạng +84… (customer.NormalizePhone), hay ERASED-… sau khi xóa dữ liệu cá nhân.
CREATE TABLE affiliate.affiliates (
    id                   uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id            uuid NOT NULL REFERENCES platform.tenants (id),
    code                 text CHECK (code ~ '^[A-Z0-9]{4,12}$'),
    web_account_id       text CHECK (web_account_id ~ '^[A-Za-z0-9_-]{1,64}$'),
    customer_id          uuid,
    full_name            text NOT NULL CHECK (length(full_name) BETWEEN 1 AND 120),
    phone                text NOT NULL CHECK (length(phone) BETWEEN 8 AND 60),
    email                text NOT NULL DEFAULT '' CHECK (length(email) <= 200),
    tier                 text NOT NULL DEFAULT 'ctv' CHECK (tier IN ('referrer', 'ctv', 'koc', 'strategic')),
    status               text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'active', 'suspended', 'closed', 'rejected')),
    status_reason        text NOT NULL DEFAULT '' CHECK (length(status_reason) <= 500),
    channels             text NOT NULL DEFAULT '' CHECK (length(channels) <= 1000),
    applied_via          text NOT NULL CHECK (applied_via IN ('web', 'staff')),
    terms_version_id     uuid,
    terms_accepted_at    timestamptz,
    identity_method      text CHECK (identity_method IN ('in_person', 'video_call', 'vneid', 'other')),
    identity_note        text NOT NULL DEFAULT '' CHECK (length(identity_note) <= 200),
    identity_verified_at timestamptz,
    identity_verified_by uuid,
    approved_at          timestamptz,
    approved_by          uuid,
    erased_at            timestamptz,
    created_at           timestamptz NOT NULL DEFAULT now(),
    updated_at           timestamptz NOT NULL DEFAULT now(),
    version              bigint NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, id),
    CONSTRAINT affiliates_phone_key UNIQUE (tenant_id, phone),
    FOREIGN KEY (tenant_id, terms_version_id) REFERENCES affiliate.terms_versions (tenant_id, id),
    CHECK (status IN ('pending', 'rejected', 'closed') OR code IS NOT NULL),
    CHECK ((identity_verified_at IS NULL) = (identity_method IS NULL)),
    CHECK ((terms_version_id IS NULL) = (terms_accepted_at IS NULL))
);
SELECT platform.enable_tenant_rls('affiliate.affiliates');
CREATE UNIQUE INDEX affiliates_web_account_key ON affiliate.affiliates (tenant_id, web_account_id)
    WHERE web_account_id IS NOT NULL;
CREATE INDEX affiliates_status ON affiliate.affiliates (tenant_id, status, id);
GRANT SELECT, INSERT, UPDATE ON affiliate.affiliates TO crm_app;

-- Mã không bao giờ cấp lại cho người khác (QĐ38): giữ cả mã đã nghỉ.
CREATE TABLE affiliate.affiliate_codes (
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    code         text NOT NULL CHECK (code ~ '^[A-Z0-9]{4,12}$'),
    affiliate_id uuid NOT NULL,
    active_from  timestamptz NOT NULL,
    retired_at   timestamptz,
    PRIMARY KEY (tenant_id, code),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.affiliate_codes');
CREATE UNIQUE INDEX affiliate_codes_active_key ON affiliate.affiliate_codes (tenant_id, affiliate_id)
    WHERE retired_at IS NULL;
GRANT SELECT, INSERT ON affiliate.affiliate_codes TO crm_app;
GRANT UPDATE (retired_at) ON affiliate.affiliate_codes TO crm_app;

CREATE TABLE affiliate.terms_acceptances (
    id               uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id        uuid NOT NULL REFERENCES platform.tenants (id),
    affiliate_id     uuid NOT NULL,
    terms_version_id uuid NOT NULL,
    via              text NOT NULL CHECK (via IN ('web', 'staff')),
    accepted_at      timestamptz NOT NULL,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, affiliate_id, terms_version_id),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id),
    FOREIGN KEY (tenant_id, terms_version_id) REFERENCES affiliate.terms_versions (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.terms_acceptances');
GRANT SELECT, INSERT ON affiliate.terms_acceptances TO crm_app;
CREATE TRIGGER terms_acceptances_append_only BEFORE UPDATE OR DELETE ON affiliate.terms_acceptances
    FOR EACH ROW EXECUTE FUNCTION affiliate.append_only();

-- (3) Hồ sơ nhận tiền: số định danh, mã số thuế, số tài khoản mã hóa bằng fieldcrypt; chỉ 4 số cuối để hiện che.
CREATE TABLE affiliate.affiliate_payout_profiles (
    tenant_id          uuid NOT NULL REFERENCES platform.tenants (id),
    affiliate_id       uuid NOT NULL,
    id_number_enc      bytea,
    id_number_kid      text NOT NULL DEFAULT '',
    id_number_last4    text NOT NULL DEFAULT '' CHECK (id_number_last4 ~ '^([0-9]{4})?$'),
    tax_code_enc       bytea,
    tax_code_kid       text NOT NULL DEFAULT '',
    tax_code_last4     text NOT NULL DEFAULT '' CHECK (tax_code_last4 ~ '^([0-9]{4})?$'),
    tax_commitment     boolean NOT NULL DEFAULT false,
    bank_bin           text NOT NULL CHECK (bank_bin ~ '^[0-9]{6}$'),
    bank_name          text NOT NULL CHECK (length(bank_name) BETWEEN 1 AND 120),
    bank_account_enc   bytea,
    bank_account_kid   text NOT NULL DEFAULT '',
    bank_account_last4 text NOT NULL DEFAULT '' CHECK (bank_account_last4 ~ '^([0-9]{4})?$'),
    account_holder     text NOT NULL CHECK (length(account_holder) BETWEEN 1 AND 120),
    holder_matches     boolean NOT NULL,
    verified_at        timestamptz,
    verified_by        uuid,
    updated_at         timestamptz NOT NULL,
    version            bigint NOT NULL DEFAULT 1,
    PRIMARY KEY (tenant_id, affiliate_id),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.affiliate_payout_profiles');
GRANT SELECT, INSERT, UPDATE ON affiliate.affiliate_payout_profiles TO crm_app;

-- (4) Link CTV đã lưu và lượt bấm (id do website sinh: gửi lại không thành lượt thứ hai). Không IP, không user agent.
CREATE TABLE affiliate.affiliate_links (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    affiliate_id uuid NOT NULL,
    landing_path text NOT NULL CHECK (landing_path ~ '^/' AND landing_path !~ '^//' AND position(E'\\' IN landing_path) = 0
                                      AND length(landing_path) <= 512),
    label        text NOT NULL DEFAULT '' CHECK (length(label) <= 80),
    created_at   timestamptz NOT NULL,
    archived_at  timestamptz,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.affiliate_links');
CREATE UNIQUE INDEX affiliate_links_path_key ON affiliate.affiliate_links (tenant_id, affiliate_id, landing_path)
    WHERE archived_at IS NULL;
GRANT SELECT, INSERT ON affiliate.affiliate_links TO crm_app;
GRANT UPDATE (archived_at) ON affiliate.affiliate_links TO crm_app;

CREATE TABLE affiliate.affiliate_clicks (
    id                 uuid PRIMARY KEY,
    tenant_id          uuid NOT NULL REFERENCES platform.tenants (id),
    affiliate_id       uuid NOT NULL,
    link_id            uuid,
    code_used          text NOT NULL,
    session_key        bytea NOT NULL CHECK (length(session_key) = 32),
    landing_path       text NOT NULL CHECK (length(landing_path) <= 512),
    ua_class           text NOT NULL CHECK (ua_class IN ('browser', 'inapp_facebook', 'inapp_zalo', 'inapp_other', 'bot')),
    not_counted_reason text NOT NULL DEFAULT '' CHECK (not_counted_reason IN ('', 'duplicate', 'bot', 'rate')),
    clicked_at         timestamptz NOT NULL,
    received_at        timestamptz NOT NULL,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id),
    FOREIGN KEY (tenant_id, link_id) REFERENCES affiliate.affiliate_links (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.affiliate_clicks');
CREATE INDEX affiliate_clicks_affiliate ON affiliate.affiliate_clicks (tenant_id, affiliate_id, clicked_at);
CREATE INDEX affiliate_clicks_session ON affiliate.affiliate_clicks (tenant_id, session_key, clicked_at);
CREATE INDEX affiliate_clicks_age ON affiliate.affiliate_clicks (tenant_id, clicked_at);
GRANT SELECT, INSERT, DELETE ON affiliate.affiliate_clicks TO crm_app;

-- (5) Quy tắc hoa hồng có phiên bản: riêng CTV (kèm sản phẩm/danh mục tùy chọn, có ngày bắt đầu và kết thúc = chiến
-- dịch) → sản phẩm/danh mục → nhóm CTV → mặc định. Quy tắc đã duyệt chỉ được rút ngắn hay ngừng.
CREATE TABLE affiliate.commission_rules (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    rule_key     uuid NOT NULL,
    rule_version int NOT NULL CHECK (rule_version >= 1),
    name         text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    scope        text NOT NULL CHECK (scope IN ('affiliate', 'product', 'tier', 'default')),
    affiliate_id uuid,
    product_id   uuid,
    category_id  uuid,
    tier         text CHECK (tier IN ('referrer', 'ctv', 'koc', 'strategic')),
    rate_bp      int NOT NULL CHECK (rate_bp BETWEEN 0 AND 3000),
    valid_from   timestamptz,
    valid_to     timestamptz,
    status       text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'retired')),
    created_by   uuid NOT NULL,
    created_at   timestamptz NOT NULL,
    approved_by  uuid,
    approved_at  timestamptz,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, rule_key, rule_version),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id),
    CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from),
    CHECK (status <> 'approved' OR (valid_from IS NOT NULL AND approved_by IS NOT NULL AND approved_at IS NOT NULL)),
    CONSTRAINT commission_rules_shape CHECK (
        num_nonnulls(product_id, category_id) <= 1 AND CASE scope
            WHEN 'affiliate' THEN affiliate_id IS NOT NULL AND tier IS NULL
            WHEN 'product' THEN affiliate_id IS NULL AND num_nonnulls(product_id, category_id) = 1
            WHEN 'tier' THEN tier IS NOT NULL AND num_nonnulls(affiliate_id, product_id, category_id) = 0
            ELSE num_nonnulls(affiliate_id, product_id, category_id, tier) = 0
        END)
);
SELECT platform.enable_tenant_rls('affiliate.commission_rules');
GRANT SELECT, INSERT ON affiliate.commission_rules TO crm_app;
GRANT UPDATE (valid_from, valid_to, status, approved_by, approved_at) ON affiliate.commission_rules TO crm_app;
-- +goose StatementBegin
CREATE FUNCTION affiliate.rules_frozen() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
BEGIN
    IF OLD.status <> 'draft' AND (
        (NEW.rule_key, NEW.rule_version, NEW.scope, NEW.affiliate_id, NEW.product_id, NEW.category_id, NEW.tier,
         NEW.rate_bp, NEW.valid_from, NEW.approved_by, NEW.approved_at)
        IS DISTINCT FROM
        (OLD.rule_key, OLD.rule_version, OLD.scope, OLD.affiliate_id, OLD.product_id, OLD.category_id, OLD.tier,
         OLD.rate_bp, OLD.valid_from, OLD.approved_by, OLD.approved_at)
        OR NEW.status = 'draft'
        OR (OLD.valid_to IS NOT NULL AND (NEW.valid_to IS NULL OR NEW.valid_to > OLD.valid_to))) THEN
        RAISE EXCEPTION 'affiliate.commission_rules: immutable' USING ERRCODE = 'restrict_violation';
    END IF;
    RETURN NEW;
END
$fn$;
-- +goose StatementEnd
CREATE TRIGGER commission_rules_frozen BEFORE UPDATE ON affiliate.commission_rules
    FOR EACH ROW EXECUTE FUNCTION affiliate.rules_frozen();

-- (6) Ghi nhận: mỗi đơn tối đa một CTV. model, window_days là bản chụp cài đặt lúc gắn.
CREATE TABLE affiliate.affiliate_attributions (
    id            uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id     uuid NOT NULL REFERENCES platform.tenants (id),
    seller_id     uuid NOT NULL,
    order_id      uuid NOT NULL,
    affiliate_id  uuid NOT NULL,
    source_type   text NOT NULL CHECK (source_type IN ('link', 'code', 'proxy_order', 'exchange', 'staff')),
    click_id      uuid,
    evidence      jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(evidence) = 'object' AND octet_length(evidence::text) <= 4096),
    model         text NOT NULL CHECK (model IN ('last_click', 'first_click')),
    window_days   int NOT NULL CHECK (window_days BETWEEN 1 AND 30),
    review_status text NOT NULL DEFAULT 'ok' CHECK (review_status IN ('ok', 'held', 'rejected')),
    review_reason text NOT NULL DEFAULT ''
        CHECK (review_reason IN ('', 'self_purchase', 'same_address', 'burst', 'manual', 'seller_not_enrolled')),
    reviewed_by   uuid,
    reviewed_at   timestamptz,
    attributed_at timestamptz NOT NULL,
    rule_at       timestamptz NOT NULL,
    updated_at    timestamptz NOT NULL,
    version       bigint NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, id),
    CONSTRAINT affiliate_attributions_order_key UNIQUE (tenant_id, seller_id, order_id),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.affiliate_attributions');
CREATE INDEX affiliate_attributions_affiliate ON affiliate.affiliate_attributions (tenant_id, affiliate_id, attributed_at);
CREATE INDEX affiliate_attributions_review ON affiliate.affiliate_attributions (tenant_id, review_status, id);
GRANT SELECT, INSERT, UPDATE ON affiliate.affiliate_attributions TO crm_app;

-- (7) Hoa hồng theo dòng đơn, có bản chụp quy tắc. amount rỗng: chưa có quy tắc khớp (QĐ39).
CREATE TABLE affiliate.commissions (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id       uuid NOT NULL REFERENCES platform.tenants (id),
    seller_id       uuid NOT NULL,
    order_id        uuid NOT NULL,
    order_item_id   uuid NOT NULL,
    affiliate_id    uuid NOT NULL,
    attribution_id  uuid NOT NULL,
    rule_id         uuid,
    quantity        int NOT NULL CHECK (quantity > 0),
    eligible_amount bigint NOT NULL CHECK (eligible_amount BETWEEN 0 AND 9007199254740991),
    rate_bp         int CHECK (rate_bp BETWEEN 0 AND 3000),
    amount          bigint CHECK (amount BETWEEN 0 AND 9007199254740991),
    reversed_amount bigint NOT NULL DEFAULT 0,
    returned_qty    int NOT NULL DEFAULT 0,
    accrual_seq     int NOT NULL DEFAULT 0,
    status          text NOT NULL DEFAULT 'estimated'
        CHECK (status IN ('estimated', 'pending', 'approved', 'paid', 'cancelled')),
    cancel_reason   text NOT NULL DEFAULT '' CHECK (cancel_reason IN ('', 'order_cancelled', 'returned_before_delivery',
        'fully_returned', 'attribution_rejected', 'attribution_changed', 'line_removed')),
    delivered_at    timestamptz,
    approve_after   timestamptz,
    approved_at     timestamptz,
    paid_at         timestamptz,
    created_at      timestamptz NOT NULL,
    updated_at      timestamptz NOT NULL,
    UNIQUE (tenant_id, id),
    CONSTRAINT commissions_item_key UNIQUE (tenant_id, seller_id, order_item_id, affiliate_id),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id),
    FOREIGN KEY (tenant_id, attribution_id) REFERENCES affiliate.affiliate_attributions (tenant_id, id),
    FOREIGN KEY (tenant_id, rule_id) REFERENCES affiliate.commission_rules (tenant_id, id),
    CHECK (reversed_amount BETWEEN 0 AND coalesce(amount, 0)),
    CHECK (returned_qty BETWEEN 0 AND quantity),
    CHECK (num_nulls(amount, rate_bp, rule_id) IN (0, 3)),
    CHECK (amount IS NOT NULL OR status IN ('estimated', 'cancelled')),
    CHECK (status <> 'pending' OR approve_after IS NOT NULL),
    CHECK ((status = 'cancelled') = (cancel_reason <> ''))
);
SELECT platform.enable_tenant_rls('affiliate.commissions');
CREATE INDEX commissions_order ON affiliate.commissions (tenant_id, order_id);
CREATE INDEX commissions_affiliate ON affiliate.commissions (tenant_id, affiliate_id, status);
CREATE INDEX commissions_due ON affiliate.commissions (tenant_id, approve_after) WHERE status = 'pending';
GRANT SELECT, INSERT, UPDATE ON affiliate.commissions TO crm_app;

-- (8) Kỳ chi của shop và khoản của từng CTV.
CREATE TABLE affiliate.payout_runs (
    id          uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id   uuid NOT NULL REFERENCES platform.tenants (id),
    period      text NOT NULL CHECK (period ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
    kind        text NOT NULL CHECK (kind IN ('trial', 'real')),
    status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'closed', 'cancelled')),
    cutoff_at   timestamptz NOT NULL,
    threshold   bigint NOT NULL CHECK (threshold >= 0),
    tax_policy  jsonb NOT NULL,
    prepared_by uuid NOT NULL,
    prepared_at timestamptz NOT NULL,
    approved_by uuid,
    approved_at timestamptz,
    exported_at timestamptz,
    note        text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
    closed_at   timestamptz,
    version     bigint NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.payout_runs');
CREATE UNIQUE INDEX payout_runs_period_key ON affiliate.payout_runs (tenant_id, period, kind) WHERE status <> 'cancelled';
GRANT SELECT, INSERT, UPDATE ON affiliate.payout_runs TO crm_app;

CREATE TABLE affiliate.payouts (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id       uuid NOT NULL REFERENCES platform.tenants (id),
    run_id          uuid NOT NULL,
    affiliate_id    uuid NOT NULL,
    trial           boolean NOT NULL,
    gross           bigint NOT NULL,
    tax_withheld    bigint NOT NULL DEFAULT 0 CHECK (tax_withheld >= 0),
    net             bigint NOT NULL,
    status          text NOT NULL CHECK (status IN ('draft', 'blocked', 'carried', 'approved', 'paid', 'failed')),
    blocked_reasons text[] NOT NULL DEFAULT '{}',
    carry_reason    text NOT NULL DEFAULT '' CHECK (carry_reason IN ('', 'below_threshold', 'negative_balance', 'zero')),
    bank_reference  text CHECK (length(bank_reference) BETWEEN 1 AND 64),
    paid_at         timestamptz,
    recorded_by     uuid,
    failed_reason   text NOT NULL DEFAULT '' CHECK (length(failed_reason) <= 500),
    version         bigint NOT NULL DEFAULT 1,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, run_id) REFERENCES affiliate.payout_runs (tenant_id, id),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id),
    CHECK (net = gross - tax_withheld),
    CHECK (status NOT IN ('draft', 'approved', 'paid') OR gross > 0),
    CHECK ((status = 'paid') = (bank_reference IS NOT NULL AND paid_at IS NOT NULL AND recorded_by IS NOT NULL)),
    CHECK (NOT trial OR status NOT IN ('approved', 'paid'))
);
SELECT platform.enable_tenant_rls('affiliate.payouts');
CREATE UNIQUE INDEX payouts_run_affiliate_key ON affiliate.payouts (tenant_id, run_id, affiliate_id);
CREATE INDEX payouts_affiliate ON affiliate.payouts (tenant_id, affiliate_id);
GRANT SELECT, INSERT, UPDATE, DELETE ON affiliate.payouts TO crm_app;

-- (9) Sổ hai vế (ADR-24), chỉ ghi thêm: mỗi bút toán ≥ 2 dòng, tổng 0, mọi dòng cùng CTV; kiểm lúc commit.
CREATE TABLE affiliate.affiliate_transfers (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id       uuid NOT NULL REFERENCES platform.tenants (id),
    affiliate_id    uuid NOT NULL,
    kind            text NOT NULL CHECK (kind IN ('accrual', 'approve', 'reversal', 'clawback', 'adjustment', 'payout')),
    commission_id   uuid,
    payout_id       uuid,
    reason          text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
    actor_type      text NOT NULL CHECK (actor_type IN ('staff', 'system')),
    actor_id        uuid,
    idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 3 AND 200),
    created_at      timestamptz NOT NULL,
    UNIQUE (tenant_id, id),
    CONSTRAINT affiliate_transfers_key UNIQUE (tenant_id, idempotency_key),
    FOREIGN KEY (tenant_id, affiliate_id) REFERENCES affiliate.affiliates (tenant_id, id),
    FOREIGN KEY (tenant_id, commission_id) REFERENCES affiliate.commissions (tenant_id, id),
    FOREIGN KEY (tenant_id, payout_id) REFERENCES affiliate.payouts (tenant_id, id),
    CHECK ((actor_type = 'staff') = (actor_id IS NOT NULL)),
    CHECK (kind <> 'adjustment' OR (actor_type = 'staff' AND length(reason) >= 10)),
    CHECK (CASE kind WHEN 'adjustment' THEN num_nonnulls(commission_id, payout_id) = 0
                     WHEN 'payout' THEN payout_id IS NOT NULL AND commission_id IS NULL
                     ELSE commission_id IS NOT NULL AND payout_id IS NULL END)
);
SELECT platform.enable_tenant_rls('affiliate.affiliate_transfers');
CREATE INDEX affiliate_transfers_commission ON affiliate.affiliate_transfers (tenant_id, commission_id);
GRANT SELECT, INSERT ON affiliate.affiliate_transfers TO crm_app;

CREATE TABLE affiliate.affiliate_ledger_entries (
    id           uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id    uuid NOT NULL REFERENCES platform.tenants (id),
    transfer_id  uuid NOT NULL,
    affiliate_id uuid NOT NULL,
    account      text NOT NULL CHECK (account IN ('accrued', 'pending', 'approved', 'paid', 'tax_withheld')),
    amount       bigint NOT NULL CHECK (amount <> 0 AND abs(amount) <= 9007199254740991),
    created_at   timestamptz NOT NULL,
    UNIQUE (tenant_id, id),
    UNIQUE (tenant_id, transfer_id, account),
    FOREIGN KEY (tenant_id, transfer_id) REFERENCES affiliate.affiliate_transfers (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.affiliate_ledger_entries');
CREATE INDEX affiliate_ledger_entries_account
    ON affiliate.affiliate_ledger_entries (tenant_id, affiliate_id, account, created_at);
GRANT SELECT, INSERT ON affiliate.affiliate_ledger_entries TO crm_app;

CREATE TRIGGER affiliate_transfers_append_only BEFORE UPDATE OR DELETE ON affiliate.affiliate_transfers
    FOR EACH ROW EXECUTE FUNCTION affiliate.append_only();
CREATE TRIGGER affiliate_ledger_entries_append_only BEFORE UPDATE OR DELETE ON affiliate.affiliate_ledger_entries
    FOR EACH ROW EXECUTE FUNCTION affiliate.append_only();
-- +goose StatementBegin
CREATE FUNCTION affiliate.transfer_balanced() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $fn$
DECLARE
    tid   uuid;
    n     bigint;
    s     numeric;
    other bigint;
BEGIN
    IF TG_TABLE_NAME = 'affiliate_transfers' THEN
        tid := NEW.id;
    ELSE
        tid := NEW.transfer_id;
    END IF;
    SELECT count(*), coalesce(sum(e.amount), 0), count(*) FILTER (WHERE e.affiliate_id <> t.affiliate_id)
    INTO n, s, other
    FROM affiliate.affiliate_ledger_entries e
    JOIN affiliate.affiliate_transfers t ON t.tenant_id = e.tenant_id AND t.id = e.transfer_id
    WHERE e.tenant_id = NEW.tenant_id AND e.transfer_id = tid;
    IF n < 2 OR s <> 0 OR other <> 0 THEN
        RAISE EXCEPTION 'affiliate: bút toán % không cân (% dòng, tổng %, % dòng khác CTV)', tid, n, s, other
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NULL;
END
$fn$;
-- +goose StatementEnd
CREATE CONSTRAINT TRIGGER affiliate_transfers_balanced AFTER INSERT ON affiliate.affiliate_transfers
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION affiliate.transfer_balanced();
CREATE CONSTRAINT TRIGGER affiliate_ledger_entries_balanced AFTER INSERT ON affiliate.affiliate_ledger_entries
    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION affiliate.transfer_balanced();

-- (10) Dòng sổ nằm trong khoản chi. Một dòng sổ chỉ thuộc một khoản thật chưa nhả; kỳ thử không giữ chỗ (QĐ17).
CREATE TABLE affiliate.payout_items (
    id              uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id       uuid NOT NULL REFERENCES platform.tenants (id),
    payout_id       uuid NOT NULL,
    ledger_entry_id uuid NOT NULL,
    amount          bigint NOT NULL,
    trial           boolean NOT NULL,
    released_at     timestamptz,
    UNIQUE (tenant_id, id),
    FOREIGN KEY (tenant_id, payout_id) REFERENCES affiliate.payouts (tenant_id, id) ON DELETE CASCADE,
    FOREIGN KEY (tenant_id, ledger_entry_id) REFERENCES affiliate.affiliate_ledger_entries (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.payout_items');
CREATE UNIQUE INDEX payout_items_entry_key ON affiliate.payout_items (tenant_id, ledger_entry_id)
    WHERE released_at IS NULL AND NOT trial;
CREATE INDEX payout_items_payout ON affiliate.payout_items (tenant_id, payout_id);
GRANT SELECT, INSERT, DELETE ON affiliate.payout_items TO crm_app;
GRANT UPDATE (released_at) ON affiliate.payout_items TO crm_app;

-- (11) Kết quả đối soát đêm (chỉ mã và số).
CREATE TABLE affiliate.reconcile_runs (
    id        uuid PRIMARY KEY DEFAULT uuidv7(),
    tenant_id uuid NOT NULL REFERENCES platform.tenants (id),
    ran_at    timestamptz NOT NULL,
    ok        boolean NOT NULL,
    findings  jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(findings) = 'array'),
    UNIQUE (tenant_id, id)
);
SELECT platform.enable_tenant_rls('affiliate.reconcile_runs');
CREATE INDEX reconcile_runs_ran ON affiliate.reconcile_runs (tenant_id, ran_at DESC);
GRANT SELECT, INSERT ON affiliate.reconcile_runs TO crm_app;
CREATE TRIGGER reconcile_runs_append_only BEFORE UPDATE OR DELETE ON affiliate.reconcile_runs
    FOR EACH ROW EXECUTE FUNCTION affiliate.append_only();

-- (12) Module CTV đọc mã giới thiệu thô của đơn qua view (R3: chỉ nối cuối).
CREATE OR REPLACE VIEW ord.orders_v WITH (security_invoker = true) AS
SELECT id, tenant_id, code, seller_id, customer_id, status, channel, grand_total, cod_amount, current_shipment_id,
       created_at,
       pending_reason, packing_status, payment_status, channel_account_id, traffic_source_id, conversation_id,
       external_ref, order_type, warehouse_id, ship_phone, address_complete, subtotal, line_discount_total,
       order_discount, coupon_discount, discount_total, shipping_fee_charged, prepaid_total, created_by, care_by,
       confirmed_at, cancelled_at, cancel_reason, draft_expires_at, duplicate_suspect, version,
       ship_phone_reversed, updated_at, cancelled_via_carrier, referral_ref
FROM ord.orders;
