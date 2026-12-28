// Tên và giờ của một đợt: thêm đợt mới (lưu nháp) hoặc sửa đợt nháp.
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Save, Zap } from "lucide-react";
import { toast } from "sonner";
import type { FlashSaleSummary } from "../../api";
import { useWriteAction } from "../../app/idempotency";
import {
  MomentField,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  PopupReload,
  TextField,
  isConflict,
} from "../../shared/khung";
import { createSale, reloadFlash, saveSale } from "./flashApi";
import { EMPTY_SALE, NAME_MAX, saleDraft, saleErrors, saleInput } from "./flashRules";

export function SaleForm({
  old,
  onClose,
  onSaved,
}: {
  old?: FlashSaleSummary;
  onClose: () => void;
  onSaved: (s: { id: string }) => void;
}) {
  const qc = useQueryClient();
  const [first] = useState(() => (old === undefined ? EMPTY_SALE : saleDraft(old)));
  const [d, setD] = useState(first);
  const [tried, setTried] = useState(false);
  const create = useWriteAction(createSale);
  const update = useWriteAction(saveSale);
  const write = old === undefined ? create : update;
  const errors = saleErrors(d);
  const shown = tried ? errors : {};
  const conflict = isConflict(write.error);

  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length > 0) return;
    const body = saleInput(d);
    const r =
      old === undefined ? await create.run(body) : await update.run({ id: old.id, version: old.version, ...body });
    if (!r.ok) return;
    reloadFlash(qc);
    toast.success(old === undefined ? "Đã lưu nháp" : "Đã lưu đợt", {
      ...(old === undefined ? { description: "Thêm món rồi lên lịch để giữ hàng." } : {}),
    });
    onSaved("sale" in r.data ? r.data.sale : r.data);
  };

  return (
    <Popup
      icon={Zap}
      title={old === undefined ? "Thêm đợt flash sale" : "Sửa đợt"}
      text="Website tự mở và tự đóng đúng giờ"
      busy={write.pending}
      dirty={JSON.stringify(d) !== JSON.stringify(first)}
      onClose={onClose}
    >
      <PopupBody onEnter={() => void save()}>
        <TextField
          id="fs-ten"
          label="Tên đợt *"
          placeholder="VD: Tối thứ Sáu 20h"
          maxLength={NAME_MAX}
          disabled={write.pending}
          error={shown.name}
          value={d.name}
          onChange={(e) => {
            setD({ ...d, name: e.target.value });
          }}
        />
        <MomentField
          id="fs-mo"
          label="Giờ mở"
          day={d.fromDay}
          time={d.fromTime}
          error={shown.from}
          disabled={write.pending}
          onChange={(fromDay, fromTime) => {
            // Đa số đợt đóng ngay trong ngày: chọn ngày mở thì điền luôn ngày đóng.
            setD({ ...d, fromDay, fromTime, toDay: d.toDay === "" ? fromDay : d.toDay });
          }}
        />
        <MomentField
          id="fs-dong"
          label="Giờ đóng"
          day={d.toDay}
          time={d.toTime}
          min={d.fromDay}
          error={shown.to}
          disabled={write.pending}
          onChange={(toDay, toTime) => {
            setD({ ...d, toDay, toTime });
          }}
        />
        {write.message !== null && (
          <PopupError>{conflict ? "Người khác vừa sửa đợt này. Tải lại rồi sửa tiếp." : write.message}</PopupError>
        )}
        {conflict && (
          <PopupReload
            onReload={() => {
              reloadFlash(qc);
            }}
            onClose={onClose}
          />
        )}
      </PopupBody>
      <PopupFooter
        confirm={old === undefined ? "Lưu nháp" : "Lưu"}
        icon={Save}
        busy={write.pending}
        disabled={conflict}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}
