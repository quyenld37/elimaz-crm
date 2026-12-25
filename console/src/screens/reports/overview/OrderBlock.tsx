// Khối Đơn hàng (plan việc 3): đơn giao hàng tạo trong kỳ, đếm theo nhóm trạng thái. Bấm số mở danh sách đơn đúng bộ lọc
// đó. Kỳ nằm trên địa chỉ (?dh=…); "N ngày" là hôm nay cộng N ngày trước.
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { Lock } from "lucide-react";
import type { OrderStatusGroup } from "../../../api";
import { queryKey } from "../../../app/queryClient";
import { Skeleton } from "@/components/ui/skeleton";
import { ErrorBlock, Section, formatCount } from "../../../shared/khung";
import { periodText } from "../format";
import { presetPeriod, sincePeriod, vnToday, type Period } from "../period";
import { BlockSelect, useBlockParam } from "./BlockSelect";
import { loadStatusGroups } from "./overviewApi";

type Range = "today" | "yesterday" | "2" | "3" | "5" | "7";

const RANGES: readonly (readonly [Range, string])[] = [
  ["today", "Hôm nay"],
  ["yesterday", "Hôm qua"],
  ["2", "2 ngày"],
  ["3", "3 ngày"],
  ["5", "5 ngày"],
  ["7", "7 ngày"],
];
const DAYS = { "2": 2, "3": 3, "5": 5, "7": 7 } as const;

const GROUPS: readonly (readonly [OrderStatusGroup, string])[] = [
  ["new", "Đơn mới / Chờ xử lý"],
  ["packing", "Đang đóng gói"],
  ["shipping", "Đang chuyển"],
  ["cancelled_returned", "Đơn hoàn hủy"],
];

const periodOf = (r: Range, today: string): Period =>
  r === "today" || r === "yesterday" ? presetPeriod(r, today) : sincePeriod(DAYS[r], today);

const CELL = "flex items-center justify-between gap-3 px-4 py-3 sm:flex-col-reverse sm:items-start sm:justify-end";

export function OrderBlock() {
  const [range, setRange] = useBlockParam("dh", RANGES, "2");
  const { from, to } = periodOf(range, vnToday(new Date()));
  const data = useQuery({
    queryKey: queryKey("order.changed", "counts", "overview", { from, to }),
    queryFn: () => loadStatusGroups({ from, to }),
  });
  const link = (statusGroup: OrderStatusGroup) =>
    `/don?${new URLSearchParams({ statusGroup, createdFrom: from, createdTo: to, orderType: "ship" }).toString()}`;
  return (
    <Section title="Đơn hàng" className="px-0 py-0">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
        <BlockSelect label="Kỳ của khối Đơn hàng" value={range} options={RANGES} onChange={setRange} />
        <span className="text-xs text-foreground-mid tabular-nums">{periodText(from, to)}</span>
      </div>
      {data.isError ? (
        <ErrorBlock error={data.error} what="số đơn" onRetry={() => void data.refetch()} />
      ) : (
        <ul className="grid divide-y sm:grid-cols-5 sm:divide-x sm:divide-y-0">
          {GROUPS.map(([group, text]) => (
            <li key={group} className={CELL}>
              <span className="text-small text-foreground-mid">{text}</span>
              {data.isPending ? (
                <Skeleton className="h-9 w-14" />
              ) : (
                <Link
                  to={link(group)}
                  aria-label={`${text}: ${formatCount(data.data[group])} đơn`}
                  className="text-big font-bold tracking-tight text-primary-strong tabular-nums hover:underline"
                >
                  {formatCount(data.data[group])}
                </Link>
              )}
            </li>
          ))}
          <li className={CELL}>
            <span className="text-small text-muted-foreground">Trả hàng hoàn tiền</span>
            <span className="flex h-9 items-center">
              <Lock aria-label="Đang khóa" className="size-5 text-muted-foreground" />
            </span>
          </li>
        </ul>
      )}
      <p className="border-t px-4 py-3 text-xs text-muted-foreground">
        Đơn giao hàng tạo trong kỳ, xếp theo trạng thái hiện tại. Bấm số để xem đơn.
      </p>
    </Section>
  );
}
