// Chi tiết một hóa đơn bán lẻ, mở tại chỗ trên danh sách (docs/plan/kenh-ban.md, việc A3): món, tiền, hình thức thanh
// toán, người bán, ca, lịch sử; từ đây lập phiếu trả hàng (A5). In lại (A7); sửa, xóa hóa đơn: khóa.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Printer, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { queryKey } from "../../app/queryClient";
import {
  DialogBar,
  DialogPending,
  FullDialog,
  LoadingLines,
  LockedItems,
  Money,
  Section,
  SmallFact,
  displayPhone,
  formatCount,
  formatDateTime,
  useLinkParams,
  usePerms,
} from "../../shared/khung";
import { BILL_PARAM, Goods, POS_KEYS, ReturnBadge, payLines } from "./billParts";
import { BillReprint } from "./BillPrint";
import { PERM_POS_RETURN, getPosSale, type PosBill } from "./pendingApi";
import { Row } from "./PosPay";
import { PosReturnForm } from "./PosReturnForm";
import { returnableQty } from "./returnMoney";

/** Đặt trong màn danh sách: đường link có `?hd=<mã>` thì mở chi tiết hóa đơn đó. */
export function BillDetailHost() {
  const [sp, change] = useLinkParams();
  const id = sp.get(BILL_PARAM);
  if (id === null || id === "") return null;
  return (
    <BillDetail
      key={id}
      id={id}
      onClose={() => {
        change({ [BILL_PARAM]: "" });
      }}
    />
  );
}

function BillDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({ queryKey: queryKey(POS_KEYS.sales, "one", id), queryFn: () => getPosSale(id) });
  const [returning, setReturning] = useState(false);
  const [printing, setPrinting] = useState(false);
  const canReturn = usePerms().can(PERM_POS_RETURN);
  const bill = q.data;
  return (
    <FullDialog title="Chi tiết hóa đơn" text="Món, tiền, thanh toán và lịch sử của hóa đơn bán lẻ" onClose={onClose}>
      <DialogBar onClose={onClose} className="items-center border-b">
        <h2 className="text-base font-semibold tabular-nums">Hóa đơn {bill?.code}</h2>
        {bill !== undefined && (
          <>
            <ReturnBadge bill={bill} />
            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                className="h-10"
                onClick={() => {
                  setPrinting(true);
                }}
              >
                <Printer /> In lại
              </Button>
              <LockedItems items={["Sửa hóa đơn", "Xóa hóa đơn"]} />
              {canReturn && (
                <Button
                  className="h-10"
                  disabled={returnableQty(bill.lines) === 0}
                  onClick={() => {
                    setReturning(true);
                  }}
                >
                  <Undo2 /> Tạo phiếu trả hàng
                </Button>
              )}
            </div>
          </>
        )}
      </DialogBar>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {bill === undefined ? (
          <DialogPending
            q={q}
            what="hóa đơn"
            missing={{ title: "Không tìm thấy hóa đơn", text: "Hóa đơn này không còn hoặc đường link sai." }}
            onClose={onClose}
          >
            <LoadingLines n={8} />
          </DialogPending>
        ) : (
          <BillBody bill={bill} />
        )}
      </div>
      {printing && bill !== undefined && (
        <BillReprint
          bill={bill}
          onClose={() => {
            setPrinting(false);
          }}
        />
      )}
      {returning && bill !== undefined && (
        <PosReturnForm
          bill={bill}
          onClose={() => {
            setReturning(false);
          }}
        />
      )}
    </FullDialog>
  );
}

const HEAD = "text-small font-semibold text-foreground-mid";

function BillBody({ bill }: { bill: PosBill }) {
  const p = bill.payment;
  return (
    <div className="mx-auto grid w-full max-w-7xl items-start gap-4 p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="flex min-w-0 flex-col gap-4">
        {returnableQty(bill.lines) === 0 && (
          <p className="rounded-lg border border-st-amber-line bg-st-amber-bg px-3 py-2 text-sm text-st-amber-fg">
            Hóa đơn đã trả hết, không lập thêm phiếu trả được.
          </p>
        )}
        <Section title={`Sản phẩm (${formatCount(bill.lines.length)})`} className="px-0 py-0">
          <Table className="min-w-160">
            <TableHeader className="bg-muted">
              <TableRow className="hover:bg-inherit">
                <TableHead className={`${HEAD} pl-4`}>Sản phẩm</TableHead>
                <TableHead className={`${HEAD} text-right`}>Giá bán</TableHead>
                <TableHead className={`${HEAD} text-right`}>SL</TableHead>
                <TableHead className={`${HEAD} text-right`}>Chiết khấu</TableHead>
                <TableHead className={`${HEAD} text-right`}>Thành tiền</TableHead>
                <TableHead className={`${HEAD} pr-4 text-right`}>Đã trả</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {bill.lines.map((l) => (
                <TableRow key={l.id} className="hover:bg-inherit">
                  <TableCell className="py-2.5 pl-4 whitespace-normal">
                    <Goods l={l} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Money value={l.unitPrice} />
                  </TableCell>
                  <TableCell className="text-right tabular-nums">{formatCount(l.qty)}</TableCell>
                  <TableCell className="text-right">{l.discount > 0 && <Money value={l.discount} />}</TableCell>
                  <TableCell className="text-right font-semibold">
                    <Money value={l.total} />
                  </TableCell>
                  <TableCell className="pr-4 text-right tabular-nums">
                    {l.returnedQty > 0 ? `${formatCount(l.returnedQty)} / ${formatCount(l.qty)}` : ""}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Section>
        {bill.returns.length > 0 && (
          <Section title="Phiếu trả hàng">
            <ul className="flex flex-col gap-2">
              {bill.returns.map((r) => (
                <li key={r.id} className="flex items-baseline justify-between gap-3 text-sm tabular-nums">
                  <span>
                    <span className="font-semibold">{r.code}</span>
                    <span className="text-foreground-mid"> · {formatDateTime(r.createdAt)}</span>
                  </span>
                  <span>
                    Trả khách <Money value={r.refundAmount} className="font-semibold" />
                  </span>
                </li>
              ))}
            </ul>
          </Section>
        )}
        <Section title="Lịch sử">
          <ul className="flex flex-col gap-2">
            {bill.history.map((h, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-3 text-sm">
                <span className="w-28 shrink-0 text-xs text-foreground-mid tabular-nums">{formatDateTime(h.at)}</span>
                <span className="min-w-0 flex-1">{h.text}</span>
                <span className="text-xs text-foreground-mid">{h.byName}</span>
              </li>
            ))}
          </ul>
        </Section>
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        <Section title="Thanh toán" className="flex flex-col gap-2.5">
          <Row label={`Tổng tiền (${formatCount(bill.lines.reduce((s, l) => s + l.qty, 0))} món)`}>
            <Money value={bill.goods} className="text-sm" />
          </Row>
          {bill.orderDiscount > 0 && (
            <Row label="Chiết khấu hóa đơn">
              <Money value={-bill.orderDiscount} className="text-sm" />
            </Row>
          )}
          {bill.couponDiscount > 0 && (
            <Row label={`Coupon ${bill.couponCode ?? ""}`}>
              <Money value={-bill.couponDiscount} className="text-sm" />
            </Row>
          )}
          <div className="flex items-baseline justify-between gap-3 border-t pt-2.5">
            <span className="text-base font-semibold">Tổng thanh toán</span>
            <Money value={bill.grandTotal} className="text-big font-bold tracking-tight" />
          </div>
          <ul className="flex flex-col gap-1 border-t pt-2.5 text-sm tabular-nums">
            {payLines(bill).map((t) => (
              <li key={t}>{t}</li>
            ))}
            {bill.creditFrom !== undefined && (
              <li className="text-xs text-foreground-mid">Đổi hàng từ phiếu trả {bill.creditFrom.code}</li>
            )}
          </ul>
          {p.change > 0 && (
            <Row label={`Khách đưa ${formatCount(p.tendered)}đ, tiền thừa`}>
              <Money value={p.change} className="text-sm" />
            </Row>
          )}
        </Section>
        <Section title="Thông tin">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <SmallFact label="Khách hàng">{bill.customerName === "" ? "Khách lẻ" : bill.customerName}</SmallFact>
            <SmallFact label="Số điện thoại">
              {bill.customerPhone === undefined ? "Không có" : displayPhone(bill.customerPhone)}
            </SmallFact>
            <SmallFact label="NV bán hàng">{bill.sellerName}</SmallFact>
            <SmallFact label="Người tạo">{bill.createdByName}</SmallFact>
            <SmallFact label="Thời gian">{formatDateTime(bill.createdAt)}</SmallFact>
            <SmallFact label="Ca làm việc">Mở {formatDateTime(bill.shiftOpenedAt)}</SmallFact>
          </dl>
          {bill.note !== "" && (
            <p className="mt-3 rounded-lg bg-st-amber-bg px-3 py-2 text-sm text-st-amber-fg">Ghi chú: {bill.note}</p>
          )}
        </Section>
      </div>
    </div>
  );
}
