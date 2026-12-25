// Tắt, bật lại, xóa một chương trình; dùng chung cho menu dòng và popup chi tiết. Tắt và xóa hỏi lại, bật lại thì làm luôn.
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { PowerOff, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { useWriteAction } from "../../app/idempotency";
import { Popup, PopupBody, PopupError, PopupFooter, failToast, formatCount, isConflict } from "../../shared/khung";
import { deleteProgram, updateProgram, type Program } from "./pendingApi";
import { TEXT_CONFLICT, reloadPrograms } from "./programData";
import { codeText, describeTerms, type RowAction } from "./programRules";

export interface ProgramJobs {
  /** Mã nội bộ của chương trình đang chạy một thao tác. */
  busy: string | null;
  run: (a: Exclude<RowAction, "edit">, p: Program) => void;
  dialogs: ReactNode;
}

export function useProgramJobs(onDeleted: (p: Program) => void): ProgramJobs {
  const qc = useQueryClient();
  const [ask, setAsk] = useState<{ a: "disable" | "delete"; p: Program } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const update = useWriteAction(updateProgram);
  const remove = useWriteAction(deleteProgram);

  const setStatus = async (p: Program, on: boolean) => {
    setBusy(p.id);
    const r = await update.run({
      kind: p.kind,
      id: p.id,
      version: p.version,
      patch: { status: on ? "active" : "disabled" },
    });
    setBusy(null);
    reloadPrograms(qc);
    if (!r.ok) {
      failToast(`Chưa ${on ? "bật" : "tắt"} được ${p.name}`, isConflict(r.error) ? TEXT_CONFLICT : r.error);
      return;
    }
    setAsk(null);
    toast.success(on ? `Đã bật lại ${p.name}` : `Đã tắt ${p.name}`);
  };
  const drop = async (p: Program) => {
    setBusy(p.id);
    const r = await remove.run({ kind: p.kind, id: p.id, version: p.version });
    setBusy(null);
    if (!r.ok) {
      reloadPrograms(qc);
      failToast(`Chưa xóa được ${p.name}`, isConflict(r.error) ? TEXT_CONFLICT : r.error);
      return;
    }
    setAsk(null);
    onDeleted(p);
    reloadPrograms(qc);
    toast.success(`Đã xóa ${p.name}`);
  };

  const write = ask?.a === "delete" ? remove : update;
  return {
    busy,
    run: (a, p) => {
      update.reset();
      remove.reset();
      if (a === "enable") void setStatus(p, true);
      else setAsk({ a, p });
    },
    dialogs: ask !== null && (
      <Popup
        icon={ask.a === "delete" ? Trash2 : PowerOff}
        tone={ask.a === "delete" ? "danger" : "warning"}
        title={ask.a === "delete" ? "Xóa chương trình coupon?" : "Tắt chương trình coupon?"}
        text={ask.a === "delete" ? "Xóa rồi không lấy lại được" : "Muốn dùng tiếp thì bấm Bật lại"}
        busy={write.pending}
        onClose={() => {
          setAsk(null);
        }}
      >
        <PopupBody>
          <div className="rounded-lg border px-3 py-2.5">
            <div className="font-semibold">{ask.p.name}</div>
            <div className="text-xs break-all text-foreground-mid">{codeText(ask.p)}</div>
            <div className="text-xs text-foreground-mid">{describeTerms(ask.p)}</div>
          </div>
          <ul className="flex list-disc flex-col gap-1 rounded-lg bg-muted py-2.5 pr-3 pl-7 text-small">
            {ask.a === "delete" ? (
              <li>{ask.p.quantity > 1 ? `Cả ${formatCount(ask.p.quantity)} mã bị xóa theo` : "Mã bị xóa theo"}</li>
            ) : (
              <>
                <li>Khách không dùng được mã cho đơn mới, kể từ lúc này</li>
                <li>Đơn đã dùng mã giữ nguyên số tiền giảm</li>
              </>
            )}
          </ul>
          {write.error !== null && <PopupError>{isConflict(write.error) ? TEXT_CONFLICT : write.message}</PopupError>}
        </PopupBody>
        <PopupFooter
          confirm={ask.a === "delete" ? "Xóa" : "Tắt chương trình"}
          icon={ask.a === "delete" ? Trash2 : PowerOff}
          danger={ask.a === "delete"}
          busy={write.pending}
          // Người khác vừa sửa: thứ đang hiện ở hộp này đã cũ, phải đóng rồi mở lại.
          disabled={isConflict(write.error)}
          onCancel={() => {
            setAsk(null);
          }}
          onConfirm={() => void (ask.a === "delete" ? drop(ask.p) : setStatus(ask.p, false))}
        />
      </Popup>
    ),
  };
}
