// Phiếu nhặt hàng /warehouse/picking-list?shipmentIds=…&warehouseId=… (HV25, chủ shop giữ tên 19/12 G6; chuyển sang
// khung mới ở Task 719): trang in A4 đen trắng, gom theo mẫu rồi kê theo đơn; API không trả địa chỉ, SĐT khách nên
// trang không có. Nút "In" gọi hộp in của trình duyệt; vỏ app ẩn khi in (print:hidden).
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router";
import { Printer } from "lucide-react";
import { getPickingList, listWarehouses } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Code, EmptyBlock, ErrorBlock, LoadingLines, Money, Num, PageHeader } from "../../shared/khung";
import { MAX_SELECT, carrierName } from "./warehouseRules";

const BACK = "/warehouse/pack";

/** Lề trang như các trang khác của khung (ListDetail: p-3, md:p-5); khi in thì bỏ lề, tờ phiếu tự có lề. */
export function PickingListPrint() {
  return (
    <div className="flex min-w-0 flex-col gap-4 p-3 md:p-5 print:p-0">
      <PickingListBody />
    </div>
  );
}

function PickingListBody() {
  const [sp] = useSearchParams();
  const ids = sp.getAll("shipmentIds").slice(0, MAX_SELECT);
  const warehouseId = sp.get("warehouseId") ?? "";
  const [printedAt] = useState(() => new Date().toISOString());
  const list = useQuery({
    queryKey: queryKey("fulfillment.picking-list", ids),
    queryFn: () => unwrap(getPickingList({ query: { shipmentIds: ids } })),
    enabled: ids.length > 0,
  });
  const warehouses = useQuery({
    queryKey: queryKey("inventory.warehouses"),
    queryFn: () => unwrap(listWarehouses()),
    enabled: warehouseId !== "",
  });
  const whName = warehouses.data?.find((w) => w.id === warehouseId)?.name;
  const head = (print: boolean) => (
    <div className="print:hidden">
      <PageHeader
        title="Phiếu nhặt hàng"
        actions={
          print && (
            <Button
              onClick={() => {
                window.print();
              }}
            >
              <Printer />
              In
            </Button>
          )
        }
      />
    </div>
  );

  if (ids.length === 0) {
    return (
      <>
        {head(false)}
        <EmptyBlock
          title="Chưa chọn vận đơn"
          text='Chọn đơn ở trang Đóng gói rồi bấm "In phiếu nhặt".'
          action={
            <Button variant="outline" asChild>
              <a href={BACK}>Về Đóng gói</a>
            </Button>
          }
        />
      </>
    );
  }
  if (list.isError) {
    const e = list.error;
    return (
      <>
        {head(false)}
        <ErrorBlock
          what="phiếu nhặt"
          requestId={e instanceof ApiError ? e.requestId : undefined}
          onRetry={() => void list.refetch()}
        />
      </>
    );
  }
  if (list.data === undefined) return <LoadingLines className="p-5" />;
  const { lines, orders } = list.data;
  const items = orders.reduce((s, o) => s + o.itemCount, 0);
  return (
    <>
      {head(true)}
      <div
        aria-label="Phiếu nhặt hàng"
        className="mx-auto flex w-full max-w-4xl flex-col gap-5 bg-background p-5 text-foreground print:max-w-none print:p-0 print:text-black"
      >
        <div>
          <h2 className="text-lg font-semibold">Phiếu nhặt hàng{whName === undefined ? "" : ` · ${whName}`}</h2>
          <p className="text-sm text-muted-foreground print:text-black">
            In {shortTime(printedAt)} · {orders.length} đơn · {items} món
          </p>
        </div>
        <Table>
          <TableCaption className="caption-top text-left font-medium text-foreground">Gom theo mẫu</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Mẫu</TableHead>
              <TableHead>Tên</TableHead>
              <TableHead className="text-right">SL</TableHead>
              <TableHead>Đơn</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {lines.map((l) => (
              <TableRow key={l.sku}>
                <TableCell>
                  <Code className="font-semibold">{l.sku}</Code>
                </TableCell>
                <TableCell className="whitespace-normal">
                  {l.variant === undefined ? l.name : `${l.name} · ${l.variant}`}
                </TableCell>
                <TableCell className="text-right">
                  <Num value={l.qty} />
                </TableCell>
                <TableCell className="text-xs whitespace-normal">{l.orderCodes.join(", ")}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <Table>
          <TableCaption className="caption-top text-left font-medium text-foreground">Kê theo đơn</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Đơn</TableHead>
              <TableHead>Vận đơn</TableHead>
              <TableHead>Hãng</TableHead>
              <TableHead className="text-right">Món</TableHead>
              <TableHead className="text-right">Thu hộ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {orders.map((o) => (
              <TableRow key={o.code}>
                <TableCell>
                  <Code className="font-semibold">{o.code}</Code>
                </TableCell>
                <TableCell>
                  <Code>{o.trackingCode ?? o.shipmentCode}</Code>
                </TableCell>
                <TableCell>{o.carrier === "self" ? "Tự giao" : carrierName(o.carrier)}</TableCell>
                <TableCell className="text-right">
                  <Num value={o.itemCount} />
                </TableCell>
                <TableCell className="text-right">
                  <Money value={o.codAmount} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        <p className="text-xs text-muted-foreground print:text-black">
          Trang in theo khổ A4, chữ đen; không in địa chỉ, SĐT khách (nhãn hãng đã có).
        </p>
      </div>
    </>
  );
}
