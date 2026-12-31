// Danh sách hóa đơn bán lẻ (docs/plan/kenh-ban.md, việc A3): cột và bộ lọc như Nhanh, mỗi sản phẩm một dòng; bấm một dòng
// mở chi tiết tại chỗ. Sửa, xóa hóa đơn, xuất dữ liệu, tab Xác nhận thanh toán: khóa.
import type { ReactNode } from "react";
import { Link } from "react-router";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { listPosSales, type PosBill, type PosBillLine } from "../../api";
import { unwrap } from "../../app/errors";
import { CodeLink, LockedMenu, LockedTabs, Money, formatCount, formatMoney, listTime } from "../../shared/khung";
import {
  Buyer,
  DocCard,
  DocTable,
  Goods,
  NEW_BILL_PATH,
  POS_KEYS,
  ReturnBadge,
  payLines,
  priceCols,
  type DocCol,
  type DocQuery,
} from "./billParts";
import { DocScreen } from "./DocScreen";

const TAB = "flex-none px-3 after:bg-primary data-active:text-primary-strong";

/** Một trang hóa đơn bán lẻ, mới nhất trước. */
export const fetchBills = (query: DocQuery) => unwrap(listPosSales({ query }));

const RIGHT = "text-right";
type Col = DocCol<PosBill, PosBillLine>;
const creator = (today: number): Col => ({
  id: "creator",
  label: "Người tạo",
  className: "w-28",
  cell: (b) => (
    <>
      <div className="truncate">{b.createdByName}</div>
      <div className="text-xs text-foreground-mid tabular-nums">{listTime(b.createdAt, today)}</div>
    </>
  ),
});
const code = (open: (id: string) => void): Col => ({
  id: "code",
  label: "ID",
  className: "w-36",
  cell: (b) => (
    <div className="flex flex-col items-start gap-1">
      <CodeLink
        code={b.code}
        onOpen={() => {
          open(b.id);
        }}
      />
      <ReturnBadge bill={b} />
    </div>
  ),
});
const BUYER: Col = {
  id: "buyer",
  label: "Khách hàng",
  className: "w-36",
  cell: (b) => <Buyer name={b.customerName} phone={b.customerPhone} />,
};
const GOODS: Col = { id: "goods", label: "Sản phẩm", className: "w-48", line: (l) => <Goods l={l} /> };
const TOTAL: Col = {
  id: "total",
  label: "Tổng tiền",
  className: `w-36 ${RIGHT}`,
  cell: (b) => (
    <>
      <Money value={b.grandTotal} className="font-semibold" />
      {b.orderDiscount > 0 && (
        <div className="text-xs text-foreground-mid tabular-nums">Giảm hóa đơn {formatMoney(b.orderDiscount)}</div>
      )}
      {b.couponDiscount > 0 && (
        <div className="text-xs text-foreground-mid tabular-nums">
          Coupon {b.couponCode ?? ""} <span className="whitespace-nowrap">{formatMoney(b.couponDiscount)}</span>
        </div>
      )}
    </>
  ),
};
const NOTE: Col = {
  id: "note",
  label: "Ghi chú",
  className: "pl-5",
  cell: (b) => <div className="line-clamp-3 text-foreground-mid">{b.note}</div>,
};

/** Cột của danh sách Bán lẻ, đúng thứ tự của Nhanh. */
const listCols = (today: number, open: (id: string) => void): Col[] => [
  creator(today),
  code(open),
  BUYER,
  GOODS,
  ...priceCols<PosBill, PosBillLine>(),
  TOTAL,
  {
    id: "pay",
    label: "Thanh toán",
    className: "w-36 pl-5 max-xl:hidden",
    cell: (b) => payLines(b).map((t) => <div key={t}>{t}</div>),
  },
  NOTE,
];

/** Cột của màn Tìm hóa đơn, đúng thứ tự của Nhanh: ID, Người tạo, Khách hàng, Sản phẩm, Tổng tiền, Ghi chú. */
export const findCols = (today: number, open: (id: string) => void): Col[] => [
  code(open),
  creator(today),
  BUYER,
  GOODS,
  TOTAL,
  NOTE,
];

/** Bảng hóa đơn (máy tính) hoặc thẻ (điện thoại), dùng cho Bán lẻ và Tìm hóa đơn. */
export function BillRows({
  rows,
  cols,
  width,
  today,
  onOpen,
}: {
  rows: readonly PosBill[];
  cols: readonly Col[];
  width: string;
  today: number;
  onOpen: (id: string) => void;
}) {
  return (
    <DocTable
      rows={rows}
      cols={cols}
      width={width}
      linesOf={(b) => b.lines}
      onOpen={(b) => {
        onOpen(b.id);
      }}
      card={(b) => (
        <DocCard
          head={
            <>
              <span>
                <CodeLink
                  code={b.code}
                  onOpen={() => {
                    onOpen(b.id);
                  }}
                />
                <span className="text-xs text-foreground-mid"> · {listTime(b.createdAt, today)}</span>
              </span>
              <ReturnBadge bill={b} />
            </>
          }
          buyer={<Buyer name={b.customerName} phone={b.customerPhone} />}
          lines={b.lines}
          goods={(l) => (
            <>
              <Goods l={l} />
              <div className="shrink-0 text-right">
                <Money value={l.unitPrice} />
                <div className="text-xs text-foreground-mid tabular-nums">× {formatCount(l.qty)}</div>
              </div>
            </>
          )}
          foot={
            <>
              <span className="text-xs text-foreground-mid">{payLines(b).join(" · ")}</span>
              <Money value={b.grandTotal} className="font-semibold" />
            </>
          }
        />
      )}
    />
  );
}

const NewBill = ({ children }: { children: ReactNode }) => (
  <Button size="lg" className="h-10" asChild>
    <Link to={NEW_BILL_PATH}>{children}</Link>
  </Button>
);

export function BillList() {
  return (
    <DocScreen
      title="Bán lẻ"
      topic={POS_KEYS.sales}
      what="danh sách hóa đơn"
      empty={{
        title: "Không có hóa đơn nào",
        text: "Thử chọn khoảng thời gian dài hơn, hoặc bấm Thêm mới để lập hóa đơn.",
      }}
      fetch={fetchBills}
      actions={
        <>
          <LockedMenu
            label="Thao tác"
            size="lg"
            triggerClassName="h-10"
            items={["Sửa hóa đơn", "Xóa hóa đơn", "Xuất dữ liệu"]}
          />
          <NewBill>
            <Plus /> Thêm mới
          </NewBill>
        </>
      }
      tabs={
        <Tabs value="all">
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList variant="line" aria-label="Loại hóa đơn" className="h-11 min-w-max justify-start px-2">
              <TabsTrigger value="all" className={TAB}>
                Tất cả
              </TabsTrigger>
              <LockedTabs items={["Xác nhận thanh toán"]} className={TAB} />
            </TabsList>
          </div>
        </Tabs>
      }
    >
      {(rows, today, open) => (
        <BillRows rows={rows} cols={listCols(today, open)} width="min-w-300" today={today} onOpen={open} />
      )}
    </DocScreen>
  );
}
