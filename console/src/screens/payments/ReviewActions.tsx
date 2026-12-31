// Nút xử lý của một dòng Cần xử lý và hộp của từng nút (plan việc 5). Hộp do màn giữ, không nằm trong dòng: danh sách tải lại
// giữa chừng thì hộp vẫn còn.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { usePerms } from "../../shared/khung";
import { AttachDialog } from "./AttachDialog";
import { CancelRefundDialog } from "./CancelRefundDialog";
import type { BankTxn } from "./txnApi";
import {
  AckDialog,
  DuplicateDialog,
  NoteDialog,
  RefundDialog,
  RestToCodDialog,
  SeparateDialog,
  WaitDialog,
} from "./ResolveDialog";
import { RestoreDialog } from "./RestoreDialog";
import { actionsFor, type ReviewAct } from "./reviewRules";
import type { JobProps } from "./TxnPopup";

export function ReviewActions({ t, onAct }: { t: BankTxn; onAct: (t: BankTxn, act: ReviewAct) => void }) {
  const { can } = usePerms();
  const actions = actionsFor(t, can);
  if (actions.length === 0) return null;
  return (
    <div className="mt-1.5 flex flex-col items-start gap-1.5 max-md:mt-0 max-md:w-full max-md:items-stretch">
      {actions.map(({ act, text }) => (
        <Button
          key={act}
          variant="outline"
          size="sm"
          className="max-md:h-11"
          onClick={(e) => {
            // Bấm cả dòng là mở đơn; nút thì không.
            e.stopPropagation();
            onAct(t, act);
          }}
        >
          {text}
        </Button>
      ))}
    </div>
  );
}

export function ReviewJob({ act, ...p }: JobProps & { act: ReviewAct }) {
  const [refund, setRefund] = useState(false);
  if (refund) return <RefundDialog {...p} />;
  switch (act) {
    case "restore":
      return (
        <RestoreDialog
          {...p}
          onRefund={() => {
            setRefund(true);
          }}
        />
      );
    case "refund":
      return <RefundDialog {...p} />;
    case "excess":
      return <RefundDialog {...p} excess />;
    case "wait":
      return <WaitDialog {...p} />;
    case "cod":
      return <RestToCodDialog {...p} />;
    case "cancel":
      return <CancelRefundDialog {...p} />;
    case "attach":
      return <AttachDialog {...p} />;
    case "byHand":
      return <NoteDialog {...p} resolution="refunded_manually" />;
    case "notOrder":
      return <NoteDialog {...p} resolution="not_order_money" />;
    case "ack":
      return <AckDialog {...p} />;
    case "duplicate":
      return <DuplicateDialog {...p} />;
    case "separate":
      return <SeparateDialog {...p} />;
  }
}
