// Hộp xóa một khách (plan docs/plan/khach-hang.md việc 11): đọc hồ sơ để biết phiên bản, số đơn và SĐT rồi mới cho xóa.
// Máy chủ không chặn xóa khách còn đơn, nên chỉ nói rõ. Xóa xong khách nằm ở tab Đã xóa 30 ngày.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { deleteCustomer, getCustomer, type Customer } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import {
  ErrorBlock,
  LoadingLines,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  displayPhone,
  formatCount,
  isConflict,
} from "../../shared/khung";
import { TEXT_CONFLICT, failToast } from "./customerWrites";
import { phonesOf } from "./DetailInfo";

export function DeleteCustomer({ id, onDone, onClose }: { id: string; onDone: () => void; onClose: () => void }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: queryKey("customer.changed", "detail", id),
    meta: { realtimeEntity: id },
    queryFn: () => unwrap(getCustomer({ path: { id } })),
  });
  const write = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(deleteCustomer({ path: { id: b.id }, body: { version: b.version }, headers: { "Idempotency-Key": key } })),
  );
  const c = q.data;
  const gone = c?.deletedAt !== undefined;
  const reload = () => void qc.invalidateQueries({ queryKey: queryKey("customer.changed") });
  const submit = async (target: Customer) => {
    const r = await write.run({ id: target.id, version: target.version });
    if (!r.ok) {
      failToast(`Chưa xóa được khách ${target.code}`, r.error);
      // Người khác vừa sửa hay đã xóa: đọc lại để phiên bản và hộp đúng.
      reload();
      return;
    }
    toast.success("Đã xóa khách");
    onDone();
    reload();
  };
  return (
    <Popup
      icon={Trash2}
      tone="danger"
      title="Bạn có chắc chắn muốn xóa?"
      text={c === undefined ? "Xóa khách khỏi danh sách" : `Khách ${c.fullName} (${c.code})`}
      busy={write.pending}
      onClose={onClose}
    >
      <PopupBody>
        {c === undefined ? (
          q.isError ? (
            <ErrorBlock error={q.error} what="khách này" onRetry={() => void q.refetch()} />
          ) : (
            <LoadingLines />
          )
        ) : gone ? (
          <p>Khách này đã được xóa.</p>
        ) : (
          <Consequences c={c} />
        )}
        {write.error !== null && <PopupError>{isConflict(write.error) ? TEXT_CONFLICT : write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Xóa"
        icon={Trash2}
        danger
        busy={write.pending}
        disabled={c === undefined || gone}
        onCancel={onClose}
        onConfirm={() => {
          if (c !== undefined) void submit(c);
        }}
      />
    </Popup>
  );
}

function Consequences({ c }: { c: Customer }) {
  const s = c.stats;
  // Số đơn máy chủ đếm không gồm đơn nháp, đã hủy; trừ đơn giao xong và hoàn là đơn còn đang dở.
  const open = Math.max(s.orderCount - s.deliveredCount - s.returnedCount, 0);
  const phones = phonesOf(c);
  return (
    <>
      {open > 0 && (
        <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
          <TriangleAlert />
          <AlertDescription className="text-st-amber-fg">
            Khách còn {formatCount(open)} đơn chưa giao xong. Xóa khách không hủy các đơn này.
          </AlertDescription>
        </Alert>
      )}
      <ul className="flex list-disc flex-col gap-1.5 pl-5">
        <li>
          {s.orderCount > 0
            ? `${formatCount(s.orderCount)} đơn của khách vẫn còn nguyên.`
            : "Đơn cũ (nếu có) vẫn còn nguyên."}
        </li>
        {phones.length > 0 && <li>SĐT {phones.map(displayPhone).join(", ")} được dùng lại cho khách mới.</li>}
        <li>Khách nằm ở tab Đã xóa, khôi phục được trong 30 ngày.</li>
      </ul>
    </>
  );
}
