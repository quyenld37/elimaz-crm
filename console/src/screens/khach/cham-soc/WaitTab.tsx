// Chờ hàng (việc 8): khách nào đang chờ món nào. Hàng về thì máy thêm việc báo khách, đủ số hàng về, ai hỏi trước báo trước.
import { useState } from "react";
import { BellRing, X } from "lucide-react";
import { toast } from "sonner";
import { useWriteAction } from "../../../app/idempotency";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import {
  ColumnMenu,
  EmptyBlock,
  ErrorBlock,
  FilterSelect,
  ListPager,
  LockedMenu,
  OpenItem,
  OpenTable,
  SearchBox,
  StatusBadge,
  TableLoading,
  failToast,
  formatCount,
  formatDate,
  useColumns,
  useDebounced,
  usePerms,
  type ColumnSpec,
  type Hue,
  keptState,
  useKeptScroll,
} from "../../../shared/khung";
import { CustomerCell } from "./careParts";
import type { CareWait, CareWaitStatus } from "../../../api";
import { cancelCareWait, listCareWaits } from "./careApi";
import { WAITS, WAIT_TEXT, soldOutAgain } from "./groupRules";
import { useCareList, useCareReload } from "./useCare";
import { WaitForm } from "./WaitForm";

const HUE: Readonly<Record<CareWaitStatus, Hue>> = {
  waiting: "amber",
  arrived: "sky",
  told: "violet",
  bought: "green",
};

type ColumnId = "customer" | "item" | "asked" | "stock" | "status" | "action";
const COLUMNS: readonly ColumnSpec<ColumnId>[] = [
  { id: "customer", label: "Khách hàng", width: 220, locked: true, pin: "start" },
  { id: "item", label: "Món, màu, size", width: 320, flex: true, locked: true },
  { id: "asked", label: "Hỏi ngày", width: 120 },
  { id: "stock", label: "Tồn", width: 80 },
  { id: "status", label: "Trạng thái", width: 200 },
  { id: "action", label: "Thao tác", width: 108, locked: true },
];

const Status = ({ w }: { w: CareWait }) => (
  <span className="flex flex-wrap items-center gap-1.5">
    <StatusBadge hue={HUE[w.status]}>{WAIT_TEXT[w.status]}</StatusBadge>
    {soldOutAgain(w) && <StatusBadge hue="orange">Vừa hết hàng</StatusBadge>}
  </span>
);
function Item({ w }: { w: CareWait }) {
  return (
    <span className="flex min-w-0 flex-col">
      <span className="line-clamp-2">{w.item}</span>
      <span className="text-xs text-foreground-mid">{w.sku}</span>
    </span>
  );
}

const useKeptStatus = keptState("");
const useKeptText = keptState("");
const useKeptSize = keptState("50");

export function WaitTab() {
  const { can } = usePerms();
  const work = can("customer.care.work");
  const phone = useIsMobile();
  const reload = useCareReload();
  const [status, setStatus] = useKeptStatus();
  // Chữ tìm có thể là SĐT nên không nằm trên đường link.
  const [text, setText] = useKeptText();
  const [size, setSize] = useKeptSize();
  const [adding, setAdding] = useState(false);
  const q = useDebounced(text.trim());
  const picked = WAITS.find((s) => s === status);
  const filter = {
    ...(picked === undefined ? {} : { status: picked }),
    ...(q === "" ? {} : { q }),
    limit: Number(size),
  };
  const { pages, list } = useCareList("waits", filter, listCareWaits);
  const scroller = useKeptScroll(pages.key + (pages.cursor ?? ""), list.data !== undefined);
  const columns = useColumns("crm.cham-soc.cho-hang.cot", COLUMNS);
  const cancel = useWriteAction(cancelCareWait);
  const rows = list.data?.items ?? [];
  const stop = async (w: CareWait) => {
    const r = await cancel.run({ id: w.id });
    if (r.ok) toast.success(`${w.customer.name} không chờ món này nữa`);
    else failToast("Chưa bỏ chờ được", r.error);
    void reload();
  };
  const stopButton = (w: CareWait) =>
    work &&
    w.status !== "bought" && (
      <Button
        variant="ghost"
        size="sm"
        className="max-md:h-11"
        aria-label={`Bỏ chờ của ${w.customer.name}`}
        disabled={cancel.pending}
        onClick={() => void stop(w)}
      >
        <X /> Bỏ chờ
      </Button>
    );
  const cell = (id: ColumnId, w: CareWait) => {
    switch (id) {
      case "customer":
        return <CustomerCell c={w.customer} link={can("customer.detail")} />;
      case "item":
        return <Item w={w} />;
      case "asked":
        return <span className="tabular-nums">{formatDate(w.askedAt)}</span>;
      case "stock":
        return <span className="tabular-nums">{formatCount(w.available)}</span>;
      case "status":
        return <Status w={w} />;
      case "action":
        return stopButton(w);
    }
  };
  const add = work && can("customer.read") && (
    <Button
      variant="outline"
      className="h-9 max-md:h-11"
      onClick={() => {
        setAdding(true);
      }}
    >
      <BellRing /> Báo khi có hàng
    </Button>
  );
  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3 max-md:grid max-md:grid-cols-2">
        <SearchBox
          label="Khách hoặc món"
          placeholder="Tên, SĐT hoặc món"
          maxLength={60}
          className="max-md:col-span-2 md:w-64"
          value={text}
          onChange={setText}
        />
        <FilterSelect
          label="Trạng thái"
          value={status}
          options={WAITS.map((id) => ({ id, label: WAIT_TEXT[id] }))}
          onChange={setStatus}
        />
        <div className="contents md:ml-auto md:flex md:items-center md:gap-2">
          <LockedMenu
            label="Thao tác"
            size="lg"
            items={["Khách tự đăng ký trên website", "Giữ hàng cho khách"]}
            menuClassName="w-64"
          />
          {!phone && <ColumnMenu c={columns} />}
          <div className="max-md:col-span-2 max-md:[&>*]:w-full">{add}</div>
        </div>
      </div>
      <div
        ref={scroller}
        className={cn(
          "min-h-0 flex-1 transition-opacity md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible",
          list.isPlaceholderData && "pointer-events-none opacity-50",
        )}
      >
        {list.data === undefined && list.isError ? (
          <ErrorBlock error={list.error} what="khách chờ hàng" onRetry={() => void list.refetch()} />
        ) : list.data === undefined ? (
          <TableLoading />
        ) : rows.length === 0 ? (
          <EmptyBlock
            icon={BellRing}
            title={q !== "" || status !== "" ? "Không có khách nào khớp" : "Chưa có khách nào chờ hàng"}
            {...(q !== "" || status !== ""
              ? {
                  action: (
                    <Button
                      variant="outline"
                      onClick={() => {
                        setText("");
                        setStatus("");
                      }}
                    >
                      Xóa lọc
                    </Button>
                  ),
                }
              : { text: "Khách hỏi món đang hết thì bấm Báo khi có hàng." })}
          />
        ) : phone ? (
          <ul className="divide-y divide-input">
            {rows.map((w) => (
              <OpenItem key={w.id} id={w.id} onOpen={undefined}>
                <div className="flex items-start justify-between gap-3">
                  <CustomerCell c={w.customer} link={can("customer.detail")} />
                  <Status w={w} />
                </div>
                <Item w={w} />
                <div className="flex min-h-11 items-center justify-between gap-3">
                  <span className="text-xs text-foreground-mid tabular-nums">
                    Hỏi {formatDate(w.askedAt)} · Tồn {formatCount(w.available)}
                  </span>
                  {stopButton(w)}
                </div>
              </OpenItem>
            ))}
          </ul>
        ) : (
          <OpenTable
            rows={rows}
            columns={columns}
            measure={columns.measure}
            align={{ customer: "pl-4", stock: "text-right" }}
            cell={cell}
            onOpen={undefined}
          />
        )}
      </div>
      <ListPager list={list} pages={pages} size={size} onSize={setSize} />
      {adding && (
        <WaitForm
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
    </>
  );
}
