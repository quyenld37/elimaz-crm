// Thanh "Đã chọn n đơn": Xác nhận, Gửi sang hãng, In đơn, Bỏ chọn; việc hàng loạt khác của Nhanh còn khóa.
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ChevronDown, CircleCheck, Printer, Truck, X } from "lucide-react";
import { toast } from "sonner";
import { getOrder, type OrderListItem } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Spinner } from "@/components/ui/spinner";
import { LockedItem, PERM, TEXT_LATER, formatCount } from "../../shared/khung";
import { awaitsPayment, bulkHold, bulkReason, confirmable, sendable } from "./listRules";
import { sendAct } from "./orderActions";
import { ORDER_TOPIC } from "./orderData";
import { ShipDialog } from "./ShipDialog";

const LOCKED = [
  "Đổi hãng vận chuyển",
  "Gắn, gỡ nhãn",
  "Đổi nhân viên",
  "Đổi kho hàng",
  "Gộp đơn",
  "Tách đơn",
  "Xuất dữ liệu",
  "Thêm vào biên bản bàn giao",
  "Xóa",
];

export function BulkBar({
  chosen,
  can,
  onPicked,
  onPrint,
  onFix,
}: {
  chosen: readonly OrderListItem[];
  can: (p: string) => boolean;
  onPicked: (ids: ReadonlySet<string>) => void;
  onPrint: (ids: readonly string[]) => void;
  /** Mở đơn ở form sửa. */
  onFix: (id: string) => void;
}) {
  const qc = useQueryClient();
  const write = useWriteAction(sendAct);
  const [busy, setBusy] = useState(false);
  const [shipping, setShipping] = useState<readonly OrderListItem[] | null>(null);
  const hold = bulkHold(chosen);
  // Đơn đang chờ khách chuyển khoản thì không in.
  const free = chosen.filter((o) => !awaitsPayment(o));
  const toConfirm = chosen.filter(confirmable);
  const toShip = chosen.filter((o) => sendable(o) && (o.status === "confirmed" || can(PERM.orderConfirm)));

  // Lần lượt từng đơn: đọc lại version rồi xác nhận; đơn không thành thì còn tích và nói lý do.
  const confirmAll = async () => {
    setBusy(true);
    const left = new Set(chosen.map((o) => o.id));
    const errors: { id: string; code: string; why: string }[] = [];
    for (const o of toConfirm) {
      try {
        const { version = 0 } = await unwrap(getOrder({ path: { id: o.id } }));
        const r = await write.run({ kind: "confirm", id: o.id, version });
        if (r.ok) left.delete(o.id);
        else errors.push({ id: o.id, code: o.code, why: bulkReason(r.error) });
      } catch (e) {
        errors.push({ id: o.id, code: o.code, why: bulkReason(e) });
      }
    }
    setBusy(false);
    const done = toConfirm.length - errors.length;
    if (done > 0) toast.success(`Đã xác nhận ${formatCount(done)} đơn`);
    if (errors.length > 0) {
      const t: string | number = toast.error(`${formatCount(errors.length)} đơn chưa xác nhận được`, {
        description: (
          <ul className="mt-1 flex max-h-60 flex-col gap-1.5 overflow-y-auto">
            {errors.map((x) => (
              <li key={x.id}>
                <Button
                  variant="link"
                  className="h-auto p-0 font-semibold text-primary-strong tabular-nums underline"
                  onClick={() => {
                    toast.dismiss(t);
                    onFix(x.id);
                  }}
                >
                  {x.code}
                </Button>
                <span className="block text-foreground-mid">{x.why}</span>
              </li>
            ))}
          </ul>
        ),
        duration: 15_000,
      });
    }
    onPicked(left);
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  };

  const count = (n: number) => n > 0 && <span className="tabular-nums">({formatCount(n)})</span>;
  const btn = "h-9 max-md:h-11 max-md:flex-1";
  return (
    <>
      <div
        role="toolbar"
        aria-label="Việc làm với các đơn đã chọn"
        className="fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-20 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] flex-wrap items-center gap-2 rounded-2xl border border-input bg-background p-2 shadow-xl max-md:w-auto md:bottom-16"
      >
        <span className="flex items-center gap-2 pr-2 pl-1 max-md:flex-1">
          <span className="grid h-7 min-w-7 place-items-center rounded-lg bg-primary px-2 font-semibold text-primary-foreground tabular-nums">
            {formatCount(chosen.length)}
          </span>
          <span className="font-semibold">đơn đã chọn</span>
        </span>
        <Button
          variant="ghost"
          className="h-9 text-foreground-mid max-md:h-11 md:order-last"
          disabled={busy}
          onClick={() => {
            onPicked(new Set());
          }}
        >
          <X /> Bỏ chọn
        </Button>
        <span className="h-6 w-px bg-border max-md:h-px max-md:basis-full" aria-hidden />
        {can(PERM.orderConfirm) && (
          <Button
            variant="outline"
            className={btn}
            disabled={busy || hold !== undefined || toConfirm.length === 0}
            onClick={() => void confirmAll()}
          >
            {busy ? <Spinner /> : <CircleCheck />} Xác nhận {count(toConfirm.length)}
          </Button>
        )}
        {can(PERM.shipmentShip) && (
          <Button
            className={btn}
            disabled={busy || hold !== undefined || toShip.length === 0}
            onClick={() => {
              setShipping(toShip);
            }}
          >
            <Truck /> Gửi sang hãng {count(toShip.length)}
          </Button>
        )}
        {can(PERM.shipmentPrint) && (
          <Button
            variant="outline"
            className={btn}
            disabled={busy || free.length === 0}
            onClick={() => {
              onPrint(free.map((o) => o.id));
            }}
          >
            <Printer /> In đơn {free.length < chosen.length && count(free.length)}
          </Button>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className={btn} disabled={busy}>
              Thêm <ChevronDown />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" side="top" className="w-64">
            {LOCKED.map((text) => (
              <LockedItem key={text} text={text} />
            ))}
            <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
          </DropdownMenuContent>
        </DropdownMenu>
        {hold !== undefined && <p className="basis-full px-1 text-xs text-st-amber-fg md:order-last">{hold}</p>}
      </div>
      {shipping !== null && (
        <ShipDialog
          rows={shipping}
          onPrint={onPrint}
          onFix={(id) => {
            // Giữ các đơn đang tích để sửa xong gửi tiếp.
            setShipping(null);
            onFix(id);
          }}
          onClose={() => {
            setShipping(null);
            onPicked(new Set());
          }}
        />
      )}
    </>
  );
}
