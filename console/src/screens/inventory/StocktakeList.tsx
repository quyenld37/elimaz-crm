// Kiểm kho /kho/kiem-kho (plan docs/plan/kho-hang.md việc 8): danh sách phiếu, lập phiếu; /kho/kiem-kho/:id mở màn đếm
// đè lên danh sách. Bộ lọc kho nằm trong đường link.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClipboardList, Ellipsis, Eye, Lock, Plus } from "lucide-react";
import { useState } from "react";
import { useLocation, useNavigate, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { listStocktakes, listWarehouses, startStocktake, type StocktakeSummary } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  FilterSelect,
  LoadingLines,
  LockedItem,
  LockedMenu,
  PageHeader,
  Pager,
  PickField,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  SIZES,
  StatusBadge,
  TEXT_LATER,
  failToast,
  formatCount,
  formatDateTime,
  pageNav,
  usePerms,
} from "../../shared/khung";
import { StocktakeCount } from "./StocktakeCount";
import { STOCKTAKE_STATUS, signed } from "./stocktakeRules";

const BASE = "/kho/kiem-kho";
const LATER = [
  "Loại theo danh mục",
  "Lọc Phiếu bù trừ",
  "Lọc Ngày bù trừ",
  "Tìm sản phẩm thiếu",
  "Giá trị lệch",
  "Gộp phiếu",
  "In phiếu",
  "Xuất Excel",
  "Báo cáo",
  "Xóa",
];

export function StocktakeList() {
  const { id } = useParams();
  const [sp, setSp] = useSearchParams();
  const { search } = useLocation();
  const navigate = useNavigate();
  const { can, userId } = usePerms();
  const phone = useIsMobile();
  const [adding, setAdding] = useState(false);
  const warehouse = sp.get("kho") ?? "";
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const set = (k: string, v: string) => {
    setSp(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (v === "") next.delete(k);
        else next.set(k, v);
        return next;
      },
      { replace: true },
    );
  };
  const open = (to: string) => {
    void navigate(`${BASE}/${encodeURIComponent(to)}${search}`);
  };
  const close = () => {
    const next = new URLSearchParams(search);
    next.delete("loc");
    void navigate({ pathname: BASE, search: next.toString() });
  };

  const warehouses = useQuery({
    queryKey: queryKey(TOPICS.balance, "warehouses"),
    queryFn: () => unwrap(listWarehouses()),
  });
  const stores = warehouses.data ?? [];
  const storeName = (wid: string) => stores.find((w) => w.id === wid)?.name ?? "—";

  const filterKey = JSON.stringify([warehouse, size]);
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const cursors = at.key === filterKey ? at.cursors : [];
  const cursor = cursors.at(-1);
  const query = {
    limit: Number(size),
    ...(warehouse === "" ? {} : { warehouseId: warehouse }),
    ...(cursor === undefined ? {} : { cursor }),
  };
  const list = useQuery({
    queryKey: queryKey(TOPICS.balance, "stocktakes", query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listStocktakes({ query })),
  });
  const rows = list.data?.items ?? [];
  const add = can("inventory.stocktake") && (
    <Button
      size="lg"
      className="h-10 max-md:h-11"
      onClick={() => {
        setAdding(true);
      }}
    >
      <Plus /> Thêm mới
    </Button>
  );

  return (
    <div className="flex flex-col gap-3 p-4 md:h-svh md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader title="Kiểm kho" actions={add} />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <Tabs value="counts">
          <div className="no-scrollbar shrink-0 overflow-x-auto border-b">
            <TabsList
              variant="line"
              aria-label="Phần của màn Kiểm kho"
              className="h-11 min-w-max justify-start px-2 group-data-horizontal/tabs:h-11"
            >
              <TabsTrigger
                value="counts"
                className="flex-none px-3 after:bg-primary group-data-horizontal/tabs:after:bottom-[-2px] data-active:text-primary-strong"
              >
                Kiểm kho
              </TabsTrigger>
              <TabsTrigger value="products" disabled className="flex-none px-3">
                Sản phẩm kiểm kho <Lock aria-label="Đang khóa" className="size-3.5" />
              </TabsTrigger>
            </TabsList>
          </div>
        </Tabs>
        <div className="flex shrink-0 flex-wrap items-center gap-2 p-3">
          <div className="max-md:flex-1">
            <FilterSelect
              label="Kho hàng"
              value={warehouse}
              options={stores.map((w) => ({ id: w.id, label: w.name }))}
              onChange={(v) => {
                set("kho", v);
              }}
            />
          </div>
          <div className="ml-auto">
            <LockedMenu items={LATER} />
          </div>
        </div>
        <div className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
          {list.data === undefined && list.isError ? (
            <ErrorBlock error={list.error} what="danh sách phiếu kiểm" onRetry={() => void list.refetch()} />
          ) : list.data === undefined ? (
            <div className="p-4">
              <LoadingLines n={9} />
            </div>
          ) : rows.length === 0 ? (
            <EmptyBlock
              icon={ClipboardList}
              title="Chưa có phiếu kiểm kho"
              text={warehouse === "" ? "Thêm mới để bắt đầu đếm hàng." : "Kho này chưa có phiếu kiểm nào."}
              action={add === false ? undefined : add}
            />
          ) : (
            <div className={cn(list.isPlaceholderData && "pointer-events-none opacity-50")}>
              {phone ? (
                <ul className="divide-y divide-input">
                  {rows.map((r) => (
                    <PhoneCard key={r.id} row={r} store={storeName(r.warehouseId)} onOpen={open} />
                  ))}
                </ul>
              ) : (
                <DesktopTable rows={rows} storeName={storeName} onOpen={open} />
              )}
            </div>
          )}
        </div>
        {rows.length > 0 && (
          <Pager
            from={cursors.length * Number(size) + 1}
            to={cursors.length * Number(size) + rows.length}
            total={undefined}
            size={size}
            onSize={(v) => {
              set("dong", v === "50" ? "" : v);
            }}
            {...pageNav(cursors, list.isPlaceholderData ? undefined : list.data?.nextCursor, (next) => {
              setAt({ key: filterKey, cursors: next });
            })}
          />
        )}
      </Card>
      {id !== undefined && <StocktakeCount key={`${userId}.${id}`} id={id} onClose={close} />}
      {adding && (
        <NewStocktake
          warehouses={stores.filter((w) => w.status === "active")}
          initial={warehouse}
          onClose={() => {
            setAdding(false);
          }}
          onDone={(to) => {
            setAdding(false);
            open(to);
          }}
        />
      )}
    </div>
  );
}

function NewStocktake({
  warehouses,
  initial,
  onClose,
  onDone,
}: {
  warehouses: readonly { id: string; name: string }[];
  initial: string;
  onClose: () => void;
  onDone: (id: string) => void;
}) {
  const qc = useQueryClient();
  const [chosen, setChosen] = useState(initial);
  const only = warehouses.length === 1 ? warehouses[0]?.id : undefined;
  const warehouseId = chosen === "" ? (only ?? "") : chosen;
  const start = useWriteAction((key, body: { warehouseId: string }) =>
    unwrap(startStocktake({ body, headers: { "Idempotency-Key": key } })),
  );
  const submit = async () => {
    const r = await start.run({ warehouseId });
    if (!r.ok) {
      failToast("Chưa lập được phiếu kiểm", r.error);
      return;
    }
    toast.success(`Đã lập phiếu kiểm ${r.data.code}`);
    void qc.invalidateQueries({ queryKey: queryKey(TOPICS.balance, "stocktakes") });
    onDone(r.data.id);
  };
  return (
    <Popup
      icon={ClipboardList}
      title="Lập phiếu kiểm kho"
      text="Kiểm theo sản phẩm: chỉ bù trừ các sản phẩm được thêm vào phiếu"
      busy={start.pending}
      onClose={onClose}
    >
      <PopupBody>
        <PickField
          label="Kho"
          empty="Chọn kho"
          value={warehouseId}
          options={warehouses}
          disabled={start.pending}
          onChange={setChosen}
        />
        {start.message !== null && <PopupError>{start.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Lập phiếu"
        icon={Plus}
        busy={start.pending}
        disabled={warehouseId === ""}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}

const Status = ({ row }: { row: StocktakeSummary }) => (
  <StatusBadge hue={STOCKTAKE_STATUS[row.status].hue}>{STOCKTAKE_STATUS[row.status].text}</StatusBadge>
);

function Diff({ row }: { row: StocktakeSummary }) {
  return (
    <>
      <span
        className={cn(
          "font-semibold tabular-nums",
          row.unitsDelta > 0 && "text-st-green-fg",
          row.unitsDelta < 0 && "text-destructive",
        )}
      >
        {signed(row.unitsDelta)}
      </span>
      {row.linesDiff > 0 && (
        <div className="text-xs text-foreground-mid tabular-nums">{formatCount(row.linesDiff)} mã lệch</div>
      )}
    </>
  );
}

function CodeButton({ row, onOpen }: { row: StocktakeSummary; onOpen: (id: string) => void }) {
  return (
    <Button
      variant="link"
      className="h-auto max-w-full shrink justify-start p-0 text-left font-semibold break-all whitespace-normal text-primary-strong tabular-nums"
      onClick={(e) => {
        e.stopPropagation();
        onOpen(row.id);
      }}
    >
      {row.code}
    </Button>
  );
}

function RowMenu({ row, onOpen }: { row: StocktakeSummary; onOpen: (id: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="max-md:size-9" aria-label={`Thao tác với ${row.code}`}>
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuItem
          onSelect={() => {
            onOpen(row.id);
          }}
        >
          <Eye /> Xem phiếu
        </DropdownMenuItem>
        {["In phiếu", "Báo cáo", "Xuất Excel sản phẩm", "Xóa"].map((t) => (
          <LockedItem key={t} text={t} />
        ))}
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DesktopTable({
  rows,
  storeName,
  onOpen,
}: {
  rows: readonly StocktakeSummary[];
  storeName: (id: string) => string;
  onOpen: (id: string) => void;
}) {
  return (
    <Table className="table-fixed border-separate border-spacing-0">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="bg-inherit hover:bg-inherit [&>th]:border-b [&>th]:text-small [&>th]:font-semibold [&>th]:text-foreground-mid">
          <TableHead className="pl-4">ID</TableHead>
          <TableHead>Kho</TableHead>
          <TableHead>Người tạo</TableHead>
          <TableHead className="w-28 text-right">SP đã đếm</TableHead>
          <TableHead className="w-24 text-right">Lệch</TableHead>
          <TableHead className="w-32 pl-4">Trạng thái</TableHead>
          <TableHead className="w-14">
            <span className="sr-only">Thao tác</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((r) => (
          <TableRow
            key={r.id}
            className="cursor-pointer hover:bg-muted [&>td]:border-b [&>td]:py-2.5 [&>td]:whitespace-normal"
            onClick={() => {
              onOpen(r.id);
            }}
          >
            <TableCell className="pl-4">
              <CodeButton row={r} onOpen={onOpen} />
              <div className="text-xs text-foreground-mid tabular-nums">{formatDateTime(r.createdAt)}</div>
            </TableCell>
            <TableCell>{storeName(r.warehouseId)}</TableCell>
            <TableCell>
              <div className="line-clamp-2 [overflow-wrap:anywhere]">{r.startedBy?.name ?? "—"}</div>
            </TableCell>
            <TableCell className="text-right tabular-nums">{formatCount(r.linesCounted)}</TableCell>
            <TableCell className="text-right">
              <Diff row={r} />
            </TableCell>
            <TableCell className="pl-4">
              <Status row={r} />
            </TableCell>
            <TableCell
              onClick={(e) => {
                e.stopPropagation();
              }}
            >
              <RowMenu row={r} onOpen={onOpen} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function PhoneCard({ row, store, onOpen }: { row: StocktakeSummary; store: string; onOpen: (id: string) => void }) {
  return (
    <li
      className="cursor-pointer p-3"
      onClick={() => {
        onOpen(row.id);
      }}
    >
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <CodeButton row={row} onOpen={onOpen} />
          <div className="text-xs text-foreground-mid tabular-nums">
            {formatDateTime(row.createdAt)} · {store}
          </div>
        </div>
        <Status row={row} />
        <div
          onClick={(e) => {
            e.stopPropagation();
          }}
        >
          <RowMenu row={row} onOpen={onOpen} />
        </div>
      </div>
      <div className="mt-1 flex items-start justify-between gap-3">
        <div className="min-w-0 text-xs text-foreground-mid">
          <div className="truncate">{row.startedBy?.name ?? "—"}</div>
          <div className="tabular-nums">Đã đếm {formatCount(row.linesCounted)} SP</div>
        </div>
        <div className="shrink-0 text-right">
          <span className="text-xs text-foreground-mid">Lệch </span>
          <Diff row={row} />
        </div>
      </div>
    </li>
  );
}
