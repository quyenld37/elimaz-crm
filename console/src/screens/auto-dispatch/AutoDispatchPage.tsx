// Tự gửi hãng /settings/auto-dispatch (Task 580; đề xuất docs/superpowers/plans/2026-11-29-crm-tu-gui-hang-de-xuat.md
// mục 1–3): công tắc toàn shop / theo hãng / theo kênh, chạy thử bóng, thời gian giữ đơn, khung giờ và giờ chốt, thẻ
// chặn/ưu tiên, ngưỡng từng luật, nhật ký đổi cài đặt. Ghi cả bộ kèm version (409 → tải lại); máy chủ kiểm khoảng
// (422). Bật gửi thật (hết chạy bóng) cần quyền fulfillment.auto_dispatch.go_live (chỉ Chủ). Thẻ trạng thái từng hãng
// (cầu dao, nút Mở lại chỉ Chủ) ở BreakerCard.tsx (Task 602).
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import {
  getAutoDispatchSettings,
  getMe,
  listAutoDispatchChanges,
  updateAutoDispatchSettings,
  type AutoDispatchRuleDef,
  type AutoDispatchSettings,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { hasPermission } from "../../app/nav";
import { queryKey } from "../../app/queryClient";
import { Button, ErrorState, LoadingState, Notice, PageHeader, Stack, StatusChip, Tabs, confirm } from "../../ui";
import { RefusalBox } from "../staff/staffData";
import {
  CARRIER_LABELS,
  CHANGES_KEY,
  CHANNEL_LABELS,
  SETTINGS_KEY,
  describeChange,
  toForm,
  toRequest,
  unitText,
  validate,
  type Form,
} from "./autoDispatchData";
import { BreakerCard } from "./BreakerCard";
import { ShadowReport } from "./ShadowReport";
import { exampleFor } from "../carriers/carrierRules";
import "../carriers/carriers.css";

const settingsKey = queryKey(SETTINGS_KEY);
const changesKey = queryKey(CHANGES_KEY);
const GO_LIVE = "fulfillment.auto_dispatch.go_live";

const LEVEL_TEXT: Readonly<Record<string, string>> = { block: "Chặn", warn: "Cảnh báo", priority: "Ưu tiên" };

function Check({
  label,
  checked,
  disabled = false,
  hint,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled?: boolean;
  hint?: string;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="ad-check">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => {
          onChange(e.target.checked);
        }}
      />
      <span className="ad-check-t">
        {label}
        {hint !== undefined && <span className="small muted">{hint}</span>}
      </span>
    </label>
  );
}

function NumberField({
  label,
  unit,
  value,
  error,
  onChange,
}: {
  label: string;
  unit: string;
  value: string;
  error: string | undefined;
  onChange: (v: string) => void;
}) {
  return (
    <div className="field">
      <span aria-hidden="true">{label}</span>
      <span className="unit">
        <input
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
          inputMode="decimal"
          className={error === undefined ? "input" : "input is-err"}
          {...(error === undefined ? {} : { "aria-invalid": true })}
          aria-label={`${label} (${unit})`}
          placeholder={exampleFor(unit)}
        />
        <span>{unit}</span>
      </span>
      {error !== undefined && <span className="field-err">{error}</span>}
    </div>
  );
}

function TimeField({
  label,
  value,
  error,
  disabled = false,
  onChange,
}: {
  label: string;
  value: string;
  error: string | undefined;
  disabled?: boolean;
  onChange: (v: string) => void;
}) {
  return (
    <div className="field">
      <span aria-hidden="true">{label}</span>
      <input
        type="time"
        className={error === undefined ? "input" : "input is-err"}
        aria-label={label}
        {...(error === undefined ? {} : { "aria-invalid": true })}
        disabled={disabled}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
        }}
      />
      {error !== undefined && <span className="field-err">{error}</span>}
    </div>
  );
}

function StateNotice({ f }: { f: Form }) {
  if (!f.enabled) {
    return (
      <Notice tone="info" title="Tự gửi đang tắt.">
        Mọi đơn vẫn gửi tay như trước.
      </Notice>
    );
  }
  // Chạy thử bóng: chip "Chạy thử bóng" cạnh tiêu đề đã báo, không thêm khung vàng (ux-0312 điểm 6).
  if (f.shadow) return null;
  return (
    <Notice tone="ok" title="Đang tự gửi thật.">
      Đơn đủ điều kiện sẽ được tạo vận đơn ở Viettel Post theo từng lô.
    </Notice>
  );
}

/** Chip trạng thái đã lưu cạnh tiêu đề trang (câu giải thích ở khung báo của thẻ Cài đặt). */
function HeaderChip({ s }: { s: AutoDispatchSettings }) {
  if (!s.enabled) return <StatusChip tone="off">Đang tắt</StatusChip>;
  if (s.shadow) return <StatusChip tone="attention">Chạy thử bóng</StatusChip>;
  return <StatusChip tone="current">Đang gửi thật</StatusChip>;
}

function RuleRow({
  def,
  f,
  errors,
  set,
}: {
  def: AutoDispatchRuleDef;
  f: Form;
  errors: Record<string, string>;
  set: (fn: (x: Form) => Form) => void;
}) {
  const r = f.rules[def.code];
  if (r === undefined) return null;
  return (
    <div className="stack ad-rule">
      <div className="row-between">
        <Check
          label={`${def.code} — ${def.title}`}
          checked={r.enabled}
          onChange={(v) => {
            set((x) => ({ ...x, rules: { ...x.rules, [def.code]: { ...r, enabled: v } } }));
          }}
        />
        <StatusChip tone="off">{LEVEL_TEXT[def.level] ?? def.level}</StatusChip>
      </div>
      {def.params.length > 0 && (
        <div className="set-g">
          {def.params.map((p) => (
            <NumberField
              key={p.key}
              label={`${def.code}: ${p.label}`}
              unit={unitText(p.unit)}
              value={r.params[p.key] ?? ""}
              error={errors[`rule.${def.code}.${p.key}`]}
              onChange={(v) => {
                set((x) => ({
                  ...x,
                  rules: { ...x.rules, [def.code]: { ...r, params: { ...r.params, [p.key]: v } } },
                }));
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}

interface SettingsFormProps {
  s: AutoDispatchSettings;
  /** Thẻ trạng thái từng hãng, đặt ngay dưới câu báo trạng thái (câu báo theo form đang sửa). */
  breaker: ReactNode;
  canGoLive: boolean;
  /** "Đã lưu" giữ ở trang: form dựng lại theo version mới sau khi lưu. */
  saved: boolean;
  setSaved: (v: boolean) => void;
}

function SettingsForm({ s, breaker, canGoLive, saved, setSaved }: SettingsFormProps) {
  const qc = useQueryClient();
  const initial = toForm(s);
  const [f, setF] = useState<Form>(initial);
  const save = useWriteAction((key, body: ReturnType<typeof toRequest>) =>
    unwrap(updateAutoDispatchSettings({ body, headers: { "Idempotency-Key": key } })),
  );
  const errors = validate(f, s.catalog);
  const changed = JSON.stringify(f) !== JSON.stringify(initial);
  const set = (fn: (x: Form) => Form) => {
    setSaved(false);
    setF(fn);
  };
  const onSave = async () => {
    // G8: tắt "Chạy thử bóng" (bắt đầu gửi thật) thì hỏi xác nhận trước khi lưu.
    if (s.shadow && !f.shadow && f.enabled) {
      const ok = await confirm({
        title: "Bắt đầu gửi thật?",
        body: "Từ lô tới, đơn Website đủ điều kiện sẽ được tạo vận đơn thật ở hãng, không cần nhân viên bấm.",
        tone: "warn",
        confirmLabel: "Lưu và gửi thật",
        cancelLabel: "Quay lại",
      });
      if (!ok) return;
    }
    const r = await save.run(toRequest(f, s));
    if (!r.ok) return;
    setSaved(true);
    qc.setQueryData(settingsKey, r.data);
    void qc.invalidateQueries({ queryKey: changesKey });
  };
  const groups = [...new Set(s.catalog.map((d) => d.group))];
  const conflict = save.error instanceof ApiError && save.error.code === "version_conflict";
  const wasLive = s.enabled && !s.shadow;
  // Chuyển sang gửi thật cần quyền Chủ: ô "chạy thử bóng" khóa ở trạng thái bóng khi thiếu quyền.
  const shadowLocked = !canGoLive && !wasLive && f.shadow;
  return (
    <>
      <StateNotice f={f} />
      {breaker}
      <section className="card" aria-label="Bật tự gửi">
        <div className="row-between">
          <h2>Bật tự gửi</h2>
          {s.version === 0 && <span className="small muted">Đang dùng mặc định (chưa lưu lần nào)</span>}
        </div>
        <div className="stack">
          <Check
            label="Tự gửi toàn shop"
            checked={f.enabled}
            hint="Tắt là dừng ngay; đơn vẫn xếp hàng, bật lại thì đi tiếp."
            onChange={(v) => {
              set((x) => ({ ...x, enabled: v }));
            }}
          />
          <Check
            label="Chạy thử bóng"
            checked={f.shadow}
            disabled={shadowLocked}
            hint={
              shadowLocked
                ? "Chỉ ghi quyết định, không gửi thật. Chỉ Chủ được bật gửi thật."
                : "Chỉ ghi quyết định, không gửi thật."
            }
            onChange={(v) => {
              set((x) => ({ ...x, shadow: v }));
            }}
          />
          <Stack gap="sm">
            <h3>Hãng</h3>
            {Object.keys(f.carriers).map((k) => (
              <Check
                key={k}
                label={CARRIER_LABELS[k] ?? k}
                checked={f.carriers[k] === true}
                onChange={(v) => {
                  set((x) => ({ ...x, carriers: { ...x.carriers, [k]: v } }));
                }}
              />
            ))}
            <p className="hint">Hãng khác chưa có API trong CRM: gửi tay.</p>
          </Stack>
          <Stack gap="sm">
            <h3>Kênh</h3>
            {Object.keys(f.channels).map((k) => (
              <Check
                key={k}
                label={CHANNEL_LABELS[k] ?? k}
                checked={f.channels[k] === true}
                onChange={(v) => {
                  set((x) => ({ ...x, channels: { ...x.channels, [k]: v } }));
                }}
              />
            ))}
            <p className="hint">Đơn từ hộp chat và đơn tạo tay chưa bật tự gửi: gửi tay như trước.</p>
          </Stack>
        </div>
      </section>
      <section className="card" aria-label="Giữ đơn và lô gửi">
        <h2>Giữ đơn, khung giờ và lô gửi</h2>
        <div className="set-g">
          <NumberField
            label="Giữ đơn trước khi tự gửi"
            unit="phút"
            value={f.holdMinutes}
            error={errors.holdMinutes}
            onChange={(v) => {
              set((x) => ({ ...x, holdMinutes: v }));
            }}
          />
          <NumberField
            label="Giữ đơn đã trả trước đủ"
            unit="phút"
            value={f.prepaidHoldMinutes}
            error={errors.prepaidHoldMinutes}
            onChange={(v) => {
              set((x) => ({ ...x, prepaidHoldMinutes: v }));
            }}
          />
          <NumberField
            label="Chu kỳ lô gửi"
            unit="phút"
            value={f.batchEveryMinutes}
            error={errors.batchEveryMinutes}
            onChange={(v) => {
              set((x) => ({ ...x, batchEveryMinutes: v }));
            }}
          />
          <TimeField
            label="Bắt đầu gửi từ"
            value={f.workStart}
            error={errors.workStart}
            onChange={(v) => {
              set((x) => ({ ...x, workStart: v }));
            }}
          />
          <TimeField
            label="Ngừng gửi lúc"
            value={f.workEnd}
            error={errors.workEnd}
            onChange={(v) => {
              set((x) => ({ ...x, workEnd: v }));
            }}
          />
        </div>
        <div className="stack">
          <Check
            label="Gửi cả Chủ nhật"
            checked={f.workOnSunday}
            onChange={(v) => {
              set((x) => ({ ...x, workOnSunday: v }));
            }}
          />
          <Check
            label="Có lô cuối trước giờ chốt"
            checked={f.cutoffOn}
            hint="Chốt giờ sau khi chạy thử bóng và hỏi hãng giờ lấy hàng."
            onChange={(v) => {
              set((x) => ({ ...x, cutoffOn: v }));
            }}
          />
          {f.cutoffOn && (
            <TimeField
              label="Giờ chốt"
              value={f.cutoff}
              error={errors.cutoff}
              onChange={(v) => {
                set((x) => ({ ...x, cutoff: v }));
              }}
            />
          )}
        </div>
      </section>
      <section className="card" aria-label="Thẻ khách">
        <h2>Thẻ khách</h2>
        <div className="set-g">
          {(["blockTags", "trustTags"] as const).map((key) => (
            <div className="field" key={key}>
              <span aria-hidden="true">
                {key === "blockTags" ? "Thẻ chặn tự gửi (luật K3)" : "Thẻ khách quen (luật K9)"}
              </span>
              <input
                className={errors[key] === undefined ? "input" : "input is-err"}
                aria-label={key === "blockTags" ? "Thẻ chặn tự gửi" : "Thẻ khách quen"}
                placeholder={key === "blockTags" ? "VD: bom hàng, khách khó" : "VD: khách quen, VIP"}
                {...(errors[key] === undefined ? {} : { "aria-invalid": true })}
                value={f[key]}
                onChange={(e) => {
                  set((x) => ({ ...x, [key]: e.target.value }));
                }}
              />
              {errors[key] !== undefined && <span className="field-err">{errors[key]}</span>}
            </div>
          ))}
        </div>
        <p className="hint">Nhiều thẻ cách nhau bằng dấu phẩy, đúng tên thẻ khách.</p>
      </section>
      <section className="card" aria-label="Bộ luật">
        <h2>Bộ luật chấm đơn</h2>
        <p className="hint">
          Luật “Chặn” đưa đơn vào danh sách Cần duyệt; “Cảnh báo” vẫn tự gửi kèm nhãn; “Ưu tiên” nới luật khác.
        </p>
        {groups.map((g) => (
          <div key={g}>
            <h3>{g}</h3>
            {s.catalog
              .filter((d) => d.group === g)
              .map((d) => (
                <RuleRow key={d.code} def={d} f={f} errors={errors} set={set} />
              ))}
          </div>
        ))}
      </section>
      <div className="savebar">
        <Button
          variant="secondary"
          disabled={!changed}
          onClick={() => {
            setSaved(false);
            setF(initial);
          }}
        >
          Hoàn tác thay đổi
        </Button>
        <Button
          variant="primary"
          loading={save.pending}
          loadingLabel="Đang lưu"
          disabled={!changed || Object.keys(errors).length > 0}
          onClick={() => {
            void onSave();
          }}
        >
          Lưu cài đặt
        </Button>
      </div>
      {saved && (
        <p className="small ok-text" role="status">
          Đã lưu cài đặt.
        </p>
      )}
      {save.error !== null &&
        (conflict ? (
          <RefusalBox
            error={save.error}
            message={save.message}
            conflictTitle="Cài đặt vừa được người khác sửa — tải lại"
            onReload={() => {
              void qc.invalidateQueries({ queryKey: settingsKey });
            }}
          />
        ) : (
          <RefusalBox error={save.error} message={save.message} />
        ))}
    </>
  );
}

function ChangeLog({ catalog }: { catalog: readonly AutoDispatchRuleDef[] }) {
  const q = useInfiniteQuery({
    queryKey: changesKey,
    queryFn: ({ pageParam }) =>
      unwrap(
        listAutoDispatchChanges({ query: pageParam === 0 ? { limit: 20 } : { limit: 20, beforeVersion: pageParam } }),
      ),
    initialPageParam: 0,
    getNextPageParam: (last) => last.nextBeforeVersion,
  });
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section className="card" aria-label="Nhật ký đổi cài đặt">
      <h2>Nhật ký đổi cài đặt</h2>
      <LoadingState active={q.isPending} label="Đang tải nhật ký" kind="lines" />
      {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
      {q.isSuccess && items.length === 0 && <p className="muted">Chưa có lần đổi nào.</p>}
      <ul className="stack ad-log">
        {items.map((c) => (
          <li key={c.id}>
            <b>{new Date(c.changedAt).toLocaleString("vi-VN")}</b>
            <span className="muted"> — {c.changedByName ?? "không rõ người làm"}</span>
            <ul>
              {c.changes.map((x) => (
                <li key={x.field}>{describeChange(x, catalog)}</li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {q.hasNextPage && (
        <Button
          variant="secondary"
          disabled={q.isFetchingNextPage}
          onClick={() => {
            void q.fetchNextPage();
          }}
        >
          Xem thêm
        </Button>
      )}
    </section>
  );
}

export function AutoDispatchPage() {
  const q = useQuery({ queryKey: settingsKey, queryFn: () => unwrap(getAutoDispatchSettings()) });
  const me = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) });
  const [saved, setSaved] = useState(false);
  const [tab, setTab] = useState<"settings" | "shadow" | "log">("settings");
  const canGoLive = hasPermission(me.data?.grants ?? [], GO_LIVE);
  return (
    <div className="carriers">
      <Stack gap="lg">
        <PageHeader
          title="Tự gửi hãng"
          crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Tự gửi hãng" }]}
          status={q.data === undefined ? undefined : <HeaderChip s={q.data} />}
          meta="Đơn sạch tự tạo vận đơn theo lô; đơn rủi ro vào Cần duyệt."
        />
        <LoadingState active={q.isPending} label="Đang tải cài đặt tự gửi" kind="lines" />
        {q.isError && <ErrorState error={q.error} onRetry={() => void q.refetch()} />}
        {q.data !== undefined && (
          <Stack gap="md">
            <Tabs
              label="Phần của Tự gửi hãng"
              value={tab === "shadow" && !q.data.shadow ? "settings" : tab}
              onChange={(k) => {
                setTab(k === "shadow" || k === "log" ? k : "settings");
              }}
              tabs={[
                { key: "settings", label: "Cài đặt" },
                ...(q.data.shadow ? [{ key: "shadow", label: "Báo cáo chạy bóng" }] : []),
                { key: "log", label: "Nhật ký đổi cài đặt" },
              ]}
            />
            {/* Thẻ Cài đặt luôn dựng (chỉ ẩn) để chuyển thẻ không làm mất thay đổi chưa lưu. */}
            <div className="stack ad-settings" hidden={tab !== "settings" && !(tab === "shadow" && !q.data.shadow)}>
              <SettingsForm
                key={q.data.version}
                s={q.data}
                breaker={<BreakerCard settings={q.data} canReset={canGoLive} />}
                canGoLive={canGoLive}
                saved={saved}
                setSaved={setSaved}
              />
            </div>
            {tab === "shadow" && q.data.shadow && <ShadowReport />}
            {tab === "log" && <ChangeLog catalog={q.data.catalog} />}
          </Stack>
        )}
      </Stack>
    </div>
  );
}
