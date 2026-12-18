// Màn mẫu "Hồ sơ khách hàng" (Task 715): đầu hồ sơ (tên rất dài, nhãn), số liệu, đơn gần đây, địa chỉ, ghi chú,
// hoạt động. A hai cột gọn, B thẻ hồ sơ trái + thẻ nội dung phải, C danh sách khách trái + hồ sơ phải.
import { Mail, MapPin, MessageCircle, MoreHorizontal, Phone, Plus, Search, UserRound } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import { CUSTOMER, makeOrders, statusOf, type Huong, type TrangThai } from "./data";
import { ListDetail, RowOpen, useOpenRow } from "./ListDetail";
import { ErrorBlock, Money, OrderStatus, Status } from "./parts";

const RECENT = makeOrders(8);
const C = CUSTOMER;

function Actions({ huong }: { huong: Huong }) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button className="h-ctl">
        <Plus />
        Tạo đơn
      </Button>
      <Button variant="outline" className="h-ctl bg-background">
        <MessageCircle />
        Nhắn Zalo
      </Button>
      <Button
        variant="ghost"
        size="icon"
        className={cn("size-ctl", huong === "b" && "hidden")}
        aria-label="Thêm thao tác"
      >
        <MoreHorizontal />
      </Button>
    </div>
  );
}

function Tags() {
  return (
    <div className="flex flex-wrap gap-1.5">
      {C.tags.map((t, i) => (
        <Badge key={t} variant={i === 1 ? "default" : "secondary"}>
          {t}
        </Badge>
      ))}
    </div>
  );
}

function Stats({ huong }: { huong: Huong }) {
  if (huong === "b") {
    return (
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        {C.stats.map((s) => (
          <Card key={s.label} className="gap-1 rounded-xl py-4 shadow-xs">
            <CardContent className="flex flex-col gap-1 px-4">
              <span className="text-sm text-muted-foreground">{s.label}</span>
              <span className={cn("text-xl font-semibold tabular-nums", s.warn && "text-st-orange-fg")}>{s.value}</span>
              <span className="text-xs text-muted-foreground">{s.hint}</span>
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-2 border-y bg-background md:grid-cols-4 md:divide-x md:rounded-md md:border">
      {C.stats.map((s) => (
        <div
          key={s.label}
          className="flex flex-col gap-0.5 px-4 py-2.5 max-md:odd:border-r max-md:[&:nth-child(-n+2)]:border-b"
        >
          <span className="text-xs text-muted-foreground">{s.label}</span>
          <span className={cn("font-mono text-base font-medium tabular-nums", s.warn && "text-st-orange-fg")}>
            {s.value}
          </span>
          <span className="text-2xs text-muted-foreground">{s.hint}</span>
        </div>
      ))}
    </div>
  );
}

function OrdersTable({ huong }: { huong: Huong }) {
  return (
    <>
      <div className="hidden md:block">
        <Table className="table-fixed">
          <TableHeader>
            <TableRow className="h-row hover:bg-transparent">
              <TableHead className="w-32">Mã đơn</TableHead>
              <TableHead>Sản phẩm</TableHead>
              <TableHead className="w-36 text-right">Tổng</TableHead>
              <TableHead className="w-36">Trạng thái</TableHead>
              <TableHead className="w-36">Ngày</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {RECENT.map((o) => {
              const s = statusOf(o.status);
              return (
                <TableRow key={o.code} className={cn("h-row", huong === "a" && "text-small")}>
                  <TableCell className="py-0 font-mono text-primary">{o.code}</TableCell>
                  <TableCell className="truncate py-0">
                    {o.firstItem}
                    {o.moreItems > 0 && <span className="text-muted-foreground"> +{o.moreItems}</span>}
                  </TableCell>
                  <TableCell className="py-0 text-right">
                    <Money value={o.total} />
                  </TableCell>
                  <TableCell className="py-0">
                    <Status huong={huong} tone={s.tone}>
                      {s.label}
                    </Status>
                  </TableCell>
                  <TableCell className="truncate py-0 text-muted-foreground">{o.time}</TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <div className="divide-y md:hidden">
        {RECENT.slice(0, 5).map((o) => {
          return (
            <div key={o.code} className="flex flex-col gap-1 py-2.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-primary">{o.code}</span>
                <OrderStatus huong={huong} status={o.status} />
              </div>
              <div className="flex gap-2 text-muted-foreground">
                <span className="truncate">{o.firstItem}</span>
                <Money value={o.total} className="ml-auto text-foreground" />
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

function Contact() {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-2 text-sm">
      <dt className="text-muted-foreground">
        <Phone className="size-4" />
      </dt>
      <dd>{C.phone}</dd>
      <dt className="text-muted-foreground">
        <Mail className="size-4" />
      </dt>
      <dd className="break-all">{C.email}</dd>
      <dt className="text-muted-foreground">
        <UserRound className="size-4" />
      </dt>
      <dd>
        {C.group}
        <div className="text-xs text-muted-foreground">Phụ trách: {C.owner}</div>
      </dd>
    </dl>
  );
}

function Addresses() {
  return (
    <div className="flex flex-col gap-3">
      {C.addresses.map((a) => (
        <div key={a.label} className="flex gap-2 text-sm">
          <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <div>
            <div className="text-xs font-medium text-muted-foreground">{a.label}</div>
            <div>{a.line}</div>
          </div>
        </div>
      ))}
    </div>
  );
}

const TL: Record<string, string> = {
  blue: "bg-st-blue-fg",
  violet: "bg-st-violet-fg",
  green: "bg-st-green-fg",
  orange: "bg-st-orange-fg",
};

function Activity() {
  return (
    <ol className="flex flex-col gap-3">
      {C.activity.map((a) => (
        <li key={a.when} className="flex gap-3 text-sm">
          <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", TL[a.tone])} />
          <div>
            <div>{a.text}</div>
            <div className="text-xs text-muted-foreground">{a.when}</div>
          </div>
        </li>
      ))}
    </ol>
  );
}

function Notes() {
  return (
    <div className="flex flex-col gap-3">
      {C.notes.map((n) => (
        <div key={n.when} className="rounded-md bg-st-amber-bg/60 p-3 text-sm">
          <div>{n.text}</div>
          <div className="mt-1 text-xs text-muted-foreground">
            {n.who} · {n.when}
          </div>
        </div>
      ))}
    </div>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <div className="flex items-center gap-3">
        <Skeleton className="size-12 rounded-full" />
        <div className="flex flex-1 flex-col gap-2">
          <Skeleton className="h-5 w-2/3 max-w-96" />
          <Skeleton className="h-3.5 w-40" />
        </div>
      </div>
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-72 w-full" />
    </div>
  );
}

function ProfileTabs({ huong }: { huong: Huong }) {
  return (
    <Tabs defaultValue="don" className="min-w-0">
      <TabsList variant="line">
        <TabsTrigger value="don">
          Đơn hàng <span className="font-mono text-xs text-muted-foreground">137</span>
        </TabsTrigger>
        <TabsTrigger value="hd">Hoạt động</TabsTrigger>
        <TabsTrigger value="gc">
          Ghi chú <span className="font-mono text-xs text-muted-foreground">2</span>
        </TabsTrigger>
        <TabsTrigger value="dc" className="xl:hidden">
          Địa chỉ
        </TabsTrigger>
      </TabsList>
      <TabsContent value="don" className="pt-2">
        <OrdersTable huong={huong} />
      </TabsContent>
    </Tabs>
  );
}

/** A · Sổ cái: đầu hồ sơ một dải, số liệu kẻ ô, bảng đơn + cột phải thông tin. */
function LedgerProfile({ huong }: { huong: Huong }) {
  return (
    <div className="flex flex-col gap-4 p-4 md:px-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-start">
        <Avatar className="size-10">
          <AvatarFallback>{C.initials}</AvatarFallback>
        </Avatar>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold break-words">{C.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-small text-muted-foreground">
            <span className="font-mono">{C.code}</span>·<span>Khách từ {C.since}</span>
            <Tags />
          </div>
        </div>
        <Actions huong={huong} />
      </div>
      <Stats huong={huong} />
      <div className="grid gap-6 xl:grid-cols-[1fr_320px]">
        <ProfileTabs huong={huong} />
        <aside className="flex flex-col gap-5 xl:border-l xl:pl-6">
          <section className="flex flex-col gap-2">
            <h2 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Liên hệ</h2>
            <Contact />
          </section>
          <Separator />
          <section className="flex flex-col gap-2">
            <h2 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Địa chỉ (3)</h2>
            <Addresses />
          </section>
          <Separator />
          <section className="flex flex-col gap-2">
            <h2 className="text-xs font-medium tracking-wider text-muted-foreground uppercase">Ghi chú</h2>
            <Notes />
          </section>
        </aside>
      </div>
    </div>
  );
}

/** B · Cửa hàng ấm: thẻ hồ sơ trái, thẻ nội dung phải. */
function WarmProfile({ huong }: { huong: Huong }) {
  return (
    <div className="mx-auto grid max-w-screen-2xl gap-4 p-4 md:p-8 lg:grid-cols-[340px_1fr]">
      <Card className="h-fit gap-4 rounded-xl py-5 shadow-xs lg:sticky lg:top-20">
        <CardContent className="flex flex-col gap-4 px-5">
          <Avatar className="size-16">
            <AvatarFallback className="bg-primary-soft text-lg font-semibold text-primary">{C.initials}</AvatarFallback>
          </Avatar>
          <div>
            <h1 className="text-xl font-semibold break-words">{C.name}</h1>
            <div className="mt-1 text-sm text-muted-foreground">
              {C.code} · Khách từ {C.since}
            </div>
          </div>
          <Tags />
          <Actions huong={huong} />
          <Separator />
          <Contact />
          <Separator />
          <Addresses />
        </CardContent>
      </Card>
      <div className="flex min-w-0 flex-col gap-4">
        <Stats huong={huong} />
        <Card className="gap-2 rounded-xl py-4 shadow-xs">
          <CardHeader className="px-5">
            <CardTitle>Đơn gần đây</CardTitle>
            <CardAction>
              <Button variant="link" className="h-auto p-0">
                Xem cả 137 đơn
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="px-5">
            <OrdersTable huong={huong} />
          </CardContent>
        </Card>
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="gap-3 rounded-xl py-4 shadow-xs">
            <CardHeader className="px-5">
              <CardTitle>Ghi chú</CardTitle>
              <CardAction>
                <Button variant="outline" size="sm">
                  <Plus />
                  Thêm
                </Button>
              </CardAction>
            </CardHeader>
            <CardContent className="px-5">
              <Notes />
            </CardContent>
          </Card>
          <Card className="gap-3 rounded-xl py-4 shadow-xs">
            <CardHeader className="px-5">
              <CardTitle>Hoạt động</CardTitle>
            </CardHeader>
            <CardContent className="px-5">
              <Activity />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}

const PEOPLE = [
  C.name,
  "Nguyễn Thị Phương Thảo",
  "Trần Minh Anh",
  "Phạm Thu Hà",
  "Võ Ngọc Khánh Linh",
  "Đặng Thị Mỹ Duyên",
  "Bùi Quang Huy",
  "Hoàng Yến",
  "Tôn Nữ Hoàng Mai Phương",
  "Ngô Thanh Tâm",
];

const KH = PEOPLE.map((name, i) => ({
  // Dòng đầu là khách mẫu của hồ sơ (CUSTOMER), để bảng và hồ sơ khớp mã, SĐT.
  id: i === 0 ? C.code : `KH-${String(10482 - i * 37)}`,
  name,
  phone: i === 0 ? C.phone : `09${String(12 + i)} ••• ${String(100 + i * 7)}`,
  orders: 137 - i * 13,
  spent: 148_250_000 - i * 9_800_000,
  last:
    ["2 giờ trước", "Hôm qua", "3 ngày trước", "12/12", "05/12", "28/11", "14/11", "02/11", "20/10", "01/09"][i] ?? "",
  tag: i === 0 ? "Khách sỉ" : i === 3 ? "Hay hoàn" : i % 3 === 0 ? "Khách quen" : undefined,
  city: ["Đà Nẵng", "TP.HCM", "Hà Nội", "Huế", "Cần Thơ"][i % 5] ?? "",
}));

/** Bảng khách rộng: trạng thái đầu của trang Khách hàng. */
function CustomerWide() {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold max-md:sr-only">Khách hàng</h1>
        <span className="text-sm text-muted-foreground max-md:hidden">8.214 khách</span>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" className="max-md:hidden">
            Gộp khách trùng
          </Button>
          <Button>
            <Plus />
            Thêm khách
          </Button>
        </div>
      </div>
      <Tabs defaultValue="tat">
        <TabsList className="max-w-full overflow-x-auto">
          <TabsTrigger value="tat">Tất cả · 8.214</TabsTrigger>
          <TabsTrigger value="si">Khách sỉ · 46</TabsTrigger>
          <TabsTrigger value="quen">Mua ≥ 3 lần · 1.902</TabsTrigger>
          <TabsTrigger value="lau">Chưa mua 90 ngày · 3.115</TabsTrigger>
        </TabsList>
      </Tabs>
      <InputGroup className="h-ctl w-full md:w-80">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput placeholder="Tên, SĐT, mã khách" />
      </InputGroup>
      <div className="hidden overflow-hidden rounded-lg border bg-background md:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead>Khách</TableHead>
              <TableHead>SĐT</TableHead>
              <TableHead>Tỉnh</TableHead>
              <TableHead className="text-right">Số đơn</TableHead>
              <TableHead className="text-right">Tổng chi</TableHead>
              <TableHead>Mua gần nhất</TableHead>
              <TableHead>Nhãn</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {KH.map((k) => (
              <RowOpen key={k.id} id={k.id}>
                <TableRow className="h-row">
                  <TableCell className="max-w-96">
                    <div className="flex items-center gap-2.5">
                      <Avatar className="size-7">
                        <AvatarFallback className="text-xs">{k.name.slice(0, 1)}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <div className="truncate font-medium text-primary">{k.name}</div>
                        <div className="text-xs text-muted-foreground">{k.id}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="font-mono text-muted-foreground">{k.phone}</TableCell>
                  <TableCell className="text-muted-foreground">{k.city}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{k.orders}</TableCell>
                  <TableCell className="text-right">
                    <Money value={k.spent} />
                  </TableCell>
                  <TableCell className="text-muted-foreground">{k.last}</TableCell>
                  <TableCell>
                    {k.tag !== undefined && (
                      <Status
                        huong="c"
                        tone={k.tag === "Hay hoàn" ? "orange" : k.tag === "Khách sỉ" ? "violet" : "blue"}
                      >
                        {k.tag}
                      </Status>
                    )}
                  </TableCell>
                </TableRow>
              </RowOpen>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-col gap-2 md:hidden">
        {KH.map((k) => (
          <RowOpen key={k.id} id={k.id}>
            <div className="flex gap-3 rounded-lg border bg-background p-3">
              <Avatar className="size-9">
                <AvatarFallback className="text-xs">{k.name.slice(0, 1)}</AvatarFallback>
              </Avatar>
              <div className="min-w-0 flex-1 text-sm">
                <div className="line-clamp-2 font-medium">{k.name}</div>
                <div className="flex justify-between gap-2 text-xs text-muted-foreground">
                  <span>
                    {k.orders} đơn · {k.last}
                  </span>
                  <Money value={k.spent} className="text-foreground" />
                </div>
              </div>
            </div>
          </RowOpen>
        ))}
      </div>
    </>
  );
}

function ProfileBody({ tt, name, code, phone }: { tt: TrangThai; name: string; code: string; phone: string }) {
  return (
    <>
      {tt === "tai" && <Loading />}
      {tt === "loi" && (
        <div className="p-5">
          <ErrorBlock what="hồ sơ khách" />
        </div>
      )}
      {tt === "thuong" && (
        <div className="flex flex-col gap-4 p-4 md:p-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-start">
            <div className="min-w-0 flex-1">
              <h1 className="text-xl font-semibold break-words">{name}</h1>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                {code} · Khách từ {C.since} · {phone}
              </div>
              <div className="mt-2">
                <Tags />
              </div>
            </div>
            <Actions huong="c" />
          </div>
          <Stats huong="c" />
          <div className="grid gap-4 2xl:grid-cols-[1fr_300px]">
            <Card className="gap-0 py-3 shadow-none">
              <CardContent className="px-4">
                <ProfileTabs huong="c" />
              </CardContent>
            </Card>
            <div className="grid gap-4 xl:grid-cols-2 2xl:grid-cols-1">
              <Card className="gap-3 py-4 shadow-none">
                <CardHeader className="px-4">
                  <CardTitle className="text-sm">Liên hệ và địa chỉ</CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-4 px-4">
                  <Contact />
                  <Separator />
                  <Addresses />
                </CardContent>
              </Card>
              <Card className="gap-3 py-4 shadow-none">
                <CardHeader className="px-4">
                  <CardTitle className="text-sm">Hoạt động</CardTitle>
                </CardHeader>
                <CardContent className="px-4">
                  <Activity />
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** C · khung danh sách – chi tiết: bảng khách rộng → bấm một khách thì bảng thu sang trái, hồ sơ mở bên phải. */
function CustomersDesk({ tt, mo }: { tt: TrangThai; mo: boolean }) {
  const [openId, setOpen] = useOpenRow(mo || tt !== "thuong" ? (KH[0]?.id ?? null) : null);
  return (
    <ListDetail
      rows={KH}
      rowId={(k) => k.id}
      openId={openId}
      onOpen={setOpen}
      noun="Khách"
      wide={<CustomerWide />}
      compactHead={
        <div className="flex flex-col gap-2 border-b p-3">
          <h2 className="text-lg font-semibold">Khách hàng</h2>
          <InputGroup className="h-ctl">
            <InputGroupAddon>
              <Search />
            </InputGroupAddon>
            <InputGroupInput placeholder="Tên, SĐT, mã khách" />
          </InputGroup>
        </div>
      }
      compactRow={(k) => (
        <div className="flex items-center gap-2.5 px-3 py-2.5 text-sm">
          <Avatar className="size-8">
            <AvatarFallback className="text-xs">{k.name.slice(0, 1)}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <div className="truncate font-medium">{k.name}</div>
            <div className="text-xs text-muted-foreground">
              {k.orders} đơn · <Money value={k.spent} />
            </div>
          </div>
        </div>
      )}
      detail={(k) => <ProfileBody tt={tt} name={k.name} code={k.id} phone={k.phone} />}
    />
  );
}

export function CustomerScreen({ huong, tt, mo = false }: { huong: Huong; tt: TrangThai; mo?: boolean }) {
  if (huong === "c") return <CustomersDesk tt={tt} mo={mo} />;
  if (tt === "tai") return <Loading />;
  if (tt === "loi")
    return (
      <div className="p-4 md:p-6">
        <ErrorBlock what="hồ sơ khách" />
      </div>
    );
  return huong === "a" ? <LedgerProfile huong={huong} /> : <WarmProfile huong={huong} />;
}
