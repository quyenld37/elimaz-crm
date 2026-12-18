// Màn mẫu "Danh sách đơn hàng" (Task 715): lọc, tab trạng thái có số, bảng (máy tính) → thẻ (điện thoại), chọn
// nhiều + thao tác hàng loạt, phân trang. Hướng C là danh sách trái + chi tiết đơn phải.
import { useState } from "react";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Download,
  ListFilter,
  MapPin,
  MoreHorizontal,
  Phone,
  Plus,
  Printer,
  Search,
  Truck,
  X,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  ORDER_STATUSES,
  ORDER_TOTAL,
  PAID_LABEL,
  count,
  makeOrders,
  statusOf,
  type Huong,
  type Order,
  type TrangThai,
} from "./data";
import { ListDetail, RowOpen, useOpenRow } from "./ListDetail";
import { EmptyBlock, ErrorBlock, Money, Status } from "./parts";

const ORDERS = makeOrders(25);
const PRESELECT = new Set([ORDERS[1]?.code, ORDERS[2]?.code, ORDERS[4]?.code].filter((c) => c !== undefined));

/** Số đơn trong lựa chọn còn "Chờ xác nhận": chỉ chúng xác nhận được; đơn khác bị bỏ qua, nói rõ trên nút. */
function eligible(sel: Set<string>): number {
  return ORDERS.filter((o) => sel.has(o.code) && o.status === "cho").length;
}

function useSelection(tt: TrangThai) {
  const [sel, setSel] = useState<Set<string>>(() => (tt === "thuong" ? new Set(PRESELECT) : new Set()));
  const toggle = (code: string) => {
    setSel((s) => {
      const n = new Set(s);
      if (n.has(code)) n.delete(code);
      else n.add(code);
      return n;
    });
  };
  return {
    sel,
    toggle,
    clear: () => {
      setSel(new Set());
    },
  };
}

function StatusTabs({ huong, value, known }: { huong: Huong; value: string; known: boolean }) {
  const all = [{ key: "all", label: "Tất cả", count: ORDER_TOTAL }, ...ORDER_STATUSES];
  return (
    <div className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0">
      <Tabs value={value}>
        <TabsList variant={huong === "b" ? "default" : "line"} className={cn(huong === "b" && "h-10")}>
          {all.map((s) => (
            <TabsTrigger key={s.key} value={s.key} className={cn("gap-1.5 px-2.5", huong === "a" && "text-small")}>
              {s.label}
              <span
                className={cn(
                  "font-mono text-xs tabular-nums",
                  s.key === value ? "text-primary" : "text-muted-foreground",
                )}
              >
                {known ? count(s.count) : "–"}
              </span>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );
}

function Filters({ huong, filtered }: { huong: Huong; filtered: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <InputGroup className={cn("h-ctl w-full md:w-80", huong === "b" && "bg-background")}>
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            placeholder="Mã đơn, tên khách, SĐT, mã vận đơn"
            defaultValue={filtered ? "váy nhung" : ""}
          />
        </InputGroup>
        <div className="hidden items-center gap-2 md:flex">
          <Select defaultValue={filtered ? "tiktok" : "all"}>
            <SelectTrigger className="h-ctl! w-40 bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Mọi kênh</SelectItem>
              <SelectItem value="tiktok">TikTok Shop</SelectItem>
            </SelectContent>
          </Select>
          <Select defaultValue="all">
            <SelectTrigger className="h-ctl! w-52 bg-background">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Mọi cách thanh toán</SelectItem>
            </SelectContent>
          </Select>
          <Button variant="outline" className="h-ctl bg-background">
            <CalendarDays />
            {filtered ? "01/12 – 18/12" : "30 ngày qua"}
          </Button>
          <Button variant="ghost" className="h-ctl">
            <ListFilter />
            Thêm lọc
          </Button>
        </div>
        <Button variant="outline" className="h-ctl bg-background md:hidden" aria-label="Lọc">
          <ListFilter />
          Lọc{filtered ? " · 2" : ""}
        </Button>
      </div>
      {filtered && (
        <div className="flex flex-wrap items-center gap-1.5">
          {["Kênh: TikTok Shop", "Ngày: 01/12 – 18/12"].map((t) => (
            <Badge key={t} variant="secondary" className="h-6 gap-1 pr-1">
              {t}
              <X className="size-3" />
            </Badge>
          ))}
          <Button variant="link" size="sm" className="h-6 px-1">
            Xóa bộ lọc
          </Button>
        </div>
      )}
    </div>
  );
}

function BulkBar({ huong, sel, onClear }: { huong: Huong; sel: Set<string>; onClear: () => void }) {
  const n = sel.size;
  const ok = eligible(sel);
  if (n === 0) return null;
  return (
    <div
      className={cn(
        "flex items-center gap-2 border bg-primary-soft px-3 text-sm",
        huong === "b" ? "h-12 rounded-xl" : "h-10 rounded-md",
        "max-md:fixed max-md:inset-x-3 max-md:bottom-18 max-md:z-30 max-md:shadow-lg",
      )}
    >
      <span className="font-medium">Đã chọn {n} đơn</span>
      <Button variant="link" size="sm" className="hidden h-6 px-1 md:inline-flex">
        Chọn cả 37 đơn chờ xác nhận
      </Button>
      <div className="ml-auto flex items-center gap-1.5">
        {ok < n && (
          <span className="hidden text-xs text-muted-foreground lg:inline">
            {n - ok} đơn không còn chờ xác nhận, sẽ bỏ qua
          </span>
        )}
        <Button size="sm" disabled={ok === 0}>
          Xác nhận {ok} đơn
        </Button>
        <Button size="sm" variant="outline" className="hidden bg-background md:inline-flex">
          <Printer />
          In phiếu giao
        </Button>
        <Button size="sm" variant="outline" className="hidden bg-background md:inline-flex">
          <Truck />
          Gán vận chuyển
        </Button>
        <Button size="sm" variant="ghost" aria-label="Thêm thao tác">
          <MoreHorizontal />
        </Button>
        <Button size="sm" variant="ghost" aria-label="Bỏ chọn" onClick={onClear}>
          <X />
        </Button>
      </div>
    </div>
  );
}

function Items({ o }: { o: Order }) {
  return (
    <span className="flex min-w-0 items-baseline gap-1">
      <span className="truncate">{o.firstItem}</span>
      {o.moreItems > 0 && <span className="shrink-0 text-muted-foreground">+{o.moreItems}</span>}
    </span>
  );
}

function OrderTable({
  huong,
  tt,
  sel,
  toggle,
}: {
  huong: Huong;
  tt: TrangThai;
  sel: Set<string>;
  toggle: (c: string) => void;
}) {
  const row = "h-row";
  const cell = huong === "a" ? "py-0 text-small" : "py-0";
  return (
    <div
      className={cn(
        "hidden md:block",
        huong === "b" ? "overflow-hidden rounded-xl border bg-card" : "border-y",
        // C: bảng cuộn bên trong khung màn, đầu cột dính (chủ shop 18/12, Task 716).
        huong === "c" && "min-h-0 overflow-auto bg-card md:shrink! [&>[data-slot=table-container]]:overflow-visible",
      )}
    >
      <Table className="table-fixed">
        <TableHeader
          className={cn(huong === "a" ? "bg-muted/60" : huong === "c" ? "sticky top-0 z-10 bg-card" : "bg-muted/50")}
        >
          {/* C: đầu bảng thấp 36px, nền xám trên thân bảng trắng, chữ 13px xám để khác dòng dữ liệu (chủ shop 18/12, Task 716). */}
          <TableRow
            className={cn(
              huong === "c"
                ? "h-9 bg-secondary hover:bg-transparent *:text-small *:text-muted-foreground"
                : cn(row, "hover:bg-transparent"),
            )}
          >
            <TableHead className="w-10 pl-3">
              <Checkbox aria-label="Chọn trang này" checked={sel.size > 0 ? "indeterminate" : false} />
            </TableHead>
            <TableHead className={cn("w-32", huong === "a" && "text-xs text-muted-foreground")}>Mã đơn</TableHead>
            <TableHead className={cn("w-56", huong === "a" && "text-xs text-muted-foreground")}>Khách</TableHead>
            <TableHead className={cn(huong === "a" && "text-xs text-muted-foreground")}>Sản phẩm</TableHead>
            <TableHead className={cn("w-28", huong === "a" && "text-xs text-muted-foreground")}>Kênh</TableHead>
            <TableHead className={cn("w-36 text-right", huong === "a" && "text-xs text-muted-foreground")}>
              Tổng tiền
            </TableHead>
            <TableHead className={cn("w-36", huong === "a" && "text-xs text-muted-foreground")}>Trạng thái</TableHead>
            <TableHead className={cn("w-32", huong === "a" && "text-xs text-muted-foreground")}>Thời gian</TableHead>
            <TableHead className="w-10" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {tt === "tai" &&
            Array.from({ length: 10 }, (_, i) => (
              <TableRow key={i} className={row}>
                {[4, 24, 40, 70, 20, 24, 24, 20, 4].map((w, j) => (
                  <TableCell key={j} className={cell}>
                    <Skeleton className={cn("h-3.5", w === 4 ? "w-4" : w < 25 ? "w-16" : w < 45 ? "w-28" : "w-full")} />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          {tt === "thuong" &&
            ORDERS.map((o) => {
              const s = statusOf(o.status);
              const on = sel.has(o.code);
              return (
                <RowOpen key={o.code} id={o.code}>
                  <TableRow data-state={on ? "selected" : undefined} className={row}>
                    <TableCell className={cn(cell, "pl-3")}>
                      <Checkbox
                        checked={on}
                        onCheckedChange={() => {
                          toggle(o.code);
                        }}
                        aria-label={`Chọn ${o.code}`}
                      />
                    </TableCell>
                    <TableCell className={cn(cell, "font-mono text-primary")}>
                      <a href="#" className="hover:underline">
                        {o.code}
                      </a>
                    </TableCell>
                    <TableCell className={cn(cell, "truncate")}>
                      {huong === "a" ? (
                        <span className="truncate">{o.customer}</span>
                      ) : (
                        <div className="flex min-w-0 flex-col leading-tight">
                          <span className="truncate font-medium">{o.customer}</span>
                        </div>
                      )}
                    </TableCell>
                    <TableCell className={cell}>
                      <Items o={o} />
                    </TableCell>
                    <TableCell className={cn(cell, "truncate text-muted-foreground")}>{o.channel}</TableCell>
                    <TableCell className={cn(cell, "text-right")}>
                      <div className="flex flex-col items-end leading-tight">
                        <Money value={o.total} className={cn(huong !== "a" && "font-medium")} />
                        {huong !== "a" && <span className="text-2xs text-muted-foreground">{PAID_LABEL[o.paid]}</span>}
                      </div>
                    </TableCell>
                    <TableCell className={cell}>
                      <Status huong={huong} tone={s.tone}>
                        {s.label}
                      </Status>
                    </TableCell>
                    <TableCell className={cn(cell, "truncate text-muted-foreground tabular-nums")}>{o.time}</TableCell>
                    <TableCell className={cn(cell, "pr-2")}>
                      <Button variant="ghost" size="icon-sm" aria-label={`Thao tác ${o.code}`}>
                        <MoreHorizontal />
                      </Button>
                    </TableCell>
                  </TableRow>
                </RowOpen>
              );
            })}
        </TableBody>
      </Table>
    </div>
  );
}

function OrderCards({
  huong,
  tt,
  sel,
  toggle,
}: {
  huong: Huong;
  tt: TrangThai;
  sel: Set<string>;
  toggle: (c: string) => void;
}) {
  const list = ORDERS.slice(0, 8);
  if (tt === "tai") {
    return (
      <div className="flex flex-col gap-2 md:hidden">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className={cn(huong === "b" ? "h-32 rounded-xl" : "h-20")} />
        ))}
      </div>
    );
  }
  if (tt !== "thuong") return null;
  if (huong === "a") {
    // A: dòng gọn có kẻ, như sổ — không có thẻ.
    return (
      <div className="-mx-4 divide-y border-y bg-background md:hidden">
        {list.map((o) => {
          const s = statusOf(o.status);
          const on = sel.has(o.code);
          return (
            <div key={o.code} className={cn("flex gap-3 px-4 py-2.5", on && "bg-primary-soft")}>
              <Checkbox
                className="mt-0.5"
                checked={on}
                onCheckedChange={() => {
                  toggle(o.code);
                }}
                aria-label={`Chọn ${o.code}`}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5 text-small">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-primary">{o.code}</span>
                  <span className="ml-auto text-xs text-muted-foreground">{o.time}</span>
                </div>
                <div className="truncate font-medium">{o.customer}</div>
                <div className="flex text-muted-foreground">
                  <Items o={o} />
                </div>
                <div className="flex items-center gap-2">
                  <Status huong={huong} tone={s.tone}>
                    {s.label}
                  </Status>
                  <Money value={o.total} className="ml-auto font-medium" />
                </div>
              </div>
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-2.5 md:hidden">
      {list.map((o) => {
        const s = statusOf(o.status);
        const on = sel.has(o.code);
        return (
          <RowOpen key={o.code} id={o.code}>
            <Card
              className={cn(
                "gap-2 py-3",
                huong === "b" ? "rounded-xl shadow-xs" : "rounded-lg shadow-none",
                on && "ring-2 ring-primary",
              )}
            >
              <CardContent className="flex flex-col gap-2 px-3.5">
                <div className="flex items-center gap-2">
                  <Checkbox
                    checked={on}
                    onCheckedChange={() => {
                      toggle(o.code);
                    }}
                    aria-label={`Chọn ${o.code}`}
                  />
                  <span className="font-mono text-small text-muted-foreground">{o.code}</span>
                  <span className="ml-auto">
                    <Status huong={huong} tone={s.tone}>
                      {s.label}
                    </Status>
                  </span>
                </div>
                <div className="line-clamp-2 font-semibold break-words">{o.customer}</div>
                <div className="flex text-sm text-muted-foreground">
                  <Items o={o} />
                </div>
                <Separator />
                <div className="flex items-end gap-2 text-xs text-muted-foreground">
                  <div className="flex flex-col">
                    <span>{o.channel}</span>
                    <span>{o.time}</span>
                  </div>
                  <div className="ml-auto flex flex-col items-end">
                    <Money value={o.total} className="text-base font-semibold text-foreground" />
                    <span>{PAID_LABEL[o.paid]}</span>
                  </div>
                </div>
              </CardContent>
            </Card>
          </RowOpen>
        );
      })}
    </div>
  );
}

function Pager({ huong }: { huong: Huong }) {
  return (
    <div className="flex items-center gap-3 text-sm text-muted-foreground">
      <span className="hidden md:inline">
        1–25 / <span className="font-mono tabular-nums">{count(ORDER_TOTAL)}</span> đơn
      </span>
      <span className="md:hidden">Đang xem 8 / {count(ORDER_TOTAL)} đơn</span>
      <div className="ml-auto hidden items-center gap-2 md:flex">
        <Select defaultValue="25">
          <SelectTrigger size="sm" className="w-28 bg-background">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="25">25 / trang</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" size="icon-sm" disabled aria-label="Trang trước">
          <ChevronLeft />
        </Button>
        <span className="font-mono tabular-nums">1 / 52</span>
        <Button variant="outline" size="icon-sm" aria-label="Trang sau">
          <ChevronRight />
        </Button>
      </div>
      <Button variant="outline" className={cn("ml-auto md:hidden", huong === "b" ? "h-10" : "h-9")}>
        Xem thêm 25 đơn
      </Button>
    </div>
  );
}

function Body({
  huong,
  tt,
  sel,
  toggle,
}: {
  huong: Huong;
  tt: TrangThai;
  sel: Set<string>;
  toggle: (c: string) => void;
}) {
  if (tt === "loi") return <ErrorBlock what="danh sách đơn" />;
  if (tt === "rong") {
    return (
      <div className={cn(huong === "b" ? "rounded-xl border bg-card" : "border-y")}>
        <EmptyBlock
          title="Không có đơn nào khớp bộ lọc"
          text="Không có đơn TikTok Shop chứa “váy nhung” từ 01/12 đến 18/12."
          action={<Button variant="outline">Xóa bộ lọc</Button>}
        />
      </div>
    );
  }
  return (
    <>
      <OrderTable huong={huong} tt={tt} sel={sel} toggle={toggle} />
      <OrderCards huong={huong} tt={tt} sel={sel} toggle={toggle} />
    </>
  );
}

function Header({ huong, tt }: { huong: Huong; tt: TrangThai }) {
  return (
    <div className="flex items-center gap-2">
      <div className="min-w-0 flex-1">
        <h1 className={cn("font-semibold max-md:sr-only", huong === "a" ? "text-lg" : "text-2xl")}>Đơn hàng</h1>
        {huong === "b" && tt === "thuong" && (
          <p className="hidden text-sm text-muted-foreground md:block">
            37 đơn chờ xác nhận, 4 đơn giao lỗi cần gọi lại khách.
          </p>
        )}
      </div>
      <Button variant="outline" className="hidden h-ctl bg-background md:inline-flex">
        <Download />
        Xuất Excel
      </Button>
      <Button className="h-ctl">
        <Plus />
        Tạo đơn
      </Button>
    </div>
  );
}

// ---- Hướng C: danh sách trái + chi tiết phải.

function ListItem({ o, on, toggle }: { o: Order; on: boolean; toggle: () => void }) {
  const s = statusOf(o.status);
  return (
    <div className={cn("group flex gap-2.5 px-3 py-2.5 text-sm", on && "bg-muted/60")}>
      <Checkbox className="mt-0.5" checked={on} onCheckedChange={toggle} aria-label={`Chọn ${o.code}`} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex items-center gap-2">
          <span className="truncate font-medium">{o.customer}</span>
          <Money value={o.total} className="ml-auto font-medium" />
        </div>
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="shrink-0 font-mono whitespace-nowrap">{o.code}</span>
          <span>·</span>
          <span className="truncate">{o.time}</span>
          <span className="ml-auto">
            <Status huong="c" tone={s.tone}>
              {s.label}
            </Status>
          </span>
        </div>
      </div>
    </div>
  );
}

function OrderDetail({ o }: { o: Order }) {
  const s = statusOf(o.status);
  const lines = [
    { name: o.firstItem, opt: "Be sữa · M", qty: 1, price: 689_000 },
    { name: "Áo sơ mi lụa", opt: "Trắng · S", qty: 2, price: 420_000 },
    { name: "Chân váy xếp ly dáng dài lưng cao có lót trong chống xuyên thấu", opt: "Đen · M", qty: 1, price: 455_000 },
  ];
  return (
    <div className="flex flex-col gap-4 p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-mono text-lg font-semibold">{o.code}</h2>
        <Status huong="c" tone={s.tone}>
          {s.label}
        </Status>
        <span className="text-sm text-muted-foreground">
          {o.channel} · {o.time}
        </span>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" className="h-ctl">
            <Printer />
            In
          </Button>
          <Button className="h-ctl">Xác nhận đơn</Button>
          <Button variant="ghost" size="icon" className="size-ctl" aria-label="Thêm thao tác">
            <MoreHorizontal />
          </Button>
        </div>
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_300px]">
        <Card className="gap-0 py-0 shadow-none">
          <CardHeader className="border-b py-3">
            <CardTitle className="text-sm">Sản phẩm (4)</CardTitle>
          </CardHeader>
          <CardContent className="px-0">
            {lines.map((l) => (
              <div key={l.name} className="flex gap-3 border-b px-4 py-3 text-sm last:border-0">
                <div className="size-11 shrink-0 rounded-md bg-muted" />
                <div className="min-w-0 flex-1">
                  <div className="line-clamp-2 break-words">{l.name}</div>
                  <div className="text-xs text-muted-foreground">{l.opt}</div>
                </div>
                <div className="text-right text-muted-foreground tabular-nums">× {l.qty}</div>
                <Money value={l.price * l.qty} className="w-28 text-right" />
              </div>
            ))}
            <div className="flex flex-col gap-1 bg-muted/50 px-4 py-3 text-sm">
              <div className="flex">
                <span className="flex-1 text-muted-foreground">Tạm tính</span>
                <Money value={1_984_000} />
              </div>
              <div className="flex">
                <span className="flex-1 text-muted-foreground">Phí giao (GHN)</span>
                <Money value={30_000} />
              </div>
              <div className="flex">
                <span className="flex-1 text-muted-foreground">Voucher TET2025</span>
                <Money value={-100_000} />
              </div>
              <div className="flex pt-1 font-semibold">
                <span className="flex-1">Khách trả (COD)</span>
                <Money value={1_914_000} />
              </div>
            </div>
          </CardContent>
        </Card>
        <div className="flex flex-col gap-4">
          <Card className="gap-2 py-4 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="text-sm">Khách</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-1.5 px-4 text-sm">
              <a href="#" className="font-medium break-words text-primary hover:underline">
                {o.customer}
              </a>
              <span className="flex items-center gap-2 text-muted-foreground">
                <Phone className="size-3.5" />
                {o.phone}
              </span>
              <span className="flex gap-2 text-muted-foreground">
                <MapPin className="mt-0.5 size-3.5 shrink-0" />
                Kiot 14–15 chợ Hàn, 119 Trần Phú, Hải Châu, Đà Nẵng
              </span>
              {o.note !== undefined && (
                <span className="rounded-md bg-st-amber-bg px-2 py-1 text-st-amber-fg">{o.note}</span>
              )}
            </CardContent>
          </Card>
          <Card className="gap-2 py-4 shadow-none">
            <CardHeader className="px-4">
              <CardTitle className="text-sm">Lịch sử</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-2 px-4 text-xs">
              {[
                "14:02 · Khách đặt trên website",
                "14:03 · Hệ thống giữ hàng kho Q.1",
                "14:10 · Lan gọi xác nhận: chưa nghe máy",
              ].map((t) => (
                <div key={t} className="flex gap-2">
                  <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" />
                  {t}
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

/** C: khung danh sách – chi tiết. Bảng rộng như A/B; bấm một đơn thì bảng thu sang trái, chi tiết đơn mở bên phải. */
function OrdersDesk({ tt, mo }: { tt: TrangThai; mo: boolean }) {
  const { sel, toggle, clear } = useSelection(tt);
  const [openId, setOpen] = useOpenRow(mo && tt === "thuong" ? (ORDERS[0]?.code ?? null) : null);
  return (
    <ListDetail
      rows={ORDERS}
      rowId={(o) => o.code}
      openId={openId}
      onOpen={setOpen}
      noun="Đơn"
      wide={
        <>
          <Header huong="c" tt={tt} />
          <StatusTabs huong="c" value="all" known={tt === "thuong" || tt === "rong"} />
          <Filters huong="c" filtered={tt === "rong"} />
          {tt === "thuong" && <BulkBar huong="c" sel={sel} onClear={clear} />}
          <Body huong="c" tt={tt} sel={sel} toggle={toggle} />
          {tt === "thuong" && <Pager huong="c" />}
        </>
      }
      compactHead={
        <>
          <div className="flex flex-col gap-2 border-b p-3">
            <div className="flex items-center gap-2">
              <h1 className="flex-1 text-lg font-semibold max-md:sr-only">Đơn hàng</h1>
              <Button size="sm">
                <Plus />
                Tạo đơn
              </Button>
            </div>
            <InputGroup className="h-ctl">
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupInput placeholder="Mã đơn, khách, SĐT" />
            </InputGroup>
            <div className="flex items-center gap-2">
              <Select defaultValue="all">
                <SelectTrigger size="sm" className="flex-1">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Tất cả · {count(ORDER_TOTAL)}</SelectItem>
                  {ORDER_STATUSES.map((s) => (
                    <SelectItem key={s.key} value={s.key}>
                      {s.label} · {count(s.count)}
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
            <div className="flex items-center gap-2 border-b bg-primary-soft px-3 py-2 text-sm">
              <span className="font-medium">Đã chọn {sel.size} đơn</span>
              <Button size="xs" className="ml-auto" disabled={eligible(sel) === 0}>
                Xác nhận {eligible(sel)} đơn
              </Button>
              <Button size="icon-xs" variant="ghost" aria-label="Bỏ chọn" onClick={clear}>
                <X />
              </Button>
            </div>
          )}
        </>
      }
      compactRow={(o) => (
        <ListItem
          o={o}
          on={sel.has(o.code)}
          toggle={() => {
            toggle(o.code);
          }}
        />
      )}
      detail={(o) => <OrderDetail o={o} />}
    />
  );
}

export function OrdersScreen({ huong, tt, mo = false }: { huong: Huong; tt: TrangThai; mo?: boolean }) {
  const { sel, toggle, clear } = useSelection(tt);
  if (huong === "c") return <OrdersDesk tt={tt} mo={mo} />;
  return (
    <div
      className={cn("mx-auto flex flex-col", huong === "a" ? "gap-3 p-4 md:px-6" : "max-w-screen-2xl gap-4 p-4 md:p-8")}
    >
      <Header huong={huong} tt={tt} />
      <StatusTabs huong={huong} value="all" known={tt === "thuong" || tt === "rong"} />
      <Filters huong={huong} filtered={tt === "rong"} />
      {tt === "thuong" && <BulkBar huong={huong} sel={sel} onClear={clear} />}
      <Body huong={huong} tt={tt} sel={sel} toggle={toggle} />
      {tt === "thuong" && <Pager huong={huong} />}
    </div>
  );
}
