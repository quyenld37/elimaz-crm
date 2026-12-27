// Danh sách Trả hàng (plan 7d): cột và bộ lọc như Nhanh, mỗi sản phẩm một dòng. Tạo phiếu, nhận hàng, xóa mở trong hộp
// trên danh sách.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { ChevronDown, Plus, Search, Trash2, Undo2, X } from "lucide-react";
import { toast } from "sonner";
import { cancelReturn, listOrders, listReturns, type ReturnItem, type Return } from "../../api";
import { unwrap, ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  LockedItem,
  Money,
  PageHeader,
  Pager,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  RANGES,
  RANGE_TEXT,
  RETURN_HUE,
  pageRange,
  StatusBadge,
  Suggest,
  TEXT_LATER,
  Thumb,
  displayPhone,
  formatCount,
  isConflict,
  listTime,
  pageNav,
  rangeQuery,
  thumbSrc,
  useDebounced,
  PERM,
  usePerms,
  vnMidnight,
} from "../../shared/khung";
import { useIsMobile } from "@/hooks/use-mobile";
import { RETURN_STATUS_TEXT } from "./labels";
import { TEXT_CONFLICT, failToast } from "./orderActions";
import { ORDER_TOPIC } from "./orderData";
import { PrintReturn } from "./PrintDialog";
import { ReceiveReturn } from "./ReceiveReturn";
import { ReturnForm } from "./ReturnForm";
import { LoadOrder } from "./useOrderJobs";

type Job = { key: "print" | "receive" | "remove"; r: Return } | { key: "make"; orderId: string } | { key: "pick" };

export function ReturnList() {
  const [sp, setSp] = useSearchParams();
  const { can } = usePerms();
  const phone = useIsMobile();
  const today = vnMidnight(useNow(), 0);
  const range = RANGES.find((r) => r === sp.get("ky")) ?? "30d";
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const [size, setSize] = useState<string>("50");
  const [at, setAt] = useState<{ key: string; cursors: string[] }>({ key: "", cursors: [] });
  const [job, setJob] = useState<Job | null>(null);

  const filterKey = JSON.stringify([range, q, size]);
  const cursors = at.key === filterKey ? at.cursors : [];
  const goTo = (next: string[]) => {
    setAt({ key: filterKey, cursors: next });
  };
  const cursor = cursors.at(-1);
  const query = {
    kind: "customer_return" as const,
    ...rangeQuery(range, today),
    ...(q === "" ? {} : { q }),
    limit: Number(size),
    ...(cursor === undefined ? {} : { cursor }),
  };
  const list = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "returns", query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listReturns({ query })),
  });
  const rows: readonly Return[] = list.data?.items ?? [];
  const nextCursor = list.isPlaceholderData ? undefined : list.data?.nextCursor;
  const close = () => {
    setJob(null);
  };
  const menu = (r: Return) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="-ml-1 h-8 gap-1 px-1" aria-label={`Thao tác phiếu ${r.code}`}>
          <StatusBadge hue={RETURN_HUE[r.status]}>{RETURN_STATUS_TEXT[r.status]}</StatusBadge>
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuItem
          className="py-1.5"
          onSelect={() => {
            setJob({ key: "print", r });
          }}
        >
          In
        </DropdownMenuItem>
        {r.status === "requested" && can(PERM.returnReceive) && (
          <DropdownMenuItem
            className="py-1.5"
            onSelect={() => {
              setJob({ key: "receive", r });
            }}
          >
            Nhận hàng
          </DropdownMenuItem>
        )}
        <LockedItem text="Sửa" why="Xóa phiếu rồi tạo lại" />
        {r.status !== "requested" ? (
          <LockedItem text="Xóa" why="Hàng đã vào kho" />
        ) : (
          can(PERM.returnCreate) && (
            <DropdownMenuItem
              variant="destructive"
              className="py-1.5"
              onSelect={() => {
                setJob({ key: "remove", r });
              }}
            >
              Xóa
            </DropdownMenuItem>
          )
        )}
        <LockedItem text="Hóa đơn điện tử" />
        <DropdownMenuLabel className="font-normal">{TEXT_LATER}</DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Trả hàng"
        actions={
          can(PERM.returnCreate) && (
            <Button
              size="lg"
              className="h-10"
              onClick={() => {
                setJob({ key: "pick" });
              }}
            >
              <Plus /> Thêm mới
            </Button>
          )
        }
      />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b p-3">
          <Select
            value={range}
            onValueChange={(v) => {
              setSp(v === "30d" ? {} : { ky: v }, { replace: true });
            }}
          >
            <SelectTrigger aria-label="Ngày tạo" className="data-[size=default]:h-9 max-md:w-full md:w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {RANGES.map((r) => (
                <SelectItem key={r} value={r}>
                  {RANGE_TEXT[r]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <InputGroup className="h-9 min-w-48 flex-1">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput
              aria-label="Tìm phiếu trả"
              placeholder="ID phiếu, ID đơn, tên khách, SĐT"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
              }}
            />
            {text !== "" && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label="Xóa ô tìm"
                  onClick={() => {
                    setText("");
                  }}
                >
                  <X />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
        </div>
        <div className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
          {list.data === undefined && list.isError ? (
            <ErrorBlock error={list.error} what="danh sách trả hàng" onRetry={() => void list.refetch()} />
          ) : list.data === undefined ? (
            <div className="p-4">
              <LoadingLines />
            </div>
          ) : rows.length === 0 ? (
            <EmptyBlock
              title="Không có phiếu trả nào"
              text="Phiếu trả tạo từ menu trạng thái của đơn. Thử chọn khoảng ngày dài hơn."
            />
          ) : (
            <div className={cn("transition-opacity", list.isPlaceholderData && "pointer-events-none opacity-50")}>
              {phone ? (
                <ul className="divide-y">
                  {rows.map((r) => (
                    <PhoneRow key={r.id} r={r} today={today} menu={menu(r)} />
                  ))}
                </ul>
              ) : (
                <DesktopTable rows={rows} today={today} menu={menu} />
              )}
            </div>
          )}
        </div>
        {rows.length > 0 && (
          <Pager
            {...pageRange(cursors.length, size, rows.length)}
            size={size}
            onSize={setSize}
            {...pageNav(cursors, nextCursor, goTo)}
          />
        )}
      </Card>
      {job?.key === "pick" && (
        <PickOrder
          onPick={(orderId) => {
            setJob({ key: "make", orderId });
          }}
          onClose={close}
        />
      )}
      {job?.key === "make" && <WithOrder id={job.orderId} onClose={close} />}
      {job?.key === "receive" && <WithOrder id={job.r.orderId} returnId={job.r.id} onClose={close} />}
      {job?.key === "print" && <PrintReturn r={job.r} onClose={close} />}
      {job?.key === "remove" && <Remove r={job.r} onClose={close} />}
    </div>
  );
}

const linesOf = (r: Return): readonly (ReturnItem | undefined)[] => (r.items.length === 0 ? [undefined] : r.items);

function Goods({ l }: { l: ReturnItem | undefined }) {
  if (l === undefined) return null;
  return (
    <div className="flex items-center gap-2.5">
      <Thumb src={thumbSrc(l.thumbnail)} />
      <div className="min-w-0">
        <div className="line-clamp-3">{l.name ?? "Sản phẩm"}</div>
        <div className="text-xs break-all text-muted-foreground">{l.sku}</div>
      </div>
    </div>
  );
}

const orderHref = (id: string) => `/don?ky=all&don=${encodeURIComponent(id)}`;
const LINK = "text-primary-strong tabular-nums hover:underline";

/** "Trả từ đơn: <mã đơn gốc>" và đường tới đơn trả sinh từ phiếu. */
function OrderLink({ r }: { r: Return }) {
  return (
    <div>
      <div>
        Trả từ đơn:{" "}
        <Link to={orderHref(r.orderId)} className={LINK}>
          {r.orderCode}
        </Link>
      </div>
      {r.returnOrderId !== undefined && (
        <div>
          ID đơn hàng:{" "}
          <Link to={orderHref(r.returnOrderId)} className={LINK}>
            {r.returnOrderCode}
          </Link>
        </div>
      )}
    </div>
  );
}

function DesktopTable({
  rows,
  today,
  menu,
}: {
  rows: readonly Return[];
  today: number;
  menu: (r: Return) => ReactNode;
}) {
  const head = "text-small font-semibold text-foreground-mid";
  const cell = "py-2.5 align-top whitespace-normal";
  // Màn hẹp: giữ cột Sản phẩm đủ rộng, bảng cuộn ngang, cột Trạng thái (nút thao tác) ghim bên phải.
  const pinned =
    "sticky right-0 bg-inherit after:absolute after:inset-y-0 after:left-0 after:w-px after:bg-input min-[1500px]:after:hidden";
  return (
    <Table className="min-w-260 table-fixed xl:min-w-300">
      <TableHeader className="sticky top-0 z-10 bg-muted">
        <TableRow className="bg-inherit hover:bg-inherit">
          <TableHead className={cn(head, "w-28 pl-4")}>ID</TableHead>
          <TableHead className={cn(head, "w-36")}>Khách hàng</TableHead>
          <TableHead className={head}>Sản phẩm</TableHead>
          <TableHead className={cn(head, "w-24 text-right")}>Giá bán</TableHead>
          <TableHead className={cn(head, "w-10 text-right")}>SL</TableHead>
          <TableHead className={cn(head, "w-24 text-right max-xl:hidden")}>Chiết khấu</TableHead>
          <TableHead className={cn(head, "w-28 text-right max-xl:hidden")}>Phí trả hàng</TableHead>
          <TableHead className={cn(head, "w-26 text-right")}>Tổng tiền</TableHead>
          <TableHead className={cn(head, "w-40 pl-5")}>Ghi chú</TableHead>
          <TableHead className={cn(head, "w-44", pinned)}>Trạng thái</TableHead>
        </TableRow>
      </TableHeader>
      {rows.map((r) => {
        const lines = linesOf(r);
        const span = lines.length;
        return (
          <TableBody key={r.id} className="border-b bg-card hover:bg-muted">
            {lines.map((l, i) => (
              <TableRow key={l?.id ?? i} className={cn("border-0 bg-inherit hover:bg-inherit", i > 0 && "[&>td]:pt-0")}>
                {i === 0 && (
                  <>
                    <TableCell rowSpan={span} className={cn(cell, "pl-4")}>
                      <div className="font-semibold tabular-nums">{r.code}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">{listTime(r.createdAt, today)}</div>
                      <div className="truncate text-xs text-muted-foreground">{r.createdBy?.name}</div>
                    </TableCell>
                    <TableCell rowSpan={span} className={cell}>
                      <div className="truncate">{r.customerName}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {displayPhone(r.customerPhone ?? "")}
                      </div>
                    </TableCell>
                  </>
                )}
                <TableCell className={cell}>
                  <Goods l={l} />
                </TableCell>
                <TableCell className={cn(cell, "text-right")}>
                  {l?.unitPrice !== undefined && <Money value={l.unitPrice} />}
                </TableCell>
                <TableCell className={cn(cell, "text-right tabular-nums")}>
                  {l !== undefined && formatCount(l.qty)}
                </TableCell>
                <TableCell className={cn(cell, "text-right max-xl:hidden")}>
                  {(l?.discount ?? 0) > 0 && <Money value={l?.discount ?? 0} />}
                </TableCell>
                {i === 0 && (
                  <>
                    <TableCell rowSpan={span} className={cn(cell, "text-right max-xl:hidden")}>
                      {(r.returnFee ?? 0) > 0 && <Money value={r.returnFee ?? 0} />}
                    </TableCell>
                    <TableCell rowSpan={span} className={cn(cell, "text-right font-semibold")}>
                      <Money value={r.refundAmount} />
                    </TableCell>
                    <TableCell rowSpan={span} className={cn(cell, "pl-5")}>
                      <div className="line-clamp-2 text-muted-foreground">{r.reason}</div>
                      <OrderLink r={r} />
                    </TableCell>
                    <TableCell rowSpan={span} className={cn(cell, "pt-1.5", pinned)}>
                      {menu(r)}
                    </TableCell>
                  </>
                )}
              </TableRow>
            ))}
          </TableBody>
        );
      })}
    </Table>
  );
}

function PhoneRow({ r, today, menu }: { r: Return; today: number; menu: ReactNode }) {
  return (
    <li className="flex flex-col gap-2.5 p-3">
      <div className="flex items-center justify-between gap-2">
        <span>
          <span className="font-semibold tabular-nums">{r.code}</span>
          <span className="text-xs text-muted-foreground"> · {listTime(r.createdAt, today)}</span>
        </span>
        {menu}
      </div>
      <div>
        {r.customerName}
        {r.customerPhone !== undefined && (
          <span className="text-muted-foreground tabular-nums"> · {displayPhone(r.customerPhone)}</span>
        )}
      </div>
      {linesOf(r).map((l, i) => (
        <div key={l?.id ?? i} className="flex items-start justify-between gap-3">
          <Goods l={l} />
          {l !== undefined && (
            <div className="shrink-0 text-right">
              {l.unitPrice !== undefined && <Money value={l.unitPrice} />}
              <div className="text-xs text-muted-foreground tabular-nums">× {formatCount(l.qty)}</div>
            </div>
          )}
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-3 border-t pt-2.5">
        <OrderLink r={r} />
        <Money value={r.refundAmount} className="font-semibold" />
      </div>
      {r.reason !== undefined && <p className="text-xs text-muted-foreground">Ghi chú: {r.reason}</p>}
    </li>
  );
}

/** Thêm mới: tìm đơn Thành công theo ID hoặc SĐT rồi mở phiếu trả. */
function PickOrder({ onPick, onClose }: { onPick: (id: string) => void; onClose: () => void }) {
  const [text, setText] = useState("");
  const typed = text.trim();
  const q = useDebounced(typed);
  // Kết quả còn của chữ trước thì chưa hiện, kẻo Enter chọn nhầm.
  const current = typed.length >= 3 && q === typed;
  const found = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "return-pick", q),
    enabled: q.length >= 3,
    // Nhanh cho tạo phiếu trả ở mọi trạng thái (plan 7d).
    queryFn: () => unwrap(listOrders({ query: { q, limit: 10 } })),
  });
  // Gõ một phần SĐT: máy chủ chỉ nhận đủ số hay đúng 4 số cuối.
  const partial = found.error instanceof ApiError && found.error.code === "query_too_short";
  return (
    <Popup
      icon={Undo2}
      title="Tạo phiếu trả hàng"
      text="Tìm đơn khách trả, theo ID đơn hoặc số điện thoại"
      onClose={onClose}
    >
      <PopupBody className="gap-3 pb-6">
        <Suggest
          aria-label="Tìm đơn khách trả"
          placeholder="ID đơn hoặc SĐT"
          autoFocus
          value={text}
          onValue={setText}
          items={current ? (partial ? [] : found.data?.items) : undefined}
          loading={typed.length >= 3 && (!current || found.isFetching)}
          empty={
            partial ? "Gõ đủ số hoặc 4 số cuối" : found.isError ? "Chưa tìm được, thử lại sau" : "Không có đơn nào khớp"
          }
          itemKey={(o) => o.id}
          render={(o) => (
            <span className="flex w-full items-center justify-between gap-3">
              <span className="min-w-0">
                <span className="block font-medium tabular-nums">{o.code}</span>
                <span className="block truncate text-xs text-muted-foreground">{o.customerName}</span>
              </span>
              <Money value={o.grandTotal} />
            </span>
          )}
          onPick={(o) => {
            onPick(o.id);
          }}
        />
        <p className="text-xs text-muted-foreground">Trả hàng không có đơn sẽ làm sau.</p>
      </PopupBody>
    </Popup>
  );
}

function WithOrder({ id, returnId, onClose }: { id: string; returnId?: string; onClose: () => void }) {
  return (
    <LoadOrder id={id} onClose={onClose}>
      {(o) =>
        returnId === undefined ? (
          <ReturnForm o={o} onClose={onClose} />
        ) : (
          <ReceiveReturn o={o} returnId={returnId} onClose={onClose} />
        )
      }
    </LoadOrder>
  );
}

function Remove({ r, onClose }: { r: Return; onClose: () => void }) {
  const qc = useQueryClient();
  const write = useWriteAction((key, version: number) =>
    unwrap(cancelReturn({ path: { returnId: r.id }, body: { version }, headers: { "Idempotency-Key": key } })),
  );
  return (
    <Popup
      icon={Trash2}
      tone="danger"
      title={`Xóa phiếu ${r.code}`}
      text="Hàng chưa về kho nên chỉ hủy phiếu"
      busy={write.pending}
      onClose={onClose}
    >
      <PopupBody>
        <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2.5">
          <div className="min-w-0">
            <div className="truncate font-semibold">{r.customerName}</div>
            <div className="text-xs text-foreground-mid">Trả từ đơn {r.orderCode}</div>
          </div>
          <div className="text-right">
            <div className="text-xs text-foreground-mid">Cần trả khách</div>
            <Money value={r.refundAmount} className="font-semibold" />
          </div>
        </div>
        <ul className="flex list-disc flex-col gap-1 rounded-lg bg-muted py-2.5 pr-3 pl-7 text-small">
          <li>Đơn {r.orderCode} giữ nguyên</li>
          <li>Phiếu vẫn còn trong danh sách với nhãn Đã hủy</li>
        </ul>
        {write.message !== null && <PopupError>{isConflict(write.error) ? TEXT_CONFLICT : write.message}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Xóa phiếu"
        icon={Trash2}
        danger
        busy={write.pending}
        onCancel={onClose}
        onConfirm={() =>
          void write.run(r.version).then((x) => {
            void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
            if (!x.ok) {
              failToast(`Chưa xóa được phiếu ${r.code}`, x.error);
              return;
            }
            toast.success(`Đã xóa phiếu ${r.code}`);
            onClose();
          })
        }
      />
    </Popup>
  );
}
