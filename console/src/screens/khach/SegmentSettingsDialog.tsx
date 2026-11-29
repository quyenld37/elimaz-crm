// Hộp "Ngưỡng nhóm khách" (Task 573, HV19): ba ngưỡng của các nhóm Mua thường xuyên, Mua nhiều, Lâu không mua. Chỉ người
// có order.settings.manage (chủ, quản lý) thấy nút mở hộp; máy chủ kiểm lại quyền và khoảng (1–1000 đơn, 1–10^12 đồng,
// 1–3650 ngày). Lưu theo version: người khác vừa sửa → "đã đổi", tải lại rồi sửa tiếp.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { updateCustomerSegmentSettings, type CustomerSegmentSettings } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { FormDialog, MoneyField, toast } from "../../ui";
import { headers, reloadCustomers, useSegmentSettings } from "./customerData";

export const SEGMENT_LIMITS = {
  frequent: { min: 1, max: 1000 },
  bigSpend: { min: 1, max: 1_000_000_000_000 },
  lapsedDays: { min: 1, max: 3650 },
} as const;

function inRange(v: number | null, r: { min: number; max: number }): v is number {
  return v !== null && v >= r.min && v <= r.max;
}

export function SegmentSettingsDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const current = useSegmentSettings(true);
  const save = useWriteAction((key, body: CustomerSegmentSettings) =>
    unwrap(updateCustomerSegmentSettings({ body, headers: headers(key) })),
  );
  const [draft, setDraft] = useState<{
    frequent: number | null;
    bigSpend: number | null;
    lapsed: number | null;
  } | null>(null);
  const saved = current.data;
  const form = draft ?? {
    frequent: saved?.frequentMinDelivered ?? null,
    bigSpend: saved?.bigSpendMin ?? null,
    lapsed: saved?.lapsedDays ?? null,
  };
  const edit = (patch: Partial<typeof form>) => {
    setDraft({ ...form, ...patch });
  };
  const valid =
    inRange(form.frequent, SEGMENT_LIMITS.frequent) &&
    inRange(form.bigSpend, SEGMENT_LIMITS.bigSpend) &&
    inRange(form.lapsed, SEGMENT_LIMITS.lapsedDays);

  const submit = async () => {
    if (saved === undefined || form.frequent === null || form.bigSpend === null || form.lapsed === null || !valid)
      return;
    const r = await save.run({
      frequentMinDelivered: form.frequent,
      bigSpendMin: form.bigSpend,
      lapsedDays: form.lapsed,
      version: saved.version,
    });
    if (!r.ok) {
      // Người khác vừa sửa: lấy version mới, giữ số đang gõ; bấm Lưu lại là gửi theo bản mới.
      if (r.error instanceof ApiError && r.error.code === "version_conflict") void current.refetch();
      return;
    }
    reloadCustomers(qc);
    toast("Đã lưu ngưỡng nhóm khách");
    onClose();
  };

  const reason =
    saved === undefined ? "Đang tải ngưỡng hiện tại" : !valid ? "Nhập ngưỡng trong khoảng cho phép" : undefined;
  return (
    <FormDialog
      open
      onClose={onClose}
      title="Ngưỡng nhóm khách"
      submitLabel="Lưu ngưỡng"
      submitDisabledReason={reason}
      busy={save.pending}
      dirty={draft !== null}
      onSubmit={() => void submit()}
    >
      <p className="muted small">
        Mỗi khách thuộc đúng một nhóm: chưa mua → Tiềm năng; lâu không mua; rồi tới mua nhiều, mua thường xuyên; còn lại
        là Phổ thông.
      </p>
      {current.isError && <p className="field-err">Không tải được ngưỡng hiện tại, đóng hộp rồi mở lại.</p>}
      <MoneyField
        label="Mua thường xuyên: từ số đơn giao thành công"
        unit="đơn"
        min={SEGMENT_LIMITS.frequent.min}
        max={SEGMENT_LIMITS.frequent.max}
        value={form.frequent}
        onChange={(v) => {
          edit({ frequent: v });
        }}
        disabled={saved === undefined}
      />
      <MoneyField
        label="Mua nhiều: từ số tiền đã chi"
        min={SEGMENT_LIMITS.bigSpend.min}
        max={SEGMENT_LIMITS.bigSpend.max}
        value={form.bigSpend}
        onChange={(v) => {
          edit({ bigSpend: v });
        }}
        disabled={saved === undefined}
      />
      <MoneyField
        label="Lâu không mua: quá số ngày kể từ đơn gần nhất"
        unit="ngày"
        min={SEGMENT_LIMITS.lapsedDays.min}
        max={SEGMENT_LIMITS.lapsedDays.max}
        value={form.lapsed}
        onChange={(v) => {
          edit({ lapsed: v });
        }}
        disabled={saved === undefined}
      />
      {save.message !== null && <p className="field-err">{save.message}</p>}
    </FormDialog>
  );
}
