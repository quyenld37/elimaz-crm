// Hộp hỏi lại trước khi gửi hãng nhiều đơn: bảng từng đơn (khách, tiền thu, phí SPX), tổng, rồi kết quả từng đơn. Đơn nào
// chưa gửi được thì nói lý do ngay dưới dòng và có nút Sửa đơn.
import type { OrderListItem } from "../../api";
import { useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Printer, TriangleAlert, Truck } from "lucide-react";
import { toast } from "sonner";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "cn";
import { Money, PERM, Popup, PopupFooter, formatCount, usePerms } from "../../shared/khung";
import { areaText } from "./listRules";
import { ORDER_TOPIC } from "./orderData";
import { useShipSend } from "./useShipSend";

const COLS = "sm:grid sm:grid-cols-[8rem_minmax(0,1fr)_7rem_7rem] sm:items-center sm:gap-4";

export function ShipDialog({
  rows,
  onPrint,
  onFix,
  onClose,
}: {
  rows: readonly OrderListItem[];
  onPrint: (ids: readonly string[]) => void;
  /** Mở đơn ở form sửa. */
  onFix: (id: string) => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const { can } = usePerms();
  const s = useShipSend(rows.map((r) => r.id));
  const done = s.results.size > 0 && !s.sending;
  const sentIds = rows.map((r) => r.id).filter((id) => s.results.get(id)?.state === "sent");
  const bad = rows.filter((r) => {
    const res = s.results.get(r.id);
    return res === undefined ? s.prices.get(r.id)?.ok === false : res.state !== "sent";
  }).length;
  // Tổng tính trên đúng các đơn đang đếm: trước khi gửi là đơn có phí, gửi xong là đơn đã gửi.
  const counted = rows.flatMap((r) => {
    const p = s.prices.get(r.id);
    return p?.ok === true && (!done || sentIds.includes(r.id)) ? [{ cod: r.codAmount, fee: p.fee }] : [];
  });
  const submit = async () => {
    const { sent, rest } = await s.send();
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    if (sent > 0) toast.success(`Đã gửi SPX ${formatCount(sent)} đơn`);
    if (rest > 0) {
      const text = { description: "Xem lý do ở từng đơn trong bảng.", duration: 10_000 };
      if (sent > 0) toast.warning(`${formatCount(rest)} đơn chưa gửi được`, text);
      else toast.error(`${formatCount(rest)} đơn chưa gửi được`, text);
    }
  };
  const sums = [
    {
      k: done ? "Đã gửi" : "Gửi được",
      v: `${formatCount(counted.length)}/${formatCount(rows.length)} đơn`,
    },
    { k: "Tổng thu người nhận", v: <Money value={counted.reduce((n, x) => n + x.cod, 0)} /> },
    { k: "Tổng phí SPX", v: <Money value={counted.reduce((n, x) => n + x.fee, 0)} /> },
  ];
  return (
    <Popup
      icon={Truck}
      size="lg"
      title={`Gửi ${formatCount(rows.length)} đơn sang SPX`}
      text="Có thể hủy vận đơn khi SPX chưa lấy hàng."
      busy={s.sending}
      onClose={onClose}
    >
      <dl className="grid grid-cols-3 divide-x border-b">
        {sums.map(({ k, v }) => (
          <div key={k} className="px-5 py-3 max-sm:px-3">
            <dt className="text-xs text-foreground-mid">{k}</dt>
            <dd className="mt-0.5 text-base font-semibold tabular-nums">
              {s.loading && !done ? <Skeleton className="h-6 w-20" /> : v}
            </dd>
          </div>
        ))}
      </dl>
      {bad > 0 && (
        <p className="flex items-center gap-2 border-b bg-st-amber-bg px-5 py-2.5 text-st-amber-fg">
          <TriangleAlert className="size-4 shrink-0" aria-hidden />
          {formatCount(bad)} đơn chưa gửi được, xem lý do ở từng đơn bên dưới.
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div
          className={cn(
            "sticky top-0 z-10 hidden border-b bg-muted px-5 py-2 text-small font-semibold text-foreground-mid",
            COLS,
          )}
        >
          <span>ID</span>
          <span>Khách hàng</span>
          <span className="text-right">Thu người nhận</span>
          <span className="text-right">Phí SPX</span>
        </div>
        <ul className="divide-y">
          {rows.map((r) => {
            const p = s.prices.get(r.id);
            const res = s.results.get(r.id);
            const problem = res !== undefined && res.state !== "sent" ? res.reason : p?.ok === false ? p.reason : null;
            return (
              <li key={r.id} className="px-5 py-3">
                <div className={cn("flex flex-wrap items-baseline gap-x-3 gap-y-1", COLS)}>
                  <span className="font-semibold tabular-nums">{r.code}</span>
                  <span className="min-w-0 max-sm:order-last max-sm:basis-full">
                    <span className="block truncate font-medium">{r.customerName}</span>
                    <span className="block truncate text-xs text-foreground-mid">
                      {[`${formatCount(r.itemCount)} sản phẩm`, areaText(r)].filter((x) => x !== "").join(" · ")}
                    </span>
                  </span>
                  <span className="text-right max-sm:ml-auto">
                    <Money value={r.codAmount} className="font-semibold" />
                  </span>
                  <span className="flex justify-end">
                    {res?.state === "sent" ? (
                      <span className="flex items-center gap-1 font-medium text-st-green-fg">
                        <CircleCheck className="size-4" aria-hidden /> Đã gửi
                      </span>
                    ) : p === undefined ? (
                      <Skeleton className="h-4 w-16" />
                    ) : p.ok ? (
                      <Money value={p.fee} />
                    ) : (
                      <span className="text-foreground-mid">Chưa có</span>
                    )}
                  </span>
                </div>
                {problem !== null && (
                  <div
                    className={cn(
                      "mt-2 flex items-center gap-3 rounded-lg py-1.5 pr-1.5 pl-3",
                      res?.state === "unsure" ? "bg-st-amber-bg text-st-amber-fg" : "bg-st-red-bg text-st-red-fg",
                    )}
                  >
                    <span className="min-w-0 flex-1">{problem}</span>
                    <Button
                      variant="outline"
                      size="sm"
                      className="text-foreground max-md:h-9"
                      disabled={s.sending}
                      onClick={() => {
                        onFix(r.id);
                      }}
                    >
                      {res?.state === "unsure" ? "Xem đơn" : "Sửa đơn"}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {done ? (
        <PopupFooter
          cancel="Đóng"
          onCancel={onClose}
          {...(sentIds.length > 0 &&
            can(PERM.shipmentPrint) && {
              confirm: `In ${formatCount(sentIds.length)} đơn`,
              icon: Printer,
              onConfirm: () => {
                onClose();
                onPrint(sentIds);
              },
            })}
        />
      ) : (
        <PopupFooter
          confirm={s.sending ? "Đang gửi…" : s.loading ? "Đang lấy phí…" : `Gửi ${formatCount(s.ready)} đơn`}
          icon={Truck}
          busy={s.sending}
          disabled={s.loading || s.ready === 0}
          onCancel={onClose}
          onConfirm={() => void submit()}
        />
      )}
    </Popup>
  );
}
