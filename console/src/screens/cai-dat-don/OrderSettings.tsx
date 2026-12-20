// Cài đặt đơn /cai-dat/don (Task 726 làm lại trên khung cài đặt chung; chức năng từ màn cũ 41cddb47, M2-30). Năm cài
// đặt với giá trị hiện hành và giới hạn; máy chủ kiểm khoảng (422 setting_out_of_range nêu tên trường → báo dưới đúng
// ô), version cũ → 409 "đã thay đổi, tải lại", giữ giá trị đã nhập. Nút Lưu chỉ bật khi có ô đổi. Dưới là Nguồn đơn.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { updateOrderSettings, type OrderSettings as Settings, type UpdateOrderSettingsRequest } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { FieldDescription, FieldError } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { ErrorBlock, LoadingLines, Section, SettingRow, SettingsPage } from "../../shared/khung";
import { ORDER_TOPIC, useOrderSettings } from "../don/orderData";
import {
  SETTING_ROWS,
  UNIT_LABEL,
  outOfRangeText,
  readSettings,
  settingInputs,
  type SettingField,
  type SettingInputs,
} from "./settingsRules";
import { TrafficSources } from "./TrafficSources";

const UNIT_TITLE = { hours: "Giờ", percent: "%", days: "Ngày", money: "đ" } as const;
const settingsKey = queryKey(ORDER_TOPIC, "settings");

function SettingsForm({ s, onSaved }: { s: Settings; onSaved: () => void }) {
  const qc = useQueryClient();
  const [start] = useState<SettingInputs>(() => settingInputs(s));
  const [inputs, setInputs] = useState<SettingInputs>(start);
  const [errors, setErrors] = useState<Partial<Record<SettingField, string>>>({});
  const save = useWriteAction((key, body: UpdateOrderSettingsRequest) =>
    unwrap(updateOrderSettings({ body, headers: { "Idempotency-Key": key } })),
  );
  const dirty = SETTING_ROWS.some((r) => inputs[r.field] !== start[r.field]);

  const onSave = async () => {
    const r = readSettings(inputs);
    setErrors(r.errors);
    if (r.values === null) return;
    const res = await save.run({ version: s.version, ...r.values });
    if (!res.ok) {
      const e = res.error;
      if (e instanceof ApiError && e.code === "setting_out_of_range") {
        const field = typeof e.details.field === "string" ? e.details.field : "";
        const row = SETTING_ROWS.find((x) => x.field === field);
        if (row !== undefined) setErrors({ [row.field]: outOfRangeText(row.field) });
      }
      return;
    }
    onSaved();
    qc.setQueryData(settingsKey, res.data);
  };
  const conflict = save.error instanceof ApiError && save.error.code === "version_conflict";
  const fieldError =
    save.error instanceof ApiError &&
    save.error.code === "setting_out_of_range" &&
    SETTING_ROWS.some((r) => errors[r.field] !== undefined);

  return (
    <Section
      title="Đơn hàng"
      aside={
        <Button size="sm" disabled={!dirty || save.pending} onClick={() => void onSave()}>
          {save.pending ? "Đang lưu…" : "Lưu cài đặt"}
        </Button>
      }
    >
      <div className="flex flex-col">
        {SETTING_ROWS.map((r) => {
          const err = errors[r.field];
          const id = `cd-${r.field}`;
          return (
            <SettingRow key={r.field} title={r.title} desc={r.desc} htmlFor={id}>
              <InputGroup className="sm:max-w-56">
                <InputGroupInput
                  id={id}
                  className="text-right tabular-nums"
                  inputMode="decimal"
                  placeholder={`Ví dụ ${r.example}`}
                  aria-label={`${r.title} (${UNIT_LABEL[r.unit]})`}
                  {...(err === undefined ? {} : { "aria-invalid": true })}
                  value={inputs[r.field]}
                  disabled={save.pending}
                  onChange={(e) => {
                    setInputs((x) => ({ ...x, [r.field]: e.target.value }));
                  }}
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupText>{UNIT_TITLE[r.unit]}</InputGroupText>
                </InputGroupAddon>
              </InputGroup>
              {err === undefined ? <FieldDescription>{r.hint}</FieldDescription> : <FieldError>{err}</FieldError>}
            </SettingRow>
          );
        })}
      </div>
      {conflict ? (
        <Alert variant="destructive" className="mt-3">
          <AlertTitle>Cài đặt đã thay đổi, tải lại.</AlertTitle>
          <AlertDescription className="flex flex-col items-start gap-2">
            Có người vừa lưu cài đặt đơn. Giá trị bạn nhập chưa được lưu.
            <Button size="sm" variant="outline" onClick={() => void qc.invalidateQueries({ queryKey: settingsKey })}>
              Tải lại
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        save.message !== null &&
        !fieldError && (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {save.message}
          </p>
        )
      )}
    </Section>
  );
}

export function OrderSettings() {
  const settings = useOrderSettings();
  const [saved, setSaved] = useState(false);
  const s = settings.data;
  return (
    <SettingsPage title="Cài đặt đơn" aside="Áp cho đơn tạo hoặc sửa từ lúc lưu; đơn cũ giữ nguyên.">
      {settings.isError ? (
        <ErrorBlock
          what="cài đặt đơn"
          {...(settings.error instanceof ApiError ? { requestId: settings.error.requestId } : {})}
          onRetry={() => void settings.refetch()}
        />
      ) : s === undefined ? (
        <LoadingLines rows={5} />
      ) : (
        <SettingsForm
          key={s.version}
          s={s}
          onSaved={() => {
            setSaved(true);
          }}
        />
      )}
      {saved && (
        <p className="text-sm text-muted-foreground" role="status">
          Đã lưu cài đặt.
        </p>
      )}
      <TrafficSources />
    </SettingsPage>
  );
}
