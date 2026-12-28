// Tạm dừng, xóa một chiến dịch: hỏi lại và ghi lý do. Dùng chung cho menu dòng và hộp xem.
import { useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { CirclePause, Trash2 } from "lucide-react";
import { toast } from "sonner";
import type { WebCampaign } from "../../api";
import { useWriteAction } from "../../app/idempotency";
import { Popup, PopupBody, PopupError, PopupFooter, failToast, isConflict } from "../../shared/khung";
import { ReasonField } from "./ReasonField";
import { TEXT_CONFLICT, deleteCampaign, reloadCampaigns, setCampaignState } from "./campaignApi";

export interface CampaignJobs {
  pending: boolean;
  busyId: string | null;
  run: (a: "pause" | "delete", c: WebCampaign) => void;
  dialogs: ReactNode;
}

export function useCampaignJobs(onDeleted: (c: WebCampaign) => void): CampaignJobs {
  const qc = useQueryClient();
  const [ask, setAsk] = useState<{ a: "pause" | "delete"; c: WebCampaign } | null>(null);
  const [reason, setReason] = useState("");
  const pause = useWriteAction(setCampaignState);
  const remove = useWriteAction(deleteCampaign);
  const write = ask?.a === "delete" ? remove : pause;
  const close = () => {
    setAsk(null);
  };

  const confirm = async () => {
    if (ask === null || reason.trim() === "") return;
    const { a, c } = ask;
    const why = { id: c.id, revision: c.revision, reason: reason.trim() };
    const r = a === "delete" ? await remove.run(why) : await pause.run({ ...why, state: "paused" });
    reloadCampaigns(qc);
    if (!r.ok) {
      failToast(
        a === "delete" ? `Chưa xóa được ${c.name}` : `Chưa tạm dừng được ${c.name}`,
        isConflict(r.error) ? TEXT_CONFLICT : r.error,
      );
      return;
    }
    close();
    if (a === "delete") onDeleted(c);
    toast.success(a === "delete" ? `Đã xóa ${c.name}` : `Đã tạm dừng ${c.name}`, {
      ...(a === "delete" ? {} : { description: "Giá đã về như cũ." }),
    });
  };

  const gone = ask?.a === "delete";
  const Icon = gone ? Trash2 : CirclePause;
  return {
    pending: pause.pending || remove.pending,
    busyId: write.pending ? (ask?.c.id ?? null) : null,
    run: (a, c) => {
      pause.reset();
      remove.reset();
      setReason("");
      setAsk({ a, c });
    },
    dialogs: ask !== null && (
      <Popup
        icon={Icon}
        tone={gone ? "danger" : "warning"}
        title={gone ? "Xóa chiến dịch?" : "Tạm dừng chiến dịch?"}
        text={ask.c.name}
        busy={write.pending}
        dirty={reason !== ""}
        onClose={close}
      >
        <PopupBody onEnter={() => void confirm()}>
          <ul className="flex list-disc flex-col gap-1 rounded-lg bg-muted py-2.5 pr-3 pl-7 text-small">
            {gone ? (
              <>
                <li>Xóa rồi không lấy lại được</li>
                <li>Banner trang chủ đang trỏ tới chiến dịch này sẽ tự ẩn</li>
              </>
            ) : (
              <>
                <li>Giá sản phẩm về như cũ ngay</li>
                <li>Đơn đã đặt giữ nguyên giá</li>
                <li>Muốn chạy tiếp thì xem trước rồi bật lại</li>
              </>
            )}
          </ul>
          <ReasonField
            placeholder={gone ? "VD: Tạo nhầm" : "VD: Sắp hết hàng"}
            disabled={write.pending}
            value={reason}
            onChange={setReason}
          />
          {write.error !== null && <PopupError>{isConflict(write.error) ? TEXT_CONFLICT : write.message}</PopupError>}
        </PopupBody>
        <PopupFooter
          confirm={gone ? "Xóa" : "Tạm dừng"}
          icon={Icon}
          danger={gone}
          busy={write.pending}
          // Bản đang hiện đã cũ: phải đóng rồi mở lại.
          disabled={reason.trim() === "" || isConflict(write.error)}
          onCancel={close}
          onConfirm={() => void confirm()}
        />
      </Popup>
    ),
  };
}
