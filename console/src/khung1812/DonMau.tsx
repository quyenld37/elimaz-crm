// Ảnh mẫu màn Đơn hàng, phần 1: danh sách + chi tiết (Task 719, V2; chủ shop chốt 16 điểm 18/12, giữ nguyên 19/12).
// Chữ, cột, nhóm, nhãn con theo màn thật cũ (git 41cddb47 screens/don); kiểu theo khung. Chi tiết là một khung phải đủ
// khối, có nút phóng to (P1). Khối Vận chuyển, Thu tiền, Hoàn tiền, Phiếu trả là phần 2; Đóng gói là phần 3.
// Tham số: man=don719 · nhom=confirm|pack|ship|done|returns|cancel|all · tt=thuong|rong|mot|sau|loi|403|tai ·
// chon=1 (chọn nhiều) · loc=1 (lọc đang bật) · mo=<id> · ct=tai|loi · luu=dang|loi · quyen=thieu.
import { useState, type ReactNode } from "react";
import { Check, ChevronDown, CircleHelp, ListFilter, MoreHorizontal, Plus, Search, X } from "lucide-react";
import type { OrderLabel } from "../api";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import { GROUP_TEXT, LABEL_TEXT, PACK_STEP_TEXT } from "../screens/don/labels";
import {
  BulkBar,
  Clamp,
  Code,
  DataTable,
  ErrorBlock,
  FilterBar,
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
  Thumb,
  formatCount,
  useOpenParam,
  usePageSize,
  type Column,
} from "../shared/khung";
import { IMG_LANDSCAPE, IMG_PORTRAIT, IMG_SQUARE, NAME_120, NAME_EMOJI, NOSPACE_60 } from "./data";

type Group = "confirm" | "pack" | "ship" | "done" | "returns" | "cancel" | "all";
const GROUPS: Group[] = ["confirm", "pack", "ship", "done", "returns", "cancel", "all"];
const GROUP_N: Record<Group, number> = {
  confirm: 37,
  pack: 12,
  ship: 86,
  done: 99_999,
  returns: 9,
  cancel: 0,
  all: 100_143,
};
const groupText = (g: Group) => (g === "all" ? "Tất cả" : GROUP_TEXT[g]);
/** Chỉ hai nhóm này có việc làm hàng loạt; nhóm khác chỉ xem, không có ô tích (D5). */
const CAN_SELECT: Group[] = ["confirm", "pack"];

/** Nhãn con dưới nhóm: [chữ, số, đỏ khi > 0 vì cần xử lý]. Đóng gói dùng ba bước làm (chi tiết ở phần 3). */
const CHIPS: Record<Group, [string, number, boolean][]> = {
  confirm: [
    [LABEL_TEXT.draft, 2, false],
    [LABEL_TEXT.new, 28, false],
    [LABEL_TEXT.awaiting_discount_approval, 3, true],
    [LABEL_TEXT.awaiting_customer, 1, false],
    [LABEL_TEXT.out_of_stock, 3, true],
  ],
  pack: [
    [PACK_STEP_TEXT.to_send, 4, false],
    [PACK_STEP_TEXT.to_pack, 6, false],
    ["Chờ hãng lấy", 2, false],
  ],
  ship: [
    [LABEL_TEXT.shipping, 80, false],
    [LABEL_TEXT.delivery_failed, 6, true],
  ],
  done: [[LABEL_TEXT.delivered, 99_999, false]],
  returns: [
    [LABEL_TEXT.returning, 7, false],
    [LABEL_TEXT.returned, 2, false],
  ],
  cancel: [
    [LABEL_TEXT.cancel_requested, 0, true],
    [LABEL_TEXT.cancelled, 0, false],
  ],
  all: [],
};

interface Item {
  name: string;
  sku: string;
  qty: number;
  price: number;
  img?: string;
}
interface Row {
  id: string;
  code: string;
  dup?: boolean;
  source: string;
  channel: string;
  customer: string;
  custCode: string;
  phone: string;
  risky?: boolean;
  /** Đơn đã nhận / đơn đã giao xong hoặc hoàn (ẩn khi chưa có đơn nào). */
  recv?: [number, number];
  items: Item[];
  label: OrderLabel;
  /** Chữ nhãn suy từ trạng thái (vd "Đang xác nhận": đơn mới đã có người nhận). */
  chip?: string;
  total: number;
  shipFee: number;
  deposit?: number;
  owner?: string;
  at: string;
  address: string;
  carrierNote?: string;
}

const IT = (name: string, qty = 1, price = 489_000, img?: string): Item => ({
  name,
  sku: "AO-2412-BE-M",
  qty,
  price,
  img,
});

const HARD: Row[] = [
  {
    id: "d1",
    code: "DH2412-00871",
    dup: true,
    source: "Facebook Ads tháng 12",
    channel: "Nhập tay",
    customer: "Nguyễn Thị Phương Thảo",
    custCode: "KH-08812",
    phone: "0912345678",
    risky: true,
    recv: [3, 7],
    items: [
      IT("Đầm suông công sở cổ vuông", 2, 489_000, IMG_PORTRAIT),
      IT(NAME_EMOJI, 1, 259_000, IMG_SQUARE),
      IT("Quần tây ống đứng lưng cao", 1, 399_000, IMG_LANDSCAPE),
      IT("Áo sơ mi lụa tay phồng", 1, 359_000),
      IT("Túi kẹp nách da mềm", 1, 299_000),
    ],
    label: "new",
    total: 2_224_000,
    shipFee: 30_000,
    deposit: 120_000,
    owner: "Hồ Thị Lan",
    at: "14:02",
    address: "Số 12 ngõ 34 đường Nguyễn Văn Cừ, Phường Long Biên, Thành phố Hà Nội",
    carrierNote: "Gọi trước 30 phút, giao giờ hành chính. Cho khách xem hàng, không cho thử.",
  },
  {
    id: "d2",
    code: "DH2412-00872",
    source: "Livestream TikTok",
    channel: "TikTok Shop",
    customer: NAME_120,
    custCode: "KH-10233",
    phone: "0987654321",
    items: [IT(NOSPACE_60, 1, 1_290_000, IMG_SQUARE)],
    label: "awaiting_discount_approval",
    total: 1_150_000,
    shipFee: 0,
    at: "13:47",
    address: "Ấp 3, Xã Tân Thạnh Đông, Thành phố Hồ Chí Minh",
  },
  {
    id: "d3",
    code: "DH2412-00873",
    source: "Zalo OA",
    channel: "Zalo",
    customer: "Lê Văn An",
    custCode: "KH-00017",
    phone: "0901112233",
    recv: [12, 12],
    items: [IT("Áo thun basic cổ tròn", 3, 159_000, IMG_PORTRAIT)],
    label: "new",
    chip: "Đang xác nhận",
    total: 507_000,
    shipFee: 30_000,
    owner: "Trần Minh Khoa",
    at: "Hôm qua",
    address: "45 Lê Lợi, Phường Bến Thành, Thành phố Hồ Chí Minh",
  },
  {
    id: "d4",
    code: "DH2412-00874",
    source: "Cửa hàng Q.1",
    channel: "Nhập tay",
    customer: "Phạm Thu Hà",
    custCode: "KH-03321",
    phone: "0933444555",
    items: [IT("Chân váy chữ A xếp ly", 1, 329_000)],
    label: "out_of_stock",
    total: 329_000,
    shipFee: 0,
    deposit: 329_000,
    at: "17/12",
    address: "Chưa có địa chỉ giao",
  },
  {
    id: "d5",
    code: "DH2412-00875",
    source: "Website",
    channel: "Website",
    customer: "Đỗ Quỳnh Anh 🌸",
    custCode: "KH-11002",
    phone: "0977888999",
    items: [IT("Áo khoác dạ dáng dài", 1, 1_590_000, IMG_LANDSCAPE), IT("Khăn len", 2, 129_000)],
    label: "draft",
    total: 1_878_000,
    shipFee: 30_000,
    at: "16/12",
    address: "Tổ 5, Phường Hà Đông, Thành phố Hà Nội",
  },
];

const NAMES = ["Vũ Thị Mai", "Hoàng Gia Bảo", "Bùi Ngọc Trâm", "Đặng Quốc Huy", "Ngô Thanh Tâm", "Trịnh Khánh Linh"];
const OWNERS = [undefined, "Hồ Thị Lan", "Trần Minh Khoa", "Nguyễn Hải Yến"];
const SOURCES: [string, string][] = [
  ["Facebook Ads tháng 12", "Nhập tay"],
  ["Livestream TikTok", "TikTok Shop"],
  ["Zalo OA", "Zalo"],
  ["Website", "Website"],
];
const LABELS: Record<Group, OrderLabel[]> = {
  confirm: ["new", "new", "new", "awaiting_customer"],
  pack: ["confirmed", "packing", "awaiting_pickup"],
  ship: ["shipping", "shipping", "delivery_failed"],
  done: ["delivered"],
  returns: ["returning", "returned"],
  cancel: ["cancelled"],
  all: ["new", "confirmed", "shipping", "delivered", "returning", "cancelled"],
};

function makeRow(i: number, g: Group): Row {
  const [source, channel] = SOURCES[i % SOURCES.length] ?? ["Website", "Website"];
  const n = 1 + (i % 4);
  return {
    id: `d${String(i + 1)}`,
    code: `DH2412-${String(870 + i + 1).padStart(5, "0")}`,
    dup: i % 11 === 6,
    source,
    channel,
    customer: NAMES[i % NAMES.length] ?? "",
    custCode: `KH-${String(2000 + i)}`,
    phone: `09${String(10_000_000 + i * 7919).slice(0, 8)}`,
    risky: i % 9 === 4,
    recv: i % 3 === 0 ? undefined : [i % 7, (i % 7) + (i % 3)],
    items: Array.from({ length: n }, (_, k) =>
      IT(k === 0 ? "Áo len cổ lọ dệt kim" : "Quần jean ống suông", 1, 359_000),
    ),
    label: LABELS[g][i % LABELS[g].length] ?? "new",
    total: n * 359_000 + 30_000,
    shipFee: 30_000,
    deposit: i % 5 === 2 ? 100_000 : undefined,
    owner: OWNERS[i % OWNERS.length],
    at:
      i < 12
        ? `${String(13 - (i % 10)).padStart(2, "0")}:${String((i * 7) % 60).padStart(2, "0")}`
        : `${String(18 - (i % 9))}/12`,
    address: "88 Trần Hưng Đạo, Phường Cửa Nam, Thành phố Hà Nội",
  };
}

function rowsOf(g: Group, total: number, page: number, size: number): Row[] {
  const from = page * size;
  return Array.from({ length: Math.max(0, Math.min(size, total - from)) }, (_, k) => {
    const i = from + k;
    const hard = g === "confirm" ? HARD[i] : undefined;
    return hard ?? makeRow(i, g);
  });
}

const statusText = (r: Row) => r.chip ?? LABEL_TEXT[r.label];
const Status = ({ r }: { r: Row }) => <StatusBadge hue={ORDER_HUE[r.label]}>{statusText(r)}</StatusBadge>;
const DupBadge = () => (
  <Badge variant="destructive" className="shrink-0">
    Nghi trùng
  </Badge>
);
const RiskBadge = () => <StatusBadge hue="amber">Hay hoàn</StatusBadge>;
const itemCount = (r: Row) => r.items.reduce((s, it) => s + it.qty, 0);

function Thumbs({ r }: { r: Row }) {
  const [a, b] = r.items;
  const more = r.items.length - 2;
  return (
    <div className="flex items-center gap-1">
      <Thumb src={a?.img} alt={a?.name ?? "Sản phẩm"} size="sm" />
      {b !== undefined && <Thumb src={b.img} alt={b.name} size="sm" />}
      {more > 0 && <span className="text-xs text-muted-foreground">+{more}</span>}
    </div>
  );
}

function Collect({ r }: { r: Row }) {
  return (
    <div className="flex flex-col items-end leading-tight">
      <Money value={r.total - (r.deposit ?? 0)} className="font-medium" />
      <span className="text-2xs whitespace-nowrap text-muted-foreground">
        {r.deposit === undefined ? (
          "COD"
        ) : (
          <>
            Đã cọc <Money value={r.deposit} />
          </>
        )}
      </span>
    </div>
  );
}

const COLUMNS: Column<Row>[] = [
  {
    key: "don",
    header: "Đơn",
    width: "w-48",
    cell: (r) => (
      <div className="flex min-w-0 flex-col leading-tight">
        <span className="flex min-w-0 items-center gap-1.5">
          <Code className="text-primary">{r.code}</Code>
          {r.dup === true && <DupBadge />}
        </span>
        <OneLine text={`${r.source} · ${r.channel}`} className="text-xs text-muted-foreground" />
      </div>
    ),
  },
  {
    key: "khach",
    header: "Khách",
    cell: (r) => (
      <div className="flex min-w-0 flex-col leading-tight">
        <span className="flex min-w-0 items-center gap-1.5">
          <OneLine text={r.customer} className="font-medium" />
          {r.risky === true && <RiskBadge />}
        </span>
        <span className="flex min-w-0 gap-1 text-xs whitespace-nowrap text-muted-foreground">
          <Phone value={r.phone} />
          {r.recv !== undefined && r.recv[1] > 0 && <span>· Nhận {`${String(r.recv[0])}/${String(r.recv[1])}`}</span>}
        </span>
      </div>
    ),
  },
  { key: "mon", header: "Món", width: "w-28", hideBelow: "xl", cell: (r) => <Thumbs r={r} /> },
  { key: "tt", header: "Trạng thái", width: "w-40", cell: (r) => <Status r={r} /> },
  { key: "thu", header: "Thu khách", width: "w-32", align: "right", cell: (r) => <Collect r={r} /> },
  {
    key: "pt",
    header: "Phụ trách",
    width: "w-36",
    hideBelow: "xl",
    cell: (r) =>
      r.owner === undefined ? <span className="text-muted-foreground">Chưa giao ai</span> : <OneLine text={r.owner} />,
  },
  {
    key: "luc",
    header: "Lúc",
    width: "w-20",
    hideBelow: "xl",
    className: "text-muted-foreground tabular-nums",
    cell: (r) => r.at,
  },
];

export interface DonMauParams {
  nhom: string | null;
  tt: string;
  chon: boolean;
  loc: boolean;
  ct: string | null;
  luu: string | null;
  quyen: string | null;
}

export function DonMau({ nhom, tt, chon, loc, ct, luu, quyen }: DonMauParams) {
  const g: Group = GROUPS.find((x) => x === nhom) ?? "confirm";
  const [openId, setOpen] = useOpenParam();
  const [size, setSize] = usePageSize("mau-don");
  const [page, setPage] = useState(0);
  const canWrite = quyen !== "thieu";
  const total = tt === "rong" || tt === "loi" || tt === "403" ? 0 : tt === "mot" ? 1 : GROUP_N[g];
  const rows = tt === "tai" ? [] : rowsOf(g, total, page, size);
  const selectable = canWrite && CAN_SELECT.includes(g);
  const [sel, setSel] = useState<Set<string>>(() => new Set(chon ? ["d1", "d2", "d3", "d5"] : []));
  const [dirty, setDirty] = useState(false);
  const state = tt === "tai" ? "loading" : tt === "loi" ? "error" : tt === "403" ? "forbidden" : "ready";
  const chosen = rows.filter((r) => sel.has(r.id));
  const okConfirm = chosen.filter((r) => r.label === "new" || r.label === "awaiting_customer").length;
  const clear = () => {
    setSel(new Set());
  };

  const skip =
    okConfirm < sel.size ? `${String(sel.size - okConfirm)} đơn còn lại chưa xác nhận được nên bỏ qua.` : undefined;
  const bulkMore = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" aria-label="Thêm việc cho đơn đã chọn">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem>Giao cho…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const bulk = selectable && (
    <BulkBar count={sel.size} noun="đơn" onClear={clear} note={skip}>
      <Button size="sm" disabled={okConfirm === 0}>
        Xác nhận {okConfirm}/{sel.size}
      </Button>
      {bulkMore}
    </BulkBar>
  );

  const tabs = (
    <div className="min-w-0 overflow-x-auto">
      <Tabs value={g}>
        <TabsList variant="line" aria-label="Nhóm đơn">
          {GROUPS.map((k) => (
            <TabsTrigger key={k} value={k} className="gap-1.5 px-2.5" asChild>
              <a href={`?man=don719&nhom=${k}`}>
                {groupText(k)}
                <Num value={GROUP_N[k]} className={cn("text-xs", k === g ? "text-primary" : "text-muted-foreground")} />
              </a>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
  const chips = CHIPS[g].length > 0 && (
    <ToggleGroup
      type="single"
      defaultValue="tat-ca"
      variant="outline"
      size="sm"
      className="flex-wrap"
      aria-label="Nhãn"
    >
      <ToggleGroupItem value="tat-ca" className="gap-1.5">
        {g === "pack" ? PACK_STEP_TEXT.to_send : "Tất cả"}
        <Num value={g === "pack" ? 4 : GROUP_N[g]} className="text-xs text-muted-foreground" />
      </ToggleGroupItem>
      {CHIPS[g].slice(g === "pack" ? 1 : 0).map(([t, n, red]) => (
        <ToggleGroupItem key={t} value={t} className="gap-1.5">
          {t}
          <Num
            value={n}
            className={cn("text-xs", red && n > 0 ? "font-semibold text-destructive" : "text-muted-foreground")}
          />
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
  const filters = (
    <FilterBar>
      <InputGroup className="w-full md:w-72 xl:w-96">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput aria-label="Tìm đơn" placeholder="Mã đơn (DH…), SĐT hoặc 4 số cuối, tên khách" />
      </InputGroup>
      <Select defaultValue="7d">
        <SelectTrigger className="w-36" aria-label="Kỳ">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="7d">7 ngày qua</SelectItem>
          <SelectItem value="today">Hôm nay</SelectItem>
          <SelectItem value="yesterday">Hôm qua</SelectItem>
          <SelectItem value="30d">30 ngày qua</SelectItem>
          <SelectItem value="all">Mọi ngày</SelectItem>
        </SelectContent>
      </Select>
      <MoreFilters on={loc} />
      {loc && (
        <>
          <ActiveChip text="Phụ trách: Của tôi" />
          <ActiveChip text="Nghi trùng" />
          <Button variant="link" size="sm" className="px-1">
            Xóa lọc
          </Button>
        </>
      )}
    </FilterBar>
  );
  const groupName = groupText(g);
  const empty =
    g === "all"
      ? { title: "Không có đơn nào", text: "Chưa có đơn nào trong 7 ngày qua." }
      : { title: `Không có đơn nhóm "${groupName}"`, text: "Chưa có đơn nào trong 7 ngày qua." };

  const pager = {
    page,
    pageSize: size,
    total: tt === "sau" ? undefined : total,
    hasNext: (page + 1) * size < total,
    onPage: setPage,
    onPageSize: (n: typeof size) => {
      setSize(n);
      setPage(0);
    },
  };

  return (
    <ListDetail
      rows={rows}
      rowId={(r) => r.id}
      openId={openId}
      onOpen={(id) => {
        setDirty(false);
        setOpen(id);
      }}
      noun="Đơn"
      dirty={dirty}
      expandable
      wide={
        <>
          <PageHeader
            title="Đơn hàng"
            aside="Cập nhật 14:02 · tự làm mới mỗi 20 giây"
            actions={
              <>
                <Button variant="ghost" className="max-md:hidden">
                  <CircleHelp />
                  Hướng dẫn
                </Button>
                {canWrite && (
                  <Button asChild>
                    <a href="?man=lendon">
                      <Plus />
                      Lên đơn
                    </a>
                  </Button>
                )}
              </>
            }
          />
          {tabs}
          {chips}
          {filters}
          {bulk}
          <DataTable
            columns={COLUMNS}
            rows={rows}
            rowId={(r) => r.id}
            noun="đơn"
            state={state}
            requestId="7f3a-91c2"
            onRetry={() => undefined}
            selection={selectable ? { selected: sel, onChange: setSel } : undefined}
            rowLabel={(r) => `Chọn ${r.code}`}
            empty={empty}
            card={(r, check) => <OrderCard r={r} check={check} />}
            pager={pager}
          />
        </>
      }
      compactHead={
        <div className="flex shrink-0 flex-col gap-2 border-b p-3">
          <h1 className="text-lg font-semibold max-md:sr-only">Đơn hàng</h1>
          <InputGroup className="h-ctl">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput aria-label="Tìm đơn" placeholder="Mã đơn, SĐT, tên khách" />
          </InputGroup>
          <Select defaultValue={g}>
            <SelectTrigger size="sm" aria-label="Nhóm đơn">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {GROUPS.map((k) => (
                <SelectItem key={k} value={k}>
                  {groupText(k)} · {formatCount(GROUP_N[k])}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      }
      compactRow={(r) => (
        <div className="flex min-w-0 flex-col gap-1 px-3 py-2.5 text-sm">
          <div className="flex min-w-0 items-center gap-2">
            <OneLine text={r.customer} className="font-medium" />
            <Money value={r.total - (r.deposit ?? 0)} className="ml-auto font-medium" />
          </div>
          <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
            <Code className="shrink-0">{r.code}</Code>
            <span>· {r.at}</span>
            <span className="ml-auto">
              <Status r={r} />
            </span>
          </div>
        </div>
      )}
      detail={(id, r) =>
        ct === "tai" ? (
          <DetailLoading />
        ) : ct === "loi" || r === undefined ? (
          <ErrorBlock what={`đơn ${id}`} requestId="b21c-0e44" onRetry={() => undefined} />
        ) : (
          <OrderDetail r={r} luu={luu} canWrite={canWrite} onDirty={setDirty} />
        )
      }
    />
  );
}

function ActiveChip({ text }: { text: string }) {
  return (
    <Badge variant="secondary" className="h-7 gap-1 pr-1">
      {text}
      <Button variant="ghost" size="icon-xs" aria-label={`Bỏ lọc ${text}`}>
        <X />
      </Button>
    </Badge>
  );
}

function MoreFilters({ on }: { on: boolean }) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button variant={on ? "secondary" : "outline"}>
          <ListFilter />
          Thêm lọc{on && " · 2"}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-72 flex-col gap-3">
        <Field>
          <FieldLabel>Nguồn đơn</FieldLabel>
          <Select defaultValue="all">
            <SelectTrigger aria-label="Nguồn đơn">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Mọi nguồn</SelectItem>
              {SOURCES.map(([s]) => (
                <SelectItem key={s} value={s}>
                  {s}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field>
          <FieldLabel>Người phụ trách</FieldLabel>
          <Select defaultValue={on ? "me" : "all"}>
            <SelectTrigger aria-label="Người phụ trách">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Mọi người</SelectItem>
              <SelectItem value="me">Của tôi</SelectItem>
            </SelectContent>
          </Select>
        </Field>
        <Field orientation="horizontal">
          <Checkbox id="nghi-trung" defaultChecked={on} />
          <FieldLabel htmlFor="nghi-trung">Nghi trùng</FieldLabel>
        </Field>
      </PopoverContent>
    </Popover>
  );
}

function OrderCard({ r, check }: { r: Row; check: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-3">
      <div className="flex min-w-0 items-center gap-2">
        {check}
        <Code className="text-sm text-muted-foreground">{r.code}</Code>
        {r.dup === true && <DupBadge />}
        <span className="ml-auto">
          <Status r={r} />
        </span>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <Clamp text={r.customer} className="font-semibold" />
        {r.risky === true && <RiskBadge />}
      </div>
      <div className="flex min-w-0 items-end gap-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 flex-1 gap-1 whitespace-nowrap">
          <Phone value={r.phone} />
          <span>
            · {itemCount(r)} món · {r.at}
          </span>
        </span>
        <Money value={r.total - (r.deposit ?? 0)} className="text-base font-semibold text-foreground" />
      </div>
    </div>
  );
}

function DetailLoading() {
  return (
    <div className="flex flex-col gap-4 p-5" aria-busy="true" aria-label="Đang tải đơn">
      <Skeleton className="h-7 w-64" />
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-40 w-full" />
      <Skeleton className="h-24 w-full" />
    </div>
  );
}

/** Bước của đơn (C1); "Duyệt giảm giá" chỉ có khi đơn chờ duyệt. Đơn hủy, đang yêu cầu hủy, đã hoàn: không có thanh. */
function steps(r: Row): { names: string[]; at: number } | null {
  if (r.label === "cancelled" || r.label === "cancel_requested" || r.label === "returned") return null;
  const approval = r.label === "awaiting_discount_approval";
  const names = ["Tạo đơn", ...(approval ? ["Duyệt giảm giá"] : []), "Xác nhận", "Gửi hãng", "Giao xong"];
  const before: OrderLabel[] = ["draft", "new", "awaiting_customer", "out_of_stock", "awaiting_discount_approval"];
  const ship: OrderLabel[] = ["confirmed", "packing", "packed", "sending", "awaiting_pickup"];
  const at = before.includes(r.label)
    ? 1
    : ship.includes(r.label)
      ? names.length - 2
      : r.label === "delivered"
        ? names.length
        : names.length - 1;
  return { names, at };
}

function StepBar({ r }: { r: Row }) {
  const s = steps(r);
  if (s === null) return null;
  return (
    <ol aria-label="Tiến trình đơn" className="flex min-w-0 items-center gap-2 text-sm">
      {s.names.map((n, i) => {
        const done = i < s.at;
        const now = i === s.at;
        return (
          <li
            key={n}
            className={cn(
              "flex min-w-0 items-center gap-2",
              i < s.names.length - 1 && "flex-1",
              now && "shrink-0 basis-auto",
            )}
            aria-current={now ? "step" : undefined}
          >
            <span
              className={cn(
                "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium",
                done && "border-primary bg-primary text-primary-foreground",
                now && "border-primary text-primary",
                !done && !now && "text-muted-foreground",
              )}
            >
              {done ? <Check className="size-3.5" /> : i + 1}
            </span>
            {/* Khung hẹp (điện thoại): chỉ ghi tên bước đang làm, bước khác chỉ còn số. */}
            <OneLine text={n} className={cn(now ? "font-medium" : "text-muted-foreground @max-lg:sr-only")} />
            {i < s.names.length - 1 && (
              <span className={cn("h-px min-w-3 flex-1", done ? "bg-primary" : "bg-border")} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Nút chính theo bước (C1). */
function primaryText(r: Row): string | null {
  if (r.label === "awaiting_discount_approval") return "Duyệt giảm giá và xác nhận";
  if (["new", "awaiting_customer", "draft", "out_of_stock"].includes(r.label)) return "Xác nhận đơn";
  if (r.label === "delivered") return "Tạo phiếu trả/đổi";
  return null;
}

function OrderDetail({
  r,
  luu,
  canWrite,
  onDirty,
}: {
  r: Row;
  luu: string | null;
  canWrite: boolean;
  onDirty: (d: boolean) => void;
}) {
  const primary = primaryText(r);
  const saving = luu === "dang";
  const blocked = r.address === "Chưa có địa chỉ giao" ? "Cần đủ địa chỉ giao (tỉnh, xã/phường) trước" : null;
  return (
    <div className="@container flex min-w-0 flex-col gap-4 p-4 lg:p-5">
      <div className="flex min-w-0 flex-col gap-1">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h2 className="font-mono text-lg font-semibold">{r.code}</h2>
          <Status r={r} />
          {r.dup === true && <DupBadge />}
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {canWrite && (
              <Button variant="outline" className="h-ctl max-md:hidden">
                Sửa đơn
              </Button>
            )}
            {primary !== null && (
              <Button className="h-ctl" disabled={!canWrite || saving || blocked !== null}>
                {saving && <Spinner />}
                {saving ? "Đang xác nhận…" : primary}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-ctl" aria-label="Thêm">
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="md:hidden">Sửa đơn</DropdownMenuItem>
                <DropdownMenuItem disabled={r.label === "awaiting_discount_approval"}>Chờ khách</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive">Hủy đơn</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
        <OneLine
          text={`Tạo ${r.at === "Hôm qua" || r.at.includes("/") ? r.at : `${r.at} · 19/12`} bởi Hồ Thị Lan · Nguồn ${r.source} · ${r.channel}`}
          className="text-sm text-muted-foreground"
        />
        {!canWrite && <p className="text-sm text-muted-foreground">Cần quyền xác nhận đơn</p>}
        {blocked !== null && canWrite && <p className="text-sm text-muted-foreground">{blocked}</p>}
      </div>
      <StepBar r={r} />
      {r.label === "awaiting_discount_approval" && (
        <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
          <AlertDescription className="text-st-amber-fg">
            Giảm tay vượt mức của shop, cần Chủ hoặc Quản lý duyệt.
          </AlertDescription>
        </Alert>
      )}
      {luu === "loi" && (
        <Alert variant="destructive">
          <AlertDescription>Đơn vừa đổi ở chỗ khác; khung đã đọc lại bản mới, kiểm rồi bấm lại.</AlertDescription>
        </Alert>
      )}
      <div className="grid min-w-0 gap-4 @4xl:grid-cols-[1fr_320px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Products r={r} />
          <Payment r={r} />
          <Activity r={r} onDirty={onDirty} />
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <Customer r={r} />
          <ShipTo r={r} canWrite={canWrite} />
          <Owner r={r} canWrite={canWrite} />
        </div>
      </div>
    </div>
  );
}

function Products({ r }: { r: Row }) {
  const [open, setOpen] = useState(false);
  const head = r.items.slice(0, 3);
  const rest = r.items.slice(3);
  const line = (it: Item, k: number) => (
    <li key={k} className="flex min-w-0 items-start gap-3 py-2.5 first:pt-0 last:pb-0">
      <Thumb src={it.img} alt={it.name} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Clamp text={it.name} className="text-sm" />
        <span className="text-xs text-muted-foreground">
          {it.sku} · SL <Num value={it.qty} />
        </span>
      </div>
      <Money value={it.price * it.qty} className="shrink-0 text-sm" />
    </li>
  );
  return (
    <Section
      title="Sản phẩm"
      aside={
        <span className="text-xs text-muted-foreground">
          {r.items.length} dòng · {itemCount(r)} món
        </span>
      }
    >
      <Collapsible open={open} onOpenChange={setOpen}>
        <ul className="flex flex-col divide-y">{head.map(line)}</ul>
        <CollapsibleContent>
          <ul className="flex flex-col divide-y border-t">{rest.map((it, k) => line(it, k + 3))}</ul>
        </CollapsibleContent>
        {rest.length > 0 && (
          <CollapsibleTrigger asChild>
            <Button variant="link" size="sm" className="mt-1 px-0">
              {open ? "Thu gọn" : `Xem thêm ${String(rest.length)} món`}
              <ChevronDown className={cn("transition-transform", open && "rotate-180")} />
            </Button>
          </CollapsibleTrigger>
        )}
      </Collapsible>
    </Section>
  );
}

function Payment({ r }: { r: Row }) {
  const sub = r.items.reduce((s, it) => s + it.price * it.qty, 0);
  const discount = sub + r.shipFee - r.total;
  const row = (t: string, v: number, strong = false) => (
    <>
      <dt className={strong ? "font-semibold" : "text-muted-foreground"}>{t}</dt>
      <dd className={cn("text-right", strong && "font-semibold")}>
        <Money value={v} />
      </dd>
    </>
  );
  return (
    <Section title="Thanh toán">
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1.5 text-sm">
        {row("Tạm tính", sub)}
        {discount > 0 && row("Giảm giá đơn", -discount)}
        {row("Phí ship khách trả", r.shipFee)}
        {row("Tổng", r.total, true)}
        {r.deposit !== undefined && row("Đã trả trước", -r.deposit)}
        {row("Thu hộ (COD)", r.total - (r.deposit ?? 0), true)}
      </dl>
      {r.label === "awaiting_discount_approval" && (
        <p className="mt-2 text-xs text-st-amber-fg">
          Giảm tay 13% · vượt mức 10% của shop (<Money value={discount} />)
        </p>
      )}
    </Section>
  );
}

function Customer({ r }: { r: Row }) {
  const [got, all] = r.recv ?? [0, 0];
  const back = all - got;
  return (
    <Section
      title="Khách"
      aside={
        <Button variant="link" size="sm" className="h-auto px-0">
          Hồ sơ
        </Button>
      }
    >
      <div className="flex min-w-0 flex-col gap-3 text-sm">
        <div className="flex min-w-0 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <Clamp text={r.customer} className="font-medium" />
            {r.risky === true ? <RiskBadge /> : back > 0 && <StatusBadge hue="gray">Có hoàn</StatusBadge>}
          </div>
          <span className="flex gap-1 text-xs text-muted-foreground">
            <Code>{r.custCode}</Code> · <Phone value={r.phone} />
          </span>
        </div>
        <dl className="grid grid-cols-3 gap-2 rounded-md bg-muted/60 p-2 text-center">
          <div>
            <dt className="text-xs text-muted-foreground">Đơn</dt>
            <dd className="font-semibold">
              <Num value={all} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Hoàn</dt>
            <dd className="font-semibold">
              <Num value={back} />
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Tỷ lệ hoàn</dt>
            <dd className={cn("font-semibold", r.risky === true && "text-st-amber-fg")}>
              {all === 0 ? "—" : `${String(Math.round((back / all) * 100))}%`}
            </dd>
          </div>
        </dl>
        <p className="text-xs text-muted-foreground">
          {all === 0 ? (
            "Khách mới, chưa có đơn nào."
          ) : (
            <>
              Đã chi <Money value={all * 412_000} /> · mua gần nhất 02/12
            </>
          )}
        </p>
      </div>
    </Section>
  );
}

function ShipTo({ r, canWrite }: { r: Row; canWrite: boolean }) {
  const none = r.address === "Chưa có địa chỉ giao";
  return (
    <Section
      title="Giao tới"
      aside={
        canWrite && (
          <Button variant="link" size="sm" className="h-auto px-0">
            Sửa
          </Button>
        )
      }
    >
      <div className="flex min-w-0 flex-col gap-1.5 text-sm">
        <span className="flex min-w-0 gap-1">
          <OneLine text={r.customer} className="font-medium" /> · <Phone value={r.phone} />
        </span>
        {none ? (
          <span className="text-destructive">Chưa có địa chỉ giao.</span>
        ) : (
          <LongText text={r.address} className="text-muted-foreground" />
        )}
        {r.carrierNote !== undefined && (
          <div className="mt-1 flex flex-col gap-0.5">
            <span className="text-xs text-muted-foreground">Ghi chú cho hãng</span>
            <LongText text={r.carrierNote} />
          </div>
        )}
      </div>
    </Section>
  );
}

function Owner({ r, canWrite }: { r: Row; canWrite: boolean }) {
  const line = (t: string, v: string | undefined, empty: string) => (
    <div className="flex min-w-0 items-center gap-2">
      <span className="w-20 shrink-0 text-muted-foreground">{t}</span>
      <OneLine text={v ?? empty} className={cn("flex-1", v === undefined ? "text-muted-foreground" : "font-medium")} />
      {canWrite && (
        <Button variant="link" size="sm" className="h-auto px-0">
          Đổi
        </Button>
      )}
    </div>
  );
  return (
    <Section title="Phụ trách, nguồn">
      <div className="flex min-w-0 flex-col gap-2 text-sm">
        {line("Phụ trách", r.owner, "Chưa giao ai")}
        {line("Nguồn", r.source, "Chưa có")}
      </div>
    </Section>
  );
}

const EVENTS: [string, string, string, string?][] = [
  [
    "14:05 · 19/12",
    "Ghi chú nội bộ",
    "Hồ Thị Lan",
    "Khách hẹn chuyển khoản phần còn lại trước 17h, nhắc lại nếu chưa thấy.",
  ],
  ["14:03 · 19/12", "Sửa đơn", "Hồ Thị Lan", "Địa chỉ giao: đã đổi"],
  ["14:02 · 19/12", "Tạo đơn → Mới", "Hồ Thị Lan"],
];

function Activity({ r, onDirty }: { r: Row; onDirty: (d: boolean) => void }) {
  const [note, setNote] = useState("");
  const [only, setOnly] = useState("all");
  const list = only === "note" ? EVENTS.filter((e) => e[1] === "Ghi chú nội bộ") : EVENTS;
  return (
    <Section
      title="Hoạt động"
      aside={
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={only}
          onValueChange={(v) => {
            if (v !== "") setOnly(v);
          }}
          aria-label="Lọc hoạt động"
        >
          <ToggleGroupItem value="all">Tất cả</ToggleGroupItem>
          <ToggleGroupItem value="note">Ghi chú 1</ToggleGroupItem>
        </ToggleGroup>
      }
    >
      <div className="flex min-w-0 flex-col gap-3">
        <Label htmlFor={`ghi-chu-${r.id}`} className="sr-only">
          Thêm ghi chú
        </Label>
        <Textarea
          id={`ghi-chu-${r.id}`}
          value={note}
          rows={2}
          maxLength={2000}
          placeholder="Thêm ghi chú nội bộ (không gửi hãng)…"
          onChange={(e) => {
            setNote(e.target.value);
            onDirty(e.target.value !== "");
          }}
        />
        {note !== "" && (
          <Button size="sm" className="self-end">
            Thêm ghi chú
          </Button>
        )}
        <ol className="flex flex-col gap-3 border-l pl-4">
          {list.map(([at, title, who, text]) => (
            <li key={at + title} className="flex min-w-0 flex-col gap-0.5 text-sm">
              <span className="text-xs text-muted-foreground tabular-nums">{at}</span>
              <span>
                <span className="font-medium">{title}</span>
                <span className="text-muted-foreground"> · {who}</span>
              </span>
              {text !== undefined && <LongText text={text} className="text-muted-foreground" />}
            </li>
          ))}
        </ol>
      </div>
    </Section>
  );
}
