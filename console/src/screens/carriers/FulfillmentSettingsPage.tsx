// Cài đặt vận chuyển /settings/fulfillment (kế hoạch M3 Task 132; mockup docs/mockups/m3/ket-noi-van-chuyen.html trạng
// thái F; HV06): ngưỡng đơn kẹt theo trạng thái, hạn gọi lại, quá hạn tiền, giữ hàng quá hạn, khách hay hoàn (tỷ lệ theo
// %), cân nặng mặc định, hạn báo phí. Chu kỳ tra trạng thái không hiện: gửi lại nguyên giá trị đang lưu. Ghi cả bộ kèm
// version (409 → tải lại); máy chủ kiểm khoảng (422 setting_out_of_range nêu tên trường → báo dưới đúng ô).
// ux-0312 (DESIGN.md): lỗi tại ô chỉ hiện sau khi rời ô hoặc bấm Lưu (không báo khi vừa mở); ô cùng hàng thẳng mép dưới
// dù nhãn xuống hai dòng (lưới con chia ba hàng nhãn / ô / lỗi); thẻ không lặp tiêu đề trang.
import { Button, Input, LoadingState, Notice, PageHeader, Stack, Card } from "../../ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  getFulfillmentSettings,
  updateFulfillmentSettings,
  type FulfillmentSettings,
  type UpdateFulfillmentSettingsRequest,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { RefusalBox } from "../staff/staffData";
import {
  ALL_ROWS,
  DEADLINE_ROWS,
  DEFAULT_SETTINGS,
  FULFILLMENT_SETTINGS_KEY,
  OTHER_ROWS,
  RISK_ROWS,
  STUCK_ROWS,
  readSetting,
  readSettings,
  rowOfServerField,
  settingInputs,
  exampleFor,
  type SettingInputs,
  type SettingRow,
} from "./carrierRules";
import "./carriers.css";

const settingsKey = queryKey(FULFILLMENT_SETTINGS_KEY);

function Cell({
  row,
  value,
  error,
  onChange,
  onBlur,
}: {
  row: SettingRow;
  value: string;
  error: string | undefined;
  onChange: (v: string) => void;
  onBlur: () => void;
}) {
  return (
    <div className="field">
      <span aria-hidden="true">{row.label}</span>
      <span className="unit">
        <Input
          onBlur={onBlur}
          className={error === undefined ? "input" : "input is-err"}
          inputMode={row.unit === "%" ? "decimal" : "numeric"}
          aria-label={`${row.label} (${row.unit})`}
          placeholder={exampleFor(row.unit)}
          {...(error === undefined ? {} : { "aria-invalid": true })}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
        <span>{row.unit}</span>
      </span>
      {error !== undefined && <span className="field-err">{error}</span>}
    </div>
  );
}

interface SettingsFormProps {
  s: FulfillmentSettings;
  /** "Đã lưu" giữ ở trang: form dựng lại theo version mới sau khi lưu. */
  saved: boolean;
  setSaved: (v: boolean) => void;
}

function SettingsForm({ s, saved, setSaved }: SettingsFormProps) {
  const qc = useQueryClient();
  const initial = settingInputs(s);
  const [inputs, setInputs] = useState<SettingInputs>(initial);
  const [serverErr, setServerErr] = useState<Record<string, string>>({});
  // Ô đã rời ít nhất một lần, hoặc đã bấm Lưu: mới báo lỗi tại chỗ (DESIGN.md mục Ô nhập).
  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [tried, setTried] = useState(false);
  const save = useWriteAction((key, body: UpdateFulfillmentSettingsRequest) =>
    unwrap(updateFulfillmentSettings({ body, headers: { "Idempotency-Key": key } })),
  );
  const localErr: Record<string, string> = {};
  for (const r of ALL_ROWS) {
    const v = readSetting(r.unit, inputs[r.path] ?? "");
    if (typeof v === "string") localErr[r.path] = v;
  }
  const shownLocal = Object.fromEntries(Object.entries(localErr).filter(([k]) => tried || touched[k] === true));
  const errors = { ...serverErr, ...shownLocal };
  const changed = ALL_ROWS.some((r) => inputs[r.path] !== initial[r.path]);
  const set = (path: string, v: string) => {
    setSaved(false);
    setServerErr((e) => Object.fromEntries(Object.entries(e).filter(([k]) => k !== path)));
    setInputs((x) => ({ ...x, [path]: v }));
  };
  const onSave = async () => {
    setTried(true);
    const { body } = readSettings(s, inputs);
    if (body === null) return;
    const r = await save.run(body);
    if (!r.ok) {
      const e = r.error;
      if (e instanceof ApiError && e.code === "setting_out_of_range") {
        const field = typeof e.details.field === "string" ? e.details.field : "";
        const row = rowOfServerField(field);
        if (row !== undefined) setServerErr({ [row.path]: "Ngoài khoảng cho phép" });
      }
      return;
    }
    setSaved(true);
    qc.setQueryData(settingsKey, r.data);
  };
  const cell = (r: SettingRow) => (
    <Cell
      key={r.path}
      row={r}
      value={inputs[r.path] ?? ""}
      error={errors[r.path]}
      onChange={(v) => {
        set(r.path, v);
      }}
      onBlur={() => {
        setTouched((t) => ({ ...t, [r.path]: true }));
      }}
    />
  );
  const conflict = save.error instanceof ApiError && save.error.code === "version_conflict";
  const fieldErr = Object.keys(serverErr).length > 0;
  const group = (title: string, rows: readonly SettingRow[]) => (
    <Card as="section" className="set-card" aria-label={title}>
      <h2>{title}</h2>
      <div className="set-g">{rows.map(cell)}</div>
    </Card>
  );
  return (
    <Stack gap="lg">
      {group("Đơn kẹt: hãng không cập nhật quá", STUCK_ROWS)}
      {group("Gọi lại, tiền, giữ hàng", DEADLINE_ROWS)}
      {group("Khách hay hoàn, cân nặng, báo phí", [...RISK_ROWS, ...OTHER_ROWS])}
      <Stack gap="ms">
        <div className="savebar">
          {saved && (
            <span className="small" role="status">
              Đã lưu cài đặt.
            </span>
          )}
          <Button
            type="button"
            variant="text"
            onClick={() => {
              setServerErr({});
              setTouched({});
              setTried(false);
              setSaved(false);
              setInputs(settingInputs({ ...DEFAULT_SETTINGS, pollMinutes: s.pollMinutes, version: s.version }));
            }}
          >
            Về mặc định
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!changed || Object.keys(localErr).length > 0 || save.pending}
            onClick={() => {
              void onSave();
            }}
          >
            Lưu cài đặt
          </Button>
        </div>
        {conflict ? (
          <RefusalBox
            error={save.error}
            message={save.message}
            conflictTitle="Cài đặt vừa được người khác sửa — tải lại"
            onReload={() => {
              void qc.invalidateQueries({ queryKey: settingsKey });
            }}
          />
        ) : (
          save.error !== null && !fieldErr && <RefusalBox error={save.error} message={save.message} />
        )}
      </Stack>
    </Stack>
  );
}

export function FulfillmentSettingsPage() {
  const q = useQuery({ queryKey: settingsKey, queryFn: () => unwrap(getFulfillmentSettings()) });
  const [saved, setSaved] = useState(false);
  return (
    <div className="carriers">
      <Stack gap="lg">
        <PageHeader
          title="Cài đặt vận chuyển"
          crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Cài đặt vận chuyển" }]}
          meta={
            <>
              Ngưỡng của danh sách vận hành, khách hay hoàn, cân nặng và hạn báo phí.
              {q.data?.version === 0 && <span> Đang dùng mặc định (chưa lưu lần nào)</span>}
            </>
          }
        />
        {q.isError && <Notice tone="err">{errorMessage(q.error)}</Notice>}
        {q.isPending && <LoadingState active label="Đang tải cài đặt" kind="lines" />}
        {q.data !== undefined && <SettingsForm key={q.data.version} s={q.data} saved={saved} setSaved={setSaved} />}
      </Stack>
    </div>
  );
}
