// Bảng các ca đã kết, dùng cho Lịch sử kết ca và Báo cáo kết ca (docs/plan/kenh-ban.md, việc A6). Cột như Nhanh; Tiền
// trong ca, Tiền cuối ca, Chênh lệch ca tính bằng shiftMoney.ts từ các khoản máy chủ trả.
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useIsMobile } from "@/hooks/use-mobile";
import { cn } from "cn";
import { Money, SmallFact, formatDateTime } from "../../shared/khung";
import type { PosClosedShift } from "./pendingApi";
import { shiftCash, shiftVariance } from "./shiftMoney";

/** Chênh lệch: thiếu tiền thì đỏ, thừa có dấu cộng. */
export function Variance({ value, className }: { value: number; className?: string }) {
  return (
    <span className={cn("whitespace-nowrap tabular-nums", value < 0 && "text-st-red-fg", className)}>
      {value > 0 && "+"}
      <Money value={value} />
    </span>
  );
}

const moneyOf = (c: PosClosedShift) => {
  const cash = shiftCash({ openingCash: c.openingCash, ...c.totals });
  return { ...cash, variance: shiftVariance(c.countedCash, cash.expected) };
};

const COLS = [
  "Tiền đầu ca",
  "Tiền mặt",
  "Chi phí khác",
  "Trả hàng",
  "Tiền trong ca",
  "Tiền cuối ca",
  "Tiền bàn giao thực tế",
] as const;

/** Bảy số tiền của một ca theo đúng thứ tự cột. */
const amounts = (c: PosClosedShift, m: ReturnType<typeof moneyOf>) => [
  c.openingCash,
  c.totals.cashSales,
  c.totals.expenses,
  c.totals.cashRefunds,
  m.inShift,
  m.expected,
  c.countedCash,
];

const HEAD = "h-auto py-2 text-small leading-4 font-semibold whitespace-normal text-foreground-mid";

export function ShiftTable({ rows }: { rows: readonly PosClosedShift[] }) {
  const phone = useIsMobile();
  if (phone) {
    return (
      <ul className="divide-y divide-input">
        {rows.map((c) => {
          const m = moneyOf(c);
          return (
            <li key={c.id} className="flex flex-col gap-2.5 p-3">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-semibold tabular-nums">Kết {formatDateTime(c.closedAt)}</span>
                <span className="truncate text-xs text-foreground-mid">{c.cashierName}</span>
              </div>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
                {amounts(c, m).map((v, i) => (
                  <SmallFact key={COLS[i]} label={COLS[i] ?? ""}>
                    <Money value={v} />
                  </SmallFact>
                ))}
                <SmallFact label="Chênh lệch ca">
                  <Variance value={m.variance} className="font-semibold" />
                </SmallFact>
              </dl>
              {c.note !== "" && <p className="text-xs text-foreground-mid">Ghi chú: {c.note}</p>}
            </li>
          );
        })}
      </ul>
    );
  }
  return (
    <Table className="min-w-260">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="bg-inherit hover:bg-inherit">
          <TableHead className={cn(HEAD, "pl-4")}>Thời gian</TableHead>
          {COLS.map((t) => (
            <TableHead key={t} className={cn(HEAD, "text-right")}>
              {t}
            </TableHead>
          ))}
          <TableHead className={cn(HEAD, "text-right")}>Chênh lệch ca</TableHead>
          <TableHead className={cn(HEAD, "pr-4 pl-5")}>Thu ngân</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((c) => {
          const m = moneyOf(c);
          return (
            <TableRow key={c.id} className="border-input bg-card hover:bg-muted">
              <TableCell className="py-2.5 pl-4 tabular-nums">
                <div>Kết {formatDateTime(c.closedAt)}</div>
                <div className="text-xs text-foreground-mid">Mở {formatDateTime(c.openedAt)}</div>
              </TableCell>
              {amounts(c, m).map((v, i) => (
                <TableCell key={COLS[i]} className={cn("text-right", i === 6 && "font-semibold")}>
                  <Money value={v} />
                </TableCell>
              ))}
              <TableCell className="text-right font-semibold">
                <Variance value={m.variance} />
              </TableCell>
              <TableCell className="max-w-48 pr-4 pl-5 whitespace-normal">
                <div className="truncate">{c.cashierName}</div>
                {c.note !== "" && <div className="line-clamp-2 text-xs text-foreground-mid">{c.note}</div>}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
