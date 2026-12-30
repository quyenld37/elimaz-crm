// Popup Tặng/trừ điểm (docs/plan/tich-diem.md, việc 4). Cần quyền customer.points.adjust.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Coins } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { INPUT, Labeled, Popup, PopupBody, PopupError, PopupFooter, formatCount } from "../../shared/khung";
import { adjustPoints, reloadLoyalty } from "../../shared/loyalty";
import { REASON_MAX, readAdjust, type AdjustDraft } from "./pointRules";

export function AdjustPoints({
  customer,
  balance,
  onClose,
}: {
  customer: { id: string; fullName: string };
  balance: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const [d, setD] = useState<AdjustDraft>({ give: true, points: "", reason: "" });
  const [tried, setTried] = useState(false);
  const save = useWriteAction(adjustPoints);
  // Máy chủ báo số dư vừa đổi (người khác vừa trừ): dùng số mới để tính lại.
  const insufficient = save.error instanceof ApiError && save.error.code === "points_insufficient";
  const told = insufficient && save.error instanceof ApiError ? save.error.details.balance : undefined;
  const fresh = typeof told === "number" ? told : balance;
  const { points, after, errors } = readAdjust(d, fresh);
  const shown = tried ? errors : {};
  const dirty = d.points !== "" || d.reason !== "";

  const submit = async () => {
    setTried(true);
    if (points === null) return;
    const r = await save.run({ customerId: customer.id, points, reason: d.reason.trim() });
    void qc.invalidateQueries({ queryKey: queryKey("customer.changed") });
    reloadLoyalty(qc);
    if (!r.ok) return;
    toast.success(
      points > 0
        ? `Đã tặng ${formatCount(points)} điểm cho ${customer.fullName}`
        : `Đã trừ ${formatCount(-points)} điểm của ${customer.fullName}`,
    );
    onClose();
  };

  return (
    <Popup
      icon={Coins}
      title="Tặng/trừ điểm"
      text={
        <>
          {customer.fullName} đang có <b className="tabular-nums">{formatCount(fresh)} điểm</b>
        </>
      }
      busy={save.pending}
      dirty={dirty}
      onClose={onClose}
    >
      <PopupBody onEnter={() => void submit()}>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Tặng hay trừ"
          className="w-full"
          value={d.give ? "give" : "take"}
          disabled={save.pending}
          onValueChange={(v) => {
            if (v !== "") setD({ ...d, give: v === "give" });
          }}
        >
          <ToggleGroupItem value="give" className="h-10 flex-1 max-md:h-11">
            Tặng điểm
          </ToggleGroupItem>
          <ToggleGroupItem value="take" className="h-10 flex-1 max-md:h-11">
            Trừ điểm
          </ToggleGroupItem>
        </ToggleGroup>
        <Labeled id="diem-so" label="Số điểm" error={shown.points}>
          <Input
            id="diem-so"
            data-focus-first=""
            className={`${INPUT} text-right tabular-nums`}
            inputMode="numeric"
            placeholder="VD: 200"
            maxLength={8}
            disabled={save.pending}
            aria-invalid={shown.points !== undefined}
            value={d.points}
            onChange={(e) => {
              setD({ ...d, points: e.target.value });
            }}
          />
        </Labeled>
        <Labeled id="diem-ly-do" label="Lý do" error={shown.reason} hint="Ghi vào Sổ điểm của khách">
          <Textarea
            id="diem-ly-do"
            rows={2}
            placeholder="VD: tặng khách quen"
            maxLength={REASON_MAX}
            disabled={save.pending}
            aria-invalid={shown.reason !== undefined}
            value={d.reason}
            onChange={(e) => {
              setD({ ...d, reason: e.target.value });
            }}
          />
        </Labeled>
        <p className="rounded-lg bg-muted px-3 py-2 tabular-nums">
          Sau khi lưu: <b>{after === null ? "…" : formatCount(after)} điểm</b>
        </p>
        {insufficient ? (
          <PopupError>Điểm của khách vừa đổi, còn {formatCount(fresh)} điểm. Xem lại số rồi lưu.</PopupError>
        ) : (
          save.message !== null && <PopupError>{save.message}</PopupError>
        )}
      </PopupBody>
      <PopupFooter
        confirm={d.give ? "Tặng điểm" : "Trừ điểm"}
        busy={save.pending}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
