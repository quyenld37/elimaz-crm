// Tab Lịch sử số dư (plan docs/plan/ctv.md việc 2): mỗi lần cộng trừ một dòng, mới nhất trước. Số tiền lấy nguyên từ
// sổ của máy chủ.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { History } from "lucide-react";
import { getAffiliateLedger, type LedgerEntry } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Card } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  Money,
  Pager,
  SIZES,
  formatDateTime,
  formatMoney,
  pageNav,
  useCursors,
} from "../../shared/khung";
import { LEDGER_TEXT, ledgerAmount } from "./ctvRules";

export function BalanceTab({ id }: { id: string }) {
  const phone = useIsMobile();
  const [size, setSize] = useState<string>("20");
  const filter = { limit: Number(size) };
  const pages = useCursors({ id, ...filter });
  const query = { ...filter, ...pages.page };
  const ledger = useQuery({
    queryKey: queryKey("affiliate", "ledger", id, query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(getAffiliateLedger({ path: { id }, query })),
  });
  const rows = ledger.data?.items ?? [];
  const from = pages.cursors.length * Number(size);

  return (
    <Card className="gap-0 py-0">
      {ledger.data === undefined && ledger.isError ? (
        <ErrorBlock error={ledger.error} what="lịch sử số dư" onRetry={() => void ledger.refetch()} />
      ) : ledger.data === undefined ? (
        <div className="p-4">
          <LoadingLines n={6} />
        </div>
      ) : rows.length === 0 ? (
        <EmptyBlock icon={History} title="Chưa có lần cộng trừ nào" />
      ) : (
        <div className={cn("transition-opacity", ledger.isPlaceholderData && "pointer-events-none opacity-50")}>
          {phone ? (
            <ul className="divide-y">
              {rows.map((e) => (
                <li key={e.id} className="flex items-start justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <div className="font-semibold">{LEDGER_TEXT[e.kind]}</div>
                    <div className="text-xs text-foreground-mid tabular-nums">
                      {formatDateTime(e.createdAt)} · {who(e)}
                      {e.orderCode !== "" && ` · ${e.orderCode}`}
                    </div>
                    {e.reason !== "" && <div className="text-xs break-words text-foreground-mid">{e.reason}</div>}
                  </div>
                  <Amount e={e} />
                </li>
              ))}
            </ul>
          ) : (
            <Table>
              <TableHeader>
                <TableRow className="bg-muted hover:bg-muted">
                  <TableHead className="w-36 pl-4">Ngày</TableHead>
                  <TableHead className="min-w-32">Loại</TableHead>
                  <TableHead className="w-36">Mã đơn</TableHead>
                  <TableHead className="w-48 text-right">Số tiền</TableHead>
                  <TableHead className="w-40 pr-4">Người làm</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="pl-4 tabular-nums">{formatDateTime(e.createdAt)}</TableCell>
                    <TableCell className="whitespace-normal">
                      <div className="font-semibold">{LEDGER_TEXT[e.kind]}</div>
                      {e.reason !== "" && <div className="text-xs break-words text-foreground-mid">{e.reason}</div>}
                    </TableCell>
                    <TableCell className="tabular-nums">{e.orderCode === "" ? "—" : e.orderCode}</TableCell>
                    <TableCell className="text-right">
                      <Amount e={e} />
                    </TableCell>
                    <TableCell className="pr-4">{who(e)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      )}
      {rows.length > 0 && (
        <Pager
          from={from + 1}
          to={from + rows.length}
          total={undefined}
          size={size}
          onSize={(v) => {
            setSize(SIZES.find((s) => s === v) ?? "20");
          }}
          {...pageNav(pages.cursors, ledger.isPlaceholderData ? undefined : ledger.data?.nextCursor, pages.goTo)}
        />
      )}
    </Card>
  );
}

const who = (e: LedgerEntry) => e.actorName ?? (e.actorType === "system" ? "Hệ thống" : "Nhân viên");

function Amount({ e }: { e: LedgerEntry }) {
  const { value, bucket } = ledgerAmount(e);
  return (
    <div className="shrink-0 text-right">
      <div className={cn("font-semibold whitespace-nowrap tabular-nums", value < 0 && "text-st-red-fg")}>
        {value > 0 && "+"}
        <Money value={value} className={cn(value < 0 && "[&>span]:text-st-red-fg")} />
      </div>
      <div className="text-xs text-foreground-mid">{bucket}</div>
      {e.kind === "payout" && (e.paid !== 0 || e.taxWithheld !== 0) && (
        <div className="text-xs text-foreground-mid tabular-nums">
          Thực nhận {formatMoney(e.paid)}
          {e.taxWithheld !== 0 && ` · thuế ${formatMoney(e.taxWithheld)}`}
        </div>
      )}
    </div>
  );
}
