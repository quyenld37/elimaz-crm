// Màn thử khung danh sách – chi tiết (Task 716): đơn hàng giả với bộ dữ liệu khó, mọi trạng thái của bảng và chi tiết,
// thanh hàng loạt, phân trang 25/50/100, form có thay đổi chưa lưu (hỏi Lưu · Bỏ · Ở lại), thêm mới ở khung phải.
// Tham số trang: tt=thuong|rong|mot|loi|403|tai (bảng), ct=tai|loi (chi tiết), luu=loi (lưu lỗi), quyen=thieu (thiếu
// quyền: nút Xuất Excel, Tạo đơn bị ẩn). Chữ trên màn giữ như màn Đơn thật; đây chưa phải màn Đơn của bước 4.
import { useState, type ReactNode } from "react";
import {
  CalendarDays,
  ChevronDown,
  Download,
  ListFilter,
  MoreHorizontal,
  Plus,
  Printer,
  Search,
  Truck,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { LABEL_TEXT } from "../screens/don/labels";
import {
  BulkBar,
  BulkResult,
  Clamp,
  Code,
  ConfirmDialog,
  DataTable,
  ErrorBlock,
  FilterBar,
  FirstAndMore,
  ListDetail,
  LongText,
  Money,
  Num,
  OneLine,
  ORDER_HUE,
  PageHeader,
  Phone,
  Section,
  StatusBadge,
  TagLine,
  Thumb,
  formatCount,
  formatDateTime,
  useOpenParam,
  usePageSize,
  type Column,
} from "../shared/khung";
import { MAU_TOTAL, ORDER_TOTAL, mauOrders, orderPage, type DemoOrder } from "./data";

const MAU_ROWS = mauOrders();

const NOW = new Date(Date.UTC(2026, 11, 18, 7, 30));

function Status({ o }: { o: DemoOrder }) {
  if (o.status !== undefined) return <StatusBadge hue={o.status.hue}>{o.status.text}</StatusBadge>;
  return <StatusBadge hue={ORDER_HUE[o.label]}>{LABEL_TEXT[o.label]}</StatusBadge>;
}

const timeOf = (o: DemoOrder) => o.timeText ?? formatDateTime(o.at, NOW);
/** Đơn còn xác nhận được (chỉ chúng được tính trên nút hàng loạt). */
const confirmable = (o: DemoOrder) => (o.status === undefined ? o.label === "new" : o.status.text === "Chờ xác nhận");

// Cột theo màn Đơn mẫu (mau1812/OrdersScreen.tsx, OrderTable).
const COLUMNS: Column<DemoOrder>[] = [
  {
    key: "code",
    header: "Mã đơn",
    width: "w-32",
    className: "font-mono text-primary",
    cell: (o) => (
      <a href="#" className="hover:underline">
        {o.code}
      </a>
    ),
  },
  {
    key: "khach",
    header: "Khách",
    width: "w-56",
    className: "truncate",
    cell: (o) => <OneLine text={o.customer} className="font-medium" />,
  },
  { key: "sp", header: "Sản phẩm", cell: (o) => <FirstAndMore first={o.items[0] ?? ""} rest={o.items.slice(1)} /> },
  {
    key: "kenh",
    hideBelow: "xl",
    header: "Kênh",
    width: "w-28",
    className: "truncate text-muted-foreground",
    cell: (o) => <OneLine text={o.channel} />,
  },
  {
    key: "tien",
    header: "Tổng tiền",
    width: "w-36",
    align: "right",
    cell: (o) => (
      <div className="flex flex-col items-end leading-tight">
        <Money value={o.total} className="font-medium" />
        <span className="text-2xs whitespace-nowrap text-muted-foreground">{o.paid}</span>
      </div>
    ),
  },
  { key: "tt", header: "Trạng thái", width: "w-36", cell: (o) => <Status o={o} /> },
  {
    key: "luc",
    hideBelow: "xl",
    header: "Thời gian",
    width: "w-32",
    className: "truncate text-muted-foreground tabular-nums",
    cell: (o) => <OneLine text={timeOf(o)} />,
  },
  {
    key: "them",
    header: "",
    width: "w-10",
    className: "pr-2",
    cell: (o) => (
      <Button variant="ghost" size="icon-sm" aria-label={`Thao tác ${o.code}`}>
        <MoreHorizontal />
      </Button>
    ),
  },
];

const TABS: { key: string; label: string; n: number }[] = [
  { key: "all", label: "Tất cả", n: ORDER_TOTAL },
  { key: "confirm", label: "Xác nhận", n: 37 },
  { key: "pack", label: "Đóng gói", n: 12 },
  { key: "ship", label: "Đang chuyển", n: 86 },
  { key: "done", label: "Thành công", n: 99_999 },
  { key: "returns", label: "Chuyển hoàn", n: 9 },
  { key: "cancel", label: "Hủy", n: 0 },
];

export interface DemoParams {
  tt: string;
  /** "mau": 25 đơn của màn mẫu (so kiểu dáng với mau1812). */
  du: string | null;
  ct: string | null;
  luu: string | null;
  quyen: string | null;
  /** Lô 2: "ketqua" kết quả xác nhận 20 đơn (17 xong, 2 chưa được, 1 chưa rõ); "huy" hộp hủy đơn có ô lý do. */
  hop?: string | null;
}

export function OrdersDemo({ tt, du, ct, luu, quyen, hop = null }: DemoParams) {
  const [result, setResult] = useState(hop === "ketqua");
  const [cancel, setCancel] = useState(hop === "huy");
  const [openId, setOpen] = useOpenParam();
  const [size, setSize] = usePageSize("khung-don");
  const [page, setPage] = useState(0);
  const mau = du === "mau";
  const total = tt === "rong" || tt === "loi" || tt === "403" ? 0 : tt === "mot" ? 1 : mau ? MAU_TOTAL : ORDER_TOTAL;
  const rows = tt === "tai" || total === 0 ? [] : mau ? MAU_ROWS : orderPage(page, size, total);
  const [sel, setSel] = useState<Set<string>>(() => {
    if (tt !== "thuong") return new Set();
    // Như màn mẫu: chọn sẵn dòng 2, 3, 5 (mẫu) hoặc 1–3.
    const pre = mau ? [1, 2, 4].map((i) => MAU_ROWS[i]?.id) : ["o1", "o2", "o3"];
    return new Set(pre.filter((x) => x !== undefined));
  });
  const [dirty, setDirty] = useState(false);
  const canExport = quyen !== "thieu";
  const state = tt === "tai" ? "loading" : tt === "loi" ? "error" : tt === "403" ? "forbidden" : "ready";
  const chosen = rows.filter((o) => sel.has(o.id));
  const canConfirm = chosen.filter(confirmable).length;

  const clear = () => {
    setSel(new Set());
  };
  const skip =
    canConfirm < sel.size ? `${String(sel.size - canConfirm)} đơn không còn chờ xác nhận, sẽ bỏ qua` : undefined;
  const confirmBtn = (
    <Button size="sm" disabled={canConfirm === 0}>
      Xác nhận {canConfirm} đơn
    </Button>
  );
  const bulk = (
    <BulkBar count={sel.size} noun="đơn" onClear={clear} note={skip}>
      {confirmBtn}
      <Button size="sm" variant="outline" className="max-md:hidden">
        <Printer />
        In phiếu giao
      </Button>
      <Button size="sm" variant="outline" className="max-md:hidden">
        <Truck />
        Gán vận chuyển
      </Button>
    </BulkBar>
  );
  const bulkResult = result && (
    <BulkResult
      done="Đã xác nhận"
      noun="đơn"
      doneCount={17}
      failed={[
        { id: "o4", code: "DH2412-00874", reason: "Đơn đã bị khách hủy lúc 14:01, trước khi xác nhận." },
        {
          id: "o7",
          code: "DH2412-00877",
          reason: "Hết hàng: Đầm suông công sở cổ vuông · Be sữa · M còn 0, đơn cần 2.",
        },
      ]}
      pending={[{ id: "o9", code: "DH2412-00879" }]}
      onOpen={setOpen}
      onClose={() => {
        setResult(false);
      }}
    />
  );
  const cancelDialog = (
    <ConfirmDialog
      open={cancel}
      onOpenChange={setCancel}
      title="Hủy đơn DH2412-00871?"
      text="Hàng giữ cho đơn được trả về kho. Khách đã chuyển khoản 30% thì cần hoàn tiền ở màn Đối soát."
      confirmLabel="Hủy đơn"
      cancelLabel="Không hủy"
      reason={{ label: "Lý do hủy", placeholder: "Vd. khách đổi ý, hết hàng, trùng đơn…", required: true }}
      onConfirm={() => {
        setCancel(false);
      }}
    />
  );

  const pager = {
    page,
    pageSize: size,
    total: tt === "thuong" ? total : undefined,
    hasNext: (page + 1) * size < total,
    onPage: setPage,
    onPageSize: (n: typeof size) => {
      setSize(n);
      setPage(0);
    },
  };

  return (
    <>
      <ListDetail
        rows={rows}
        rowId={(o) => o.id}
        openId={openId}
        onOpen={(id) => {
          setDirty(false);
          setOpen(id);
        }}
        noun="Đơn"
        dirty={dirty}
        onSave={async () => {
          await new Promise((r) => setTimeout(r, 600));
          if (luu === "loi") return false;
          setDirty(false);
          return true;
        }}
        wide={
          <>
            <PageHeader
              title="Đơn hàng"
              actions={
                <>
                  {canExport && (
                    <Button variant="outline" className="max-md:hidden">
                      <Download />
                      Xuất Excel
                    </Button>
                  )}
                  {canExport && (
                    <Button
                      onClick={() => {
                        setOpen("moi");
                      }}
                    >
                      <Plus />
                      Tạo đơn
                    </Button>
                  )}
                </>
              }
            />
            <div className="min-w-0 overflow-x-auto">
              <Tabs value="all">
                <TabsList variant="line">
                  {TABS.map((t) => (
                    <TabsTrigger key={t.key} value={t.key} className="gap-1.5 px-2.5">
                      {t.label}
                      <Num
                        value={t.n}
                        className={cn("text-xs", t.key === "all" ? "text-primary" : "text-muted-foreground")}
                      />
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
            <FilterBar>
              <InputGroup className="w-full md:w-64 xl:w-80">
                <InputGroupAddon>
                  <Search />
                </InputGroupAddon>
                <InputGroupInput aria-label="Tìm đơn" placeholder="Mã đơn, tên khách, SĐT, mã vận đơn" />
              </InputGroup>
              <Select defaultValue="all">
                <SelectTrigger className="w-40 max-md:hidden" aria-label="Kênh">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Mọi kênh</SelectItem>
                  <SelectItem value="tiktok">TikTok Shop</SelectItem>
                </SelectContent>
              </Select>
              <Select defaultValue="all">
                <SelectTrigger className="w-52 max-md:hidden" aria-label="Thanh toán">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Mọi cách thanh toán</SelectItem>
                </SelectContent>
              </Select>
              <Button variant="outline" className="max-md:hidden">
                <CalendarDays />
                30 ngày qua
              </Button>
              <Button variant="ghost" className="max-md:hidden">
                <ListFilter />
                Thêm lọc
              </Button>
              <Button variant="outline" className="md:hidden">
                <ListFilter />
                Lọc
              </Button>
            </FilterBar>
            {bulk}
            {bulkResult}
            <DataTable
              columns={COLUMNS}
              rows={rows}
              rowId={(o) => o.id}
              noun="đơn"
              state={state}
              requestId="7f3a-91c2"
              onRetry={() => undefined}
              selection={{ selected: sel, onChange: setSel }}
              rowLabel={(o) => `Chọn ${o.code}`}
              empty={{ title: "Không có đơn nào khớp bộ lọc", text: "Thử bỏ bớt bộ lọc hoặc đổi khoảng ngày." }}
              card={(o, check) => <OrderCard o={o} check={check} />}
              pager={pager}
            />
          </>
        }
        compactHead={
          <>
            <div className="flex shrink-0 flex-col gap-2 border-b p-3">
              <div className="flex items-center gap-2">
                <h1 className="flex-1 text-lg font-semibold max-md:sr-only">Đơn hàng</h1>
                {canExport && (
                  <Button
                    size="sm"
                    onClick={() => {
                      setOpen("moi");
                    }}
                  >
                    <Plus />
                    Tạo đơn
                  </Button>
                )}
              </div>
              <InputGroup className="h-ctl">
                <InputGroupAddon>
                  <Search />
                </InputGroupAddon>
                <InputGroupInput aria-label="Tìm đơn" placeholder="Mã đơn, khách, SĐT" />
              </InputGroup>
              <div className="flex items-center gap-2">
                <Select defaultValue="all">
                  <SelectTrigger size="sm" className="min-w-0 flex-1" aria-label="Trạng thái">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TABS.map((t) => (
                      <SelectItem key={t.key} value={t.key}>
                        {t.label} · {formatCount(t.n)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button variant="outline" size="sm">
                  <ListFilter />
                  Lọc
                </Button>
              </div>
            </div>
            {sel.size > 0 && (
              <div className="flex shrink-0 items-center gap-2 border-b bg-primary-soft px-3 py-2 text-sm">
                <span className="font-medium whitespace-nowrap">Đã chọn {sel.size} đơn</span>
                <Button size="xs" className="ml-auto" disabled={canConfirm === 0}>
                  Xác nhận {canConfirm} đơn
                </Button>
                <Button size="icon-xs" variant="ghost" aria-label="Bỏ chọn" onClick={clear}>
                  <X />
                </Button>
              </div>
            )}
          </>
        }
        compactRow={(o) => {
          const on = sel.has(o.id);
          return (
            <div className={cn("flex min-w-0 gap-2.5 px-3 py-2.5 text-sm", on && "bg-muted/60")}>
              <Checkbox
                className="mt-0.5"
                checked={on}
                aria-label={`Chọn ${o.code}`}
                onCheckedChange={() => {
                  const n = new Set(sel);
                  if (n.has(o.id)) n.delete(o.id);
                  else n.add(o.id);
                  setSel(n);
                }}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <div className="flex min-w-0 items-center gap-2">
                  <OneLine text={o.customer} className="font-medium" />
                  <Money value={o.total} className="ml-auto font-medium" />
                </div>
                <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <Code className="shrink-0">{o.code}</Code>
                  <span>·</span>
                  <OneLine text={timeOf(o)} />
                  <span className="ml-auto">
                    <Status o={o} />
                  </span>
                </div>
              </div>
            </div>
          );
        }}
        compactFoot={
          <div className="flex shrink-0 items-center justify-between gap-2 border-t px-3 py-1.5 text-xs text-muted-foreground">
            <span className="font-mono tabular-nums">
              {String(page * size + 1)}–{String(page * size + rows.length)} / {String(total)}
            </span>
            <span className="flex gap-1">
              <Button
                size="xs"
                variant="outline"
                disabled={page === 0}
                onClick={() => {
                  setPage(page - 1);
                }}
              >
                Trước
              </Button>
              <Button
                size="xs"
                variant="outline"
                disabled={!pager.hasNext}
                onClick={() => {
                  setPage(page + 1);
                }}
              >
                Sau
              </Button>
            </span>
          </div>
        }
        detail={(id, o) =>
          ct === "tai" ? (
            <DetailLoading />
          ) : ct === "loi" || o === undefined ? (
            <ErrorBlock what={`đơn ${id}`} requestId="b21c-0e44" onRetry={() => undefined} />
          ) : (
            <OrderDetail o={o} onDirty={setDirty} canExport={canExport} />
          )
        }
        create={<CreateForm onDirty={setDirty} />}
      />
      {cancelDialog}
    </>
  );
}

function OrderCard({ o, check }: { o: DemoOrder; check: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-3">
      <div className="flex min-w-0 items-center gap-2">
        {check}
        <Code className="text-sm text-muted-foreground">{o.code}</Code>
        <span className="ml-auto">
          <Status o={o} />
        </span>
      </div>
      <Clamp text={o.customer} className="font-semibold" />
      <FirstAndMore first={o.items[0] ?? ""} rest={o.items.slice(1)} />
      <div className="flex min-w-0 items-end gap-2 text-xs text-muted-foreground">
        <span className="min-w-0 flex-1">
          <OneLine text={`${o.channel} · ${timeOf(o)}`} />
        </span>
        <Money value={o.total} className="text-base font-semibold text-foreground" />
      </div>
    </div>
  );
}

function DetailLoading() {
  return (
    <div className="flex flex-col gap-4 p-5" aria-busy="true" aria-label="Đang tải đơn">
      <Skeleton className="h-7 w-64" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

function OrderDetail({ o, onDirty, canExport }: { o: DemoOrder; onDirty: (d: boolean) => void; canExport: boolean }) {
  const [note, setNote] = useState(o.note ?? "");
  const sub = o.items.length * 489_000;
  return (
    <div className="flex min-w-0 flex-col gap-4 p-5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h2 className="font-mono text-lg font-semibold">{o.code}</h2>
        <Status o={o} />
        <span className="text-sm text-muted-foreground">
          {o.channel} · {timeOf(o)}
        </span>
        <div className="ml-auto flex flex-wrap gap-2">
          {canExport && (
            <Button variant="outline" className="h-ctl">
              <Printer />
              In
            </Button>
          )}
          <Button className="h-ctl">Xác nhận đơn</Button>
          <Button variant="ghost" size="icon" className="size-ctl" aria-label="Thêm thao tác">
            <MoreHorizontal />
          </Button>
        </div>
      </div>
      <div className="grid min-w-0 gap-4 xl:grid-cols-[1fr_300px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Section title={`Sản phẩm (${String(o.items.length)})`}>
            <ul className="flex flex-col divide-y">
              {o.items.map((it, k) => (
                <li key={k} className="flex min-w-0 items-start gap-3 py-2.5 first:pt-0">
                  <Thumb src={k === 0 ? o.image : undefined} alt={it} />
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 sm:flex-row sm:items-start sm:gap-4">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <Clamp text={it} className="text-sm" />
                      <span className="text-xs text-muted-foreground">Be sữa · M</span>
                    </div>
                    <div className="flex shrink-0 items-baseline justify-between gap-4 text-sm sm:justify-end">
                      <span className="text-muted-foreground">
                        × <Num value={k === 0 ? o.qty : 1} />
                      </span>
                      <Money value={489_000} className="sm:w-32 sm:text-right" />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <dl className="mt-3 grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 border-t pt-3 text-sm">
              <dt className="text-muted-foreground">Tạm tính</dt>
              <dd className="text-right">
                <Money value={sub} />
              </dd>
              <dt className="text-muted-foreground">Phí giao (GHN)</dt>
              <dd className="text-right">
                <Money value={30_000} />
              </dd>
              <dt className="text-muted-foreground">Hoàn tiền</dt>
              <dd className="text-right">
                <Money value={-100_000} />
              </dd>
              <dt className="font-semibold">Khách trả ({o.paid})</dt>
              <dd className="text-right font-semibold">
                <Money value={o.total} />
              </dd>
            </dl>
          </Section>
          <Section title="Ghi chú">
            <Label htmlFor="ghi-chu" className="sr-only">
              Ghi chú
            </Label>
            <Textarea
              id="ghi-chu"
              value={note}
              placeholder="VD: Cho khách xem hàng, gọi trước khi giao"
              onChange={(e) => {
                setNote(e.target.value);
                onDirty(e.target.value !== (o.note ?? ""));
              }}
              rows={4}
            />
          </Section>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Section title="Khách">
            <div className="flex min-w-0 flex-col gap-2 text-sm">
              <Clamp text={o.customer} className="font-medium text-primary" />
              <Phone value={o.phone} />
              <LongText text={o.address} className="text-muted-foreground" />
              <TagLine tags={o.tags} max={4} />
            </div>
          </Section>
          {o.note !== undefined && <LongNote text={o.note} />}
        </div>
      </div>
    </div>
  );
}

/** Chữ dài thu gọn theo ngữ cảnh: "Xem thêm ▾ / Thu gọn ▴" (Collapsible của shadcn). */
function LongNote({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [head, ...rest] = text.split("\n\n");
  return (
    <Section title="Ghi chú của khách">
      <Collapsible open={open} onOpenChange={setOpen}>
        <LongText text={head ?? ""} className="text-sm" />
        <CollapsibleContent>
          <LongText text={rest.join("\n\n")} className="mt-2 text-sm" />
        </CollapsibleContent>
        {rest.length > 0 && (
          <CollapsibleTrigger asChild>
            <Button variant="link" size="sm" className="mt-1 px-0">
              {open ? "Thu gọn" : "Xem thêm"}
              <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
            </Button>
          </CollapsibleTrigger>
        )}
      </Collapsible>
    </Section>
  );
}

function CreateForm({ onDirty }: { onDirty: (d: boolean) => void }) {
  return (
    <div className="flex max-w-3xl min-w-0 flex-col gap-4 p-4 lg:p-5">
      <h2 className="text-xl font-semibold">Tạo đơn</h2>
      <Section title="Khách">
        <Label htmlFor="tim-khach" className="mb-1.5">
          Tìm khách theo đuôi SĐT, tên hoặc mã KH
        </Label>
        <InputGroup>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            id="tim-khach"
            placeholder="Đuôi SĐT (4 số trở lên), tên không dấu hoặc mã KH"
            onChange={() => {
              onDirty(true);
            }}
          />
        </InputGroup>
      </Section>
      <p className="text-sm text-muted-foreground">Form thêm/sửa đầy đủ dựng ở lô 2.</p>
    </div>
  );
}
