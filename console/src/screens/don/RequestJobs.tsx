// Việc ở đơn mà một yêu cầu từ website cần (plan việc 15): Hủy đơn (7a), Trả đổi hàng (7d), hoàn tiền (7h). Đổi trạng
// thái yêu cầu không tự đụng vào đơn; nhân viên bấm ở đây. Đăng ký vào khung ở route.tsx.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Banknote, CircleX, Undo2 } from "lucide-react";
import { listRefundObligations, type OrderRequestKind } from "../../api";
import { unwrap } from "../../app/errors";
import { Button } from "@/components/ui/button";
import { PERM, patchParams, usePerms } from "../../shared/khung";
import { CancelOrder } from "./CancelOrder";
import { useOrder } from "./orderData";
import { cancelKindOf, orderMenu } from "./orderMenu";
import { debtKey } from "./RefundDebt";
import { ReturnForm } from "./ReturnForm";

export function RequestJobs({ orderId, kind }: { orderId: string; kind: OrderRequestKind }) {
  const { can } = usePerms();
  return can(PERM.orderRead) ? <Jobs orderId={orderId} kind={kind} /> : null;
}

function Jobs({ orderId, kind }: { orderId: string; kind: OrderRequestKind }) {
  const { can } = usePerms();
  const [, setSp] = useSearchParams();
  const [job, setJob] = useState<"cancel" | "return" | null>(null);
  const o = useOrder(orderId).data;
  const debts = useQuery({
    queryKey: debtKey("order", orderId),
    enabled: can(PERM.refundRead),
    queryFn: () => unwrap(listRefundObligations({ query: { orderId, status: "open", limit: 100 } })),
  });
  if (o === undefined) return null;
  const acts =
    o.readOnly === true
      ? []
      : orderMenu(
          { label: o.label ?? "new", cancelKind: cancelKindOf(o), tracking: o.currentShipmentId !== undefined },
          can,
        ).map((m) => m.act);
  const cancel = kind === "cancel" && (acts.includes("cancel") || acts.includes("carrierCancel"));
  const goods = (kind === "exchange" || kind === "return") && acts.includes("makeReturn");
  const owed = (debts.data?.items.length ?? 0) > 0;
  if (!cancel && !goods && !owed) return null;
  const close = () => {
    setJob(null);
  };
  return (
    <>
      <div className="flex flex-wrap gap-2">
        {cancel && (
          <Button
            variant="outline"
            onClick={() => {
              setJob("cancel");
            }}
          >
            <CircleX /> Hủy đơn
          </Button>
        )}
        {goods && (
          <Button
            variant="outline"
            onClick={() => {
              setJob("return");
            }}
          >
            <Undo2 /> Tạo phiếu trả hàng
          </Button>
        )}
        {owed && (
          <Button
            variant="outline"
            onClick={() => {
              // Khối Cần hoàn khách nằm ở chi tiết đơn.
              setSp((prev) => patchParams(prev, { don: orderId, tab: "" }), { replace: true });
            }}
          >
            <Banknote /> Hoàn tiền khách
          </Button>
        )}
      </div>
      {job === "cancel" && <CancelOrder o={o} onClose={close} />}
      {job === "return" && <ReturnForm o={o} onClose={close} />}
    </>
  );
}
