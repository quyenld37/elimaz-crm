// Làm một mục của menu trạng thái, từ danh sách hay từ chi tiết đều qua đây: việc bấm là xong (xác nhận, chờ khách, kiểm
// tra với hãng) hay việc cần hộp hỏi thêm (hủy, mở lại, báo hoàn, nhận hàng, trả hàng).
import { useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { PackageX } from "lucide-react";
import { toast } from "sonner";
import {
  cancelShipment,
  getOrder,
  getShipment,
  requestShipmentReturn,
  searchVariants,
  syncShipment,
  type Order,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ErrorBlock, PERM, usePerms } from "../../shared/khung";
import { PayLinkDialog } from "../payments/PayLinkDialog";
import { SHIPMENT_TOPIC } from "../shipping/useShipment";
import { CancelOrder } from "./CancelOrder";
import { DuplicatesPopup } from "./DuplicatesPopup";
import { DeleteOrder } from "./DeleteOrder";
import { copyDraft, type FormDraft } from "./formRules";
import { failToast, sendAct, type Act } from "./orderActions";
import { ORDER_TOPIC, orderKey, useOrder } from "./orderData";
import type { ActKey } from "./orderMenu";
import { ReasonDialog } from "./ReasonDialog";
import { ReceiveReturn } from "./ReceiveReturn";
import { ReopenOrder } from "./ReopenOrder";
import { ReturnForm } from "./ReturnForm";

/** Tab của chi tiết đơn (đường link ?don=…&tab=…). */
export type DetailTab = "tin" | "sua" | "in" | "gui" | "lich";
export const DETAIL_TABS: readonly DetailTab[] = ["tin", "sua", "in", "gui", "lich"];

type DialogKey = "cancel" | "delete" | "askReturn" | "receive" | "makeReturn" | "reopen" | "reopenShip" | "payLink";
type QuickKey = "confirm" | "wait" | "unwait";

const QUICK: Readonly<Record<QuickKey, { done: string; fail: string; act: (id: string, version: number) => Act }>> = {
  confirm: {
    done: "Đã xác nhận đơn",
    fail: "Chưa xác nhận được đơn",
    act: (id, version) => ({ kind: "confirm", id, version }),
  },
  wait: {
    done: "Đã chuyển sang Chờ xác nhận, đơn",
    fail: "Chưa chuyển được sang Chờ xác nhận, đơn",
    act: (id, version) => ({ kind: "pending", id, version, reason: "awaiting_customer" }),
  },
  unwait: {
    done: "Đã bỏ chờ khách, đơn",
    fail: "Chưa bỏ chờ khách được, đơn",
    act: (id, version) => ({ kind: "pending", id, version }),
  },
};

const RETURN_REASONS = [
  { key: "refused", text: "Khách không nhận" },
  { key: "unreachable", text: "Không liên lạc được khách" },
  { key: "wrong", text: "Sai địa chỉ" },
  { key: "other", text: "Lý do khác" },
] as const;

export function useOrderJobs(
  go: (id: string, tab: DetailTab) => void,
  /** Mở form Thêm đơn với nội dung của đơn gốc. */
  onCopy: (draft: FormDraft) => void,
  /** Đơn vừa bị xóa: đóng chi tiết nếu đang mở đơn đó. */
  onDeletedOrder: (id: string) => void,
): {
  run: (act: ActKey, o: { id: string; code: string }) => void;
  busy: string | null;
  /** Mở popup các đơn nghi trùng với đơn này. */
  showTwins: (id: string, readOnly?: boolean) => void;
  dialogs: ReactNode;
} {
  const qc = useQueryClient();
  const { can } = usePerms();
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ key: DialogKey; id: string } | null>(null);
  const [twins, setTwins] = useState<{ id: string; readOnly: boolean } | null>(null);
  const write = useWriteAction(sendAct);
  const sync = useWriteAction((key, b: { id: string }) =>
    unwrap(syncShipment({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );

  const detach = useWriteAction((key, b: { id: string }) =>
    unwrap(
      cancelShipment({
        path: { id: b.id },
        body: { reason: "Hãng chưa nhận đơn, gỡ vận đơn để sửa đơn" },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );

  // Đọc lại đơn ngay trước khi ghi: dòng của danh sách không mang version.
  const quick = async (key: QuickKey, id: string) => {
    const fresh = await unwrap(getOrder({ path: { id } }));
    const r = await write.run(QUICK[key].act(id, fresh.version ?? 0));
    if (r.ok) toast.success(`${QUICK[key].done} ${fresh.code}`);
    else failToast(`${QUICK[key].fail} ${fresh.code}`, r.error);
  };
  const check = async (id: string) => {
    const { currentShipmentId } = await unwrap(getOrder({ path: { id } }));
    if (currentShipmentId === undefined) return;
    const r = await sync.run({ id: currentShipmentId });
    if (r.ok) toast.info("Đã hỏi hãng, có kết quả sẽ tự hiện");
    else failToast("Chưa hỏi được hãng", r.error);
    void qc.invalidateQueries({ queryKey: queryKey(SHIPMENT_TOPIC) });
  };
  // Đọc lại vận đơn ngay trước khi gỡ: hãng vừa nhận đơn thì không được hủy nhầm vận đơn thật.
  const editUnsent = async (id: string) => {
    const { currentShipmentId } = await unwrap(getOrder({ path: { id } }));
    if (currentShipmentId !== undefined) {
      const s = await unwrap(getShipment({ path: { id: currentShipmentId } }));
      if (s.createState !== "not_sent") {
        void qc.invalidateQueries({ queryKey: queryKey(SHIPMENT_TOPIC) });
        toast.info("Vận đơn vừa đổi trạng thái, xem lại rồi làm tiếp");
        return;
      }
      const r = await detach.run({ id: currentShipmentId });
      if (!r.ok) {
        failToast("Chưa mở sửa được đơn", r.error);
        return;
      }
      await qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    }
    go(id, "sua");
  };
  const now = (id: string, job: Promise<void>) => {
    setBusy(id);
    void job
      .catch((e: unknown) => {
        failToast("Chưa làm được", e);
      })
      .finally(() => {
        setBusy(null);
        void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
      });
  };

  const run = (act: ActKey, { id }: { id: string }) => {
    switch (act) {
      case "view":
        go(id, "tin");
        return;
      case "ship":
        go(id, "gui");
        return;
      case "edit":
        go(id, "sua");
        return;
      case "confirm":
      case "wait":
      case "unwait":
        now(id, quick(act, id));
        return;
      case "editUnsent":
        now(id, editUnsent(id));
        return;
      case "check":
        now(id, check(id));
        return;
      case "carrierCancel":
      case "cancel":
        setDialog({ key: "cancel", id });
        return;
      case "copy":
        now(
          id,
          unwrap(getOrder({ path: { id } })).then(async (o) => {
            const keep = { discount: can(PERM.orderDiscount), price: can(PERM.orderPrice) };
            onCopy(copyDraft(o, keep, keep.price ? undefined : await listPrices(o.items)));
          }),
        );
        return;
      default:
        setDialog({ key: act, id });
    }
  };
  const close = () => {
    setDialog(null);
  };
  const onDeleted = () => {
    if (dialog !== null) onDeletedOrder(dialog.id);
    close();
  };
  return {
    run,
    busy,
    showTwins: (id, readOnly = false) => {
      setTwins({ id, readOnly });
    },
    dialogs: (
      <>
        {twins !== null && (
          <DuplicatesPopup
            id={twins.id}
            readOnly={twins.readOnly}
            onClose={() => {
              setTwins(null);
            }}
          />
        )}
        {dialog !== null && (
          <LoadOrder key={dialog.id} id={dialog.id} onClose={close}>
            {(o) => {
              switch (dialog.key) {
                case "cancel":
                  return <CancelOrder o={o} onClose={close} />;
                case "delete":
                  return <DeleteOrder o={o} onClose={close} onDone={onDeleted} />;
                case "askReturn":
                  return <AskReturn o={o} onClose={close} />;
                case "receive":
                  return <ReceiveReturn o={o} onClose={close} />;
                case "makeReturn":
                  return <ReturnForm o={o} onClose={close} />;
                case "payLink":
                  return <PayLinkDialog o={o} onClose={close} />;
                case "reopen":
                case "reopenShip":
                  return (
                    <ReopenOrder
                      o={o}
                      onClose={close}
                      onDone={() => {
                        close();
                        if (dialog.key === "reopenShip") go(o.id, "gui");
                      }}
                    />
                  );
              }
            }}
          </LoadOrder>
        )}
      </>
    ),
  };
}

/** Giá niêm yết hiện tại của các món, theo variantId. */
async function listPrices(items: Order["items"]): Promise<ReadonlyMap<string, number>> {
  const skus = [...new Set(items.map((i) => i.sku))];
  const hits = await Promise.all(skus.map((q) => unwrap(searchVariants({ query: { q, limit: 50 } }))));
  return new Map(hits.flat().map((h) => [h.variantId, h.price]));
}

/** Hộp cần đơn đầy đủ (version, món): đọc xong mới mở; đọc lỗi thì báo. */
export function LoadOrder({
  id,
  onClose,
  children,
}: {
  id: string;
  onClose: () => void;
  children: (o: Order) => ReactNode;
}) {
  const q = useOrder(id);
  if (q.data !== undefined) return children(q.data);
  if (q.isError) return <LoadError error={q.error} onRetry={() => void q.refetch()} onClose={onClose} />;
  return null;
}

function AskReturn({ o, onClose }: { o: Order; onClose: () => void }) {
  const qc = useQueryClient();
  const write = useWriteAction((key, b: { id: string; reason: string }) =>
    unwrap(
      requestShipmentReturn({ path: { id: b.id }, body: { reason: b.reason }, headers: { "Idempotency-Key": key } }),
    ),
  );
  return (
    <ReasonDialog
      o={o}
      icon={PackageX}
      title={`Báo hãng hoàn đơn ${o.code}`}
      text="Ghi yêu cầu chở hàng về shop vào vận đơn"
      next={[
        ["Ngay bây giờ", "Yêu cầu hoàn được ghi vào vận đơn"],
        ["Việc cần làm", "Nhắn SPX ở nhóm chat chung, tin mẫu nằm ở khối Vận chuyển của đơn"],
      ]}
      confirm="Báo hãng hoàn hàng"
      reasons={RETURN_REASONS}
      busy={write.pending}
      error={write.message}
      onClose={onClose}
      onConfirm={(reason, note) => {
        const { currentShipmentId } = o;
        if (currentShipmentId === undefined) return;
        const text = RETURN_REASONS.find((r) => r.key === reason)?.text ?? "";
        const full = [text, note].filter((x) => x !== "").join(": ");
        void write.run({ id: currentShipmentId, reason: full }).then((r) => {
          if (!r.ok) {
            failToast(`Chưa báo hoàn được đơn ${o.code}`, r.error);
            return;
          }
          void qc.invalidateQueries({ queryKey: queryKey(SHIPMENT_TOPIC) });
          void qc.invalidateQueries({ queryKey: orderKey(o.id) });
          toast.success(`Đã ghi yêu cầu hoàn đơn ${o.code}`);
          onClose();
        });
      }}
    />
  );
}

function LoadError({ error, onRetry, onClose }: { error: unknown; onRetry: () => void; onClose: () => void }) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent>
        <DialogTitle className="sr-only">Chưa tải được đơn</DialogTitle>
        <DialogDescription className="sr-only">Đọc đơn bị lỗi</DialogDescription>
        <ErrorBlock error={error} what="đơn này" onRetry={onRetry} />
      </DialogContent>
    </Dialog>
  );
}
