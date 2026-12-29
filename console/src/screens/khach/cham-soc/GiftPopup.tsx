// Tặng mã cho cả nhóm (việc 7): mỗi khách một mã riêng, xem trước ai được, ai bị bỏ qua và tiền giảm nhiều nhất.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Gift } from "lucide-react";
import { toast } from "sonner";
import { useWriteAction } from "../../../app/idempotency";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  ErrorBlock,
  LoadingLines,
  Money,
  MoneyInput,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  TextField,
  formatCount,
  moneyInput,
} from "../../../shared/khung";
import type { CareGroup } from "../../../api";
import { ApiError } from "../../../app/errors";
import { careKey, giveCareGift, previewCareGift } from "./careApi";
import { DiscountField } from "./DiscountField";
import { SKIP_TEXT, giftCost, giftErrors, giftInput, type GiftDraft } from "./groupRules";
import { useCareReload } from "./useCare";

export function GiftPopup({ g, onClose }: { g: CareGroup; onClose: () => void }) {
  const reload = useCareReload();
  const [d, setD] = useState<GiftDraft>({
    kind: g.discount.kind,
    value: g.discount.kind === "amount" ? moneyInput(g.discount.value) : String(g.discount.value),
    max: "50.000",
    min: g.discount.kind === "amount" ? moneyInput(g.discount.value * 5) : "",
    days: "30",
  });
  const [dirty, setDirty] = useState(false);
  const set = (patch: Partial<GiftDraft>) => {
    setDirty(true);
    setD((prev) => ({ ...prev, ...patch }));
  };
  const q = useQuery({ queryKey: careKey("gift", g.id), queryFn: () => previewCareGift(g.id), staleTime: 0 });
  const give = useWriteAction(giveCareGift);
  const e = giftErrors(d);
  const valid = Object.keys(e).length === 0;
  const p = q.data;
  const skipped = p?.skipped.reduce((n, s) => n + s.count, 0) ?? 0;
  const submit = async () => {
    if (!valid || p === undefined || p.give === 0) return;
    const r = await give.run({ id: g.id, ...giftInput(d), expected: p.give });
    if (!r.ok) {
      // Nhóm vừa đổi: đếm lại để người bấm xem số mới rồi mới tặng.
      if (r.error instanceof ApiError && r.error.code === "version_conflict") void reload();
      return;
    }
    if (r.data.give === 0) {
      toast.info("Không còn khách nào cần tặng, chưa tạo mã nào");
      void reload();
      onClose();
      return;
    }
    toast.success(`Đã tạo ${formatCount(r.data.give)} mã, thêm ${formatCount(r.data.give)} việc báo mã hôm nay`);
    void reload();
    onClose();
  };
  return (
    <Popup
      icon={Gift}
      title={`Tặng mã cho nhóm ${g.name}`}
      text="Mỗi khách một mã riêng, gắn với SĐT của khách"
      busy={give.pending}
      dirty={dirty}
      onClose={onClose}
    >
      <PopupBody>
        <DiscountField
          id="cs-ma-giam"
          label="Mức giảm *"
          kind={d.kind}
          value={d.value}
          error={e.value}
          busy={give.pending}
          onChange={(kind, value) => {
            set({ kind, value });
          }}
        />
        <div className="grid gap-5 sm:grid-cols-2">
          {d.kind === "percent" && (
            <Field className="gap-1.5" data-invalid={e.max !== undefined}>
              <FieldLabel htmlFor="cs-ma-max">Giảm tối đa *</FieldLabel>
              <MoneyInput
                id="cs-ma-max"
                label="Giảm tối đa"
                placeholder="VD: 50.000"
                disabled={give.pending}
                invalid={e.max !== undefined}
                value={d.max}
                onChange={(max) => {
                  set({ max });
                }}
              />
              {e.max !== undefined && <FieldError>{e.max}</FieldError>}
            </Field>
          )}
          <Field className="gap-1.5" data-invalid={e.min !== undefined}>
            <FieldLabel htmlFor="cs-ma-min">Đơn tối thiểu</FieldLabel>
            <MoneyInput
              id="cs-ma-min"
              label="Đơn tối thiểu"
              placeholder="VD: 300.000"
              disabled={give.pending}
              invalid={e.min !== undefined}
              value={d.min}
              onChange={(min) => {
                set({ min });
              }}
            />
            {e.min !== undefined && <FieldError>{e.min}</FieldError>}
          </Field>
          <TextField
            id="cs-ma-han"
            label="Dùng trong (ngày) *"
            inputMode="numeric"
            maxLength={3}
            placeholder="VD: 30"
            disabled={give.pending}
            value={d.days}
            error={e.days}
            onChange={(ev) => {
              set({ days: ev.target.value.replace(/\D/gu, "") });
            }}
          />
        </div>
        {p === undefined ? (
          q.isError ? (
            <ErrorBlock error={q.error} what="số khách được tặng" onRetry={() => void q.refetch()} />
          ) : (
            <LoadingLines n={3} />
          )
        ) : (
          <div className="flex flex-col gap-2 rounded-lg bg-muted p-3">
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-semibold">Khách được tặng</span>
              <span className="font-semibold tabular-nums">{formatCount(p.give)}</span>
            </div>
            {skipped > 0 && (
              <div className="flex flex-col gap-1 text-small text-foreground-mid">
                <span className="flex justify-between gap-3">
                  Bỏ qua <span className="tabular-nums">{formatCount(skipped)}</span>
                </span>
                <ul className="flex flex-col gap-1 pl-3">
                  {p.skipped.map((s) => (
                    <li key={s.reason} className="flex justify-between gap-3">
                      Khách {SKIP_TEXT[s.reason]} <span className="tabular-nums">{formatCount(s.count)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <div className="flex items-baseline justify-between gap-3 border-t border-input pt-2">
              <span>Giảm nhiều nhất nếu mọi khách đều dùng</span>
              {valid ? <Money value={giftCost(giftInput(d), p.give)} className="font-semibold" /> : "–"}
            </div>
          </div>
        )}
        {give.message !== null && <PopupError>{give.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm={p === undefined ? "Tặng mã" : `Tặng ${formatCount(p.give)} mã`}
        icon={Gift}
        busy={give.pending}
        disabled={!valid || p === undefined || p.give === 0}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
