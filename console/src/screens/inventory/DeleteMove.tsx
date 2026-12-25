// Hỏi lại trước khi xóa một phiếu lập tay. Xóa phiếu nhập làm tồn âm thì chỉ đúng mã, thiếu bao nhiêu.
import { useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { ApiError, errorMessage } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
  formatCount,
  isConflict,
} from "../../shared/khung";
import { moveEditLines } from "./docProducts";
import { editShortage } from "./documentRules";
import { deletePosted } from "./useSaveDoc";
import { useStockMove } from "./useStockMove";

export function DeleteMove({
  moveKey,
  onClose,
  onDeleted,
}: {
  moveKey: string;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const qc = useQueryClient();
  const move = useStockMove(moveKey, { refetchOnMount: "always" });
  const remove = useWriteAction(deletePosted);
  const data = move.isFetchedAfterMount ? move.data : undefined;
  // Phiếu đã đổi hay đã xóa ở máy khác: bấm Xóa lại cũng vô ích, phải tải lại.
  const conflict =
    isConflict(remove.error) || (remove.error instanceof ApiError && remove.error.code === "document_not_editable");
  const gone = [move.error, remove.error].some((e) => e instanceof ApiError && e.status === 404);
  /** Máy chủ chỉ nói còn bao nhiêu; người dùng cần biết mã nào thiếu bao nhiêu. */
  const reason = (error: unknown) => {
    if (data?.direction !== "in") return errorMessage(error);
    const lack = editShortage(error, moveEditLines(data.lines, false), [], "import");
    const sku = data.lines.find((l) => l.variantId === lack?.variantId)?.sku;
    return lack === null || sku === undefined
      ? errorMessage(error)
      : `${sku} thiếu ${formatCount(lack.missing)} (hàng đã bán hoặc đang giữ).`;
  };
  const why = gone
    ? "Không tìm thấy phiếu, có thể đã xóa."
    : remove.error !== null
      ? reason(remove.error)
      : move.isError
        ? errorMessage(move.error)
        : undefined;

  const submit = async () => {
    if (data?.documentId === undefined || data.version === undefined) return;
    const r = await remove.run({ id: data.documentId, version: data.version });
    if (!r.ok) {
      failToast("Chưa xóa được", reason(r.error));
      return;
    }
    toast.success(`Đã xóa phiếu ${data.code}`);
    onDeleted();
    void qc.invalidateQueries({ queryKey: [TOPICS.balance] });
    void qc.invalidateQueries({ queryKey: [TOPICS.product] });
  };
  const reload = () => {
    remove.reset();
    void move.refetch();
    void qc.invalidateQueries({ queryKey: [TOPICS.balance] });
  };
  return (
    <Popup
      icon={Trash2}
      tone="danger"
      title="Xóa phiếu"
      text="Tồn trả về như chưa có phiếu này"
      busy={remove.pending}
      onClose={onClose}
    >
      <PopupBody>
        {data === undefined ? (
          !move.isError && <LoadingLines n={3} />
        ) : (
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            {[
              ["ID", data.code],
              ["Loại", data.direction === "in" ? "Nhập" : "Xuất"],
              ["Kho", data.warehouseName],
              ["Tổng SL", formatCount(data.units)],
            ].map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-foreground-mid">{label}</dt>
                <dd className="font-semibold break-all tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        )}
        {why !== undefined && <PopupError>{why}</PopupError>}
        {(conflict || gone || (data === undefined && move.isError)) && (
          <Button variant="outline" className="self-start max-md:h-11" onClick={reload}>
            Tải lại
          </Button>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Xóa"
        icon={Trash2}
        danger
        busy={remove.pending}
        disabled={data === undefined || conflict || gone}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
