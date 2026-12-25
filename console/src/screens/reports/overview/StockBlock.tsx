// Tồn kho (plan việc 3): ba số. Ô giá vốn chỉ hiện với người có quyền xem giá nhập.
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { PackageOpen } from "lucide-react";
import type { InventoryStockTotals } from "../../../api";
import { queryKey } from "../../../app/queryClient";
import { EmptyBlock, ErrorBlock, LoadingLines, Money, Section, formatCount } from "../../../shared/khung";
import { costState } from "./overviewRules";
import { loadStockTotals } from "./overviewApi";

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex-auto bg-card px-4 py-3">
      <dt className="text-small text-foreground-mid">{label}</dt>
      <dd className="text-big font-bold tracking-tight whitespace-nowrap tabular-nums">{children}</dd>
    </div>
  );
}

function Totals({ totals, canCost }: { totals: InventoryStockTotals; canCost: boolean }) {
  const cost = costState(totals);
  return (
    // Kẻ ngăn là nền lộ qua khe 1px: số quá dài thì ô xuống dòng mà kẻ vẫn đúng.
    <dl className="flex flex-col gap-px bg-border sm:flex-row sm:flex-wrap">
      <Stat label="Số lượng tồn">{formatCount(totals.quantity)}</Stat>
      {canCost && (
        <Stat label="Giá trị tồn theo giá vốn">
          {cost.value === null ? (
            <span className="text-base font-semibold text-muted-foreground">Chưa có giá vốn</span>
          ) : (
            <>
              <Money value={cost.value} />
              {cost.missing > 0 && (
                <span className="block text-xs font-normal tracking-normal text-foreground-mid">
                  {formatCount(cost.missing)} mã chưa có giá vốn
                </span>
              )}
            </>
          )}
        </Stat>
      )}
      <Stat label="Giá trị tồn theo giá bán">
        <Money value={totals.saleValue} />
      </Stat>
    </dl>
  );
}

export function StockBlock({ canCost }: { canCost: boolean }) {
  const data = useQuery({ queryKey: queryKey("reports.overview.stock"), queryFn: loadStockTotals });
  return (
    <Section title="Tồn kho" className="px-0 py-0">
      {data.isPending ? (
        <div className="p-4">
          <LoadingLines n={3} />
        </div>
      ) : data.isError ? (
        <ErrorBlock error={data.error} what="tồn kho" onRetry={() => void data.refetch()} />
      ) : data.data.quantity === 0 ? (
        <EmptyBlock icon={PackageOpen} title="Kho đang trống" />
      ) : (
        <Totals totals={data.data} canCost={canCost} />
      )}
    </Section>
  );
}
