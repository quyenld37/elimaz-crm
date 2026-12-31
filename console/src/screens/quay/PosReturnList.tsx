// Danh sách Trả hàng tại quầy (docs/plan/kenh-ban.md, việc A5): cột như Nhanh, mỗi sản phẩm một dòng. Phiếu trả lập từ
// chi tiết hóa đơn; nút Tìm hóa đơn dẫn sang màn tìm. "Thêm mới" (trả hàng không cần hóa đơn): khóa.
import { Link } from "react-router";
import { Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { listPosReturns, type PosReturn, type PosReturnLine } from "../../api";
import { unwrap } from "../../app/errors";
import { CodeLink, LockedItems, Money, formatCount, listTime } from "../../shared/khung";
import { Buyer, DocCard, DocTable, FIND_PATH, Goods, POS_KEYS, priceCols, type DocCol } from "./billParts";
import { DocScreen } from "./DocScreen";

const RIGHT = "text-right";

/** Phiếu trả từ hóa đơn nào, và hóa đơn mới nếu khách đổi hàng. */
function Source({ r, open }: { r: PosReturn; open: (billId: string) => void }) {
  return (
    <div className="text-xs text-foreground-mid">
      Trả từ hóa đơn{" "}
      <CodeLink
        code={r.saleCode}
        onOpen={() => {
          open(r.saleId);
        }}
      />
      {r.creditUsedBy !== undefined && (
        <div>
          Đổi sang hóa đơn{" "}
          <CodeLink
            code={r.creditUsedBy.code}
            onOpen={() => {
              open(r.creditUsedBy?.id ?? "");
            }}
          />
        </div>
      )}
    </div>
  );
}

/** Đúng thứ tự cột của Nhanh. */
const cols = (today: number, open: (billId: string) => void): DocCol<PosReturn, PosReturnLine>[] => [
  {
    id: "creator",
    label: "Người tạo",
    className: "w-28",
    cell: (r) => (
      <>
        <div className="truncate">{r.createdByName}</div>
        <div className="text-xs text-foreground-mid tabular-nums">{listTime(r.createdAt, today)}</div>
      </>
    ),
  },
  { id: "code", label: "ID", className: "w-24", cell: (r) => <span className="font-semibold">{r.code}</span> },
  {
    id: "buyer",
    label: "Khách hàng",
    className: "w-36",
    cell: (r) => <Buyer name={r.customerName} phone={r.customerPhone} />,
  },
  { id: "goods", label: "Sản phẩm", line: (l) => <Goods l={l} /> },
  ...priceCols<PosReturn, PosReturnLine>(),
  { id: "refund", label: "Trả lại", className: `w-24 ${RIGHT}`, line: (l) => <Money value={l.refund} /> },
  {
    id: "fee",
    label: "Phí trả hàng",
    className: `w-24 ${RIGHT} max-xl:hidden`,
    cell: (r) => r.fee > 0 && <Money value={r.fee} />,
  },
  {
    id: "total",
    label: "Tiền trả khách",
    className: `w-28 ${RIGHT}`,
    cell: (r) => (
      <>
        <Money value={r.refundAmount} className="font-semibold" />
        <div className="text-xs text-foreground-mid">{r.method === "cash" ? "Tiền mặt" : "Chuyển khoản"}</div>
      </>
    ),
  },
  {
    id: "note",
    label: "Ghi chú",
    className: "w-40 pl-5",
    cell: (r) => (
      <>
        <div className="line-clamp-2 text-foreground-mid">{r.note}</div>
        <Source r={r} open={open} />
      </>
    ),
  },
];

export function PosReturnList() {
  return (
    <DocScreen
      title="Trả hàng"
      topic={POS_KEYS.returns}
      what="danh sách trả hàng"
      empty={{
        title: "Không có phiếu trả nào",
        text: "Phiếu trả lập từ chi tiết hóa đơn: bấm Tìm hóa đơn, mở hóa đơn khách mang tới rồi bấm Tạo phiếu trả hàng.",
      }}
      fetch={(query) => unwrap(listPosReturns({ query }))}
      actions={
        <>
          <LockedItems items={["Thêm mới", "Thao tác"]} />
          <Button size="lg" className="h-10" asChild>
            <Link to={FIND_PATH}>
              <Search /> Tìm hóa đơn
            </Link>
          </Button>
        </>
      }
    >
      {(rows, today, open) => (
        <DocTable
          rows={rows}
          cols={cols(today, open)}
          width="min-w-290"
          linesOf={(r) => r.lines}
          onOpen={(r) => {
            open(r.saleId);
          }}
          card={(r) => (
            <DocCard
              head={
                <span>
                  <span className="font-semibold tabular-nums">{r.code}</span>
                  <span className="text-xs text-foreground-mid"> · {listTime(r.createdAt, today)}</span>
                </span>
              }
              buyer={<Buyer name={r.customerName} phone={r.customerPhone} />}
              lines={r.lines}
              goods={(l) => (
                <>
                  <Goods l={l} />
                  <div className="shrink-0 text-right">
                    <Money value={l.refund} />
                    <div className="text-xs text-foreground-mid tabular-nums">× {formatCount(l.qty)}</div>
                  </div>
                </>
              )}
              foot={
                <>
                  <Source r={r} open={open} />
                  <Money value={r.refundAmount} className="font-semibold" />
                </>
              }
            />
          )}
        />
      )}
    </DocScreen>
  );
}
