// Màn mẫu "Sản phẩm", trạng thái bảng rộng (Task 715). Chủ shop 18/12 chốt: danh sách và form sửa là một trang; bấm
// một dòng thì bảng thu thành cột trái, form mở bên phải (ProductScreen), đổi sản phẩm không phải quay ra. Làm nhiều
// sản phẩm một lúc: chọn nhiều dòng → "Sửa hàng loạt" (hộp xem trước trước khi đổi). Điện thoại: thẻ.
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Download,
  EyeOff,
  Pencil,
  Plus,
  Search,
  Shirt,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useState } from "react";
import { cn } from "cn";
import { RowOpen } from "./ListDetail";
import { SP_LIST, money, type SpDong } from "./data";
import { Status } from "./parts";

/** Giá hoặc khoảng giá; `stack`: khoảng giá xuống hai dòng trên điện thoại (ô hẹp). */
export function Price({ p, stack = false }: { p: SpDong; stack?: boolean }) {
  if (p.priceMin === p.priceMax)
    return <span className="font-mono whitespace-nowrap tabular-nums">{money(p.priceMin)}</span>;
  return (
    <span
      className={cn(
        "font-mono tabular-nums",
        stack ? "inline-flex flex-col md:block md:whitespace-nowrap" : "whitespace-nowrap",
      )}
    >
      <span>{money(p.priceMin)} –</span> <span>{money(p.priceMax)}</span>
    </span>
  );
}

export function Stock({ n }: { n: number }) {
  if (n === 0)
    return (
      <Status huong="c" tone="red">
        Hết hàng
      </Status>
    );
  return (
    <span className={cn("font-mono tabular-nums", n < 10 && "font-semibold text-st-amber-fg")}>
      {n}
      {n < 10 && " · sắp hết"}
    </span>
  );
}

function State({ p }: { p: SpDong }) {
  if (p.trangThai === "an")
    return (
      <Status huong="c" tone="gray">
        Đang ẩn
      </Status>
    );
  if (p.trangThai === "nhap")
    return (
      <Status huong="c" tone="amber">
        Bản nháp
      </Status>
    );
  return (
    <Status huong="c" tone="green">
      Đang bán · {p.kenh} kênh
    </Status>
  );
}

export function Thumb({ i }: { i: number }) {
  return (
    <div
      className={cn(
        "grid size-10 shrink-0 place-items-center rounded-md text-muted-foreground",
        ["bg-st-amber-bg", "bg-st-blue-bg", "bg-muted", "bg-st-green-bg", "bg-st-violet-bg"][i % 5],
      )}
    >
      <Shirt className="size-5" />
    </div>
  );
}

const PICKED = new Set([0, 2, 4]);

function BulkBar({ onBulk }: { onBulk: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-primary/30 bg-primary-soft px-3 py-2 text-sm">
      <span className="font-medium">Đã chọn {PICKED.size} sản phẩm</span>
      <Button size="sm" onClick={onBulk}>
        <Pencil />
        Sửa hàng loạt
      </Button>
      <Button size="sm" variant="outline" className="bg-background">
        <EyeOff />
        Ẩn
      </Button>
      <Button size="sm" variant="outline" className="bg-background">
        Bật / tắt kênh bán
      </Button>
      <Button size="sm" variant="ghost" className="ml-auto" aria-label="Bỏ chọn">
        <X />
      </Button>
    </div>
  );
}

/** Hộp sửa hàng loạt: chọn việc, nhập mức đổi, xem trước từng sản phẩm, xác nhận nói đúng số sẽ đổi. */
function BulkDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const rows = SP_LIST.filter((_, i) => PICKED.has(i));
  const after = (v: number) => Math.round((v * 0.9) / 1000) * 1000;
  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) onClose();
      }}
    >
      <DialogContent className="sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Sửa hàng loạt {rows.length} sản phẩm</DialogTitle>
          <DialogDescription>
            Đổi áp cho mọi biến thể của các sản phẩm đã chọn. Xem trước rồi mới lưu.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel>Việc cần làm</FieldLabel>
            <Select defaultValue="giam">
              <SelectTrigger className="h-ctl w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="giam">Giảm giá bán theo %</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Mức giảm</FieldLabel>
            <InputGroup className="h-ctl">
              <InputGroupInput defaultValue="10" />
              <InputGroupAddon align="inline-end">
                <InputGroupText>%</InputGroupText>
              </InputGroupAddon>
            </InputGroup>
          </Field>
        </div>
        <div className="overflow-hidden rounded-md border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/50">
                <TableHead>Sản phẩm</TableHead>
                <TableHead className="text-right max-md:hidden">Giá hiện tại</TableHead>
                <TableHead className="w-6 max-md:hidden" />
                <TableHead className="text-right">Giá mới</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((p) => (
                <TableRow key={p.sku}>
                  <TableCell className="max-w-40 md:max-w-56">
                    <div className="truncate font-medium">{p.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {p.sku} · {p.variants} biến thể
                    </div>
                    <div className="text-xs text-muted-foreground line-through md:hidden">
                      <Price p={p} />
                    </div>
                  </TableCell>
                  <TableCell className="text-right text-muted-foreground max-md:hidden">
                    <Price p={p} />
                  </TableCell>
                  <TableCell className="max-md:hidden">
                    <ArrowRight className="size-4 text-muted-foreground" />
                  </TableCell>
                  <TableCell className="text-right font-semibold">
                    <Price p={{ ...p, priceMin: after(p.priceMin), priceMax: after(p.priceMax) }} stack />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Hủy
          </Button>
          <Button onClick={onClose}>
            Đổi giá {rows.length} sản phẩm ({rows.reduce((n, p) => n + p.variants, 0)} biến thể)
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const spId = (p: SpDong, i: number) => `${p.sku}-${String(i)}`;

/** Bảng sản phẩm rộng (trạng thái đầu của trang Sản phẩm); `bulk`: mở sẵn hộp sửa hàng loạt. */
export function ProductWide({ bulk = false }: { bulk?: boolean }) {
  const [dlg, setDlg] = useState(bulk);
  return (
    <>
      <BulkDialog
        open={dlg}
        onClose={() => {
          setDlg(false);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-semibold max-md:sr-only">Sản phẩm</h1>
        <span className="text-sm text-muted-foreground max-md:hidden">412 sản phẩm · 2.318 biến thể</span>
        <div className="ml-auto flex gap-2">
          <Button variant="outline" className="max-md:hidden">
            <Download />
            Nhập từ Excel
          </Button>
          <Button>
            <Plus />
            Thêm sản phẩm
          </Button>
        </div>
      </div>
      <Tabs defaultValue="tat">
        <TabsList className="max-w-full overflow-x-auto">
          <TabsTrigger value="tat">Tất cả · 412</TabsTrigger>
          <TabsTrigger value="ban">Đang bán · 371</TabsTrigger>
          <TabsTrigger value="sap">Sắp hết · 18</TabsTrigger>
          <TabsTrigger value="het">Hết hàng · 23</TabsTrigger>
          <TabsTrigger value="an">Đang ẩn · 14</TabsTrigger>
          <TabsTrigger value="nhap">Nháp · 4</TabsTrigger>
        </TabsList>
      </Tabs>
      <div className="flex flex-wrap gap-2">
        <InputGroup className="h-ctl w-full md:w-80">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput placeholder="Tên, SKU, mã vạch" />
        </InputGroup>
        <Select defaultValue="all">
          <SelectTrigger className="h-ctl w-44 max-md:hidden">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Mọi danh mục</SelectItem>
          </SelectContent>
        </Select>
        <Select defaultValue="all">
          <SelectTrigger className="h-ctl w-40 max-md:hidden">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Mọi kênh bán</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="outline" className="h-ctl">
          <SlidersHorizontal />
          Lọc thêm
        </Button>
      </div>

      <BulkBar
        onBulk={() => {
          setDlg(true);
        }}
      />
      <div className="hidden overflow-hidden rounded-lg border bg-background md:block">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50">
              <TableHead className="w-10">
                <Checkbox aria-label="Chọn tất cả" />
              </TableHead>
              <TableHead>Sản phẩm</TableHead>
              <TableHead>Danh mục</TableHead>
              <TableHead className="text-right">Biến thể</TableHead>
              <TableHead className="text-right">Tồn</TableHead>
              <TableHead className="text-right">Giá bán</TableHead>
              <TableHead className="text-right">Bán 30 ngày</TableHead>
              <TableHead>Trạng thái</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {SP_LIST.map((p, i) => (
              <RowOpen key={spId(p, i)} id={spId(p, i)}>
                <TableRow className={cn(PICKED.has(i) && "bg-primary-soft")}>
                  <TableCell>
                    <Checkbox aria-label={`Chọn ${p.name}`} defaultChecked={PICKED.has(i)} />
                  </TableCell>
                  <TableCell className="max-w-96">
                    <div className="flex items-center gap-3">
                      <Thumb i={i} />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-primary">{p.name}</div>
                        <div className="text-xs text-muted-foreground">{p.sku}</div>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground">{p.cat}</TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{p.variants}</TableCell>
                  <TableCell className="text-right">
                    <Stock n={p.stock} />
                  </TableCell>
                  <TableCell className="text-right">
                    <Price p={p} />
                  </TableCell>
                  <TableCell className="text-right font-mono tabular-nums">{p.sold30}</TableCell>
                  <TableCell>
                    <State p={p} />
                  </TableCell>
                </TableRow>
              </RowOpen>
            ))}
          </TableBody>
        </Table>
        <div className="flex items-center gap-2 border-t px-3 py-2 text-sm text-muted-foreground">
          1–14 / 412 sản phẩm
          <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Trang trước">
            <ChevronLeft />
          </Button>
          <Button variant="ghost" size="icon-sm" aria-label="Trang sau">
            <ChevronRight />
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2 md:hidden">
        {SP_LIST.map((p, i) => (
          <RowOpen key={spId(p, i)} id={spId(p, i)}>
            <div className="flex gap-3 rounded-lg border bg-background p-3">
              <Thumb i={i} />
              <div className="min-w-0 flex-1">
                <div className="line-clamp-2 text-sm font-medium">{p.name}</div>
                <div className="text-xs text-muted-foreground">
                  {p.sku} · {p.variants} biến thể
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                  <Price p={p} />
                  <Stock n={p.stock} />
                </div>
              </div>
            </div>
          </RowOpen>
        ))}
      </div>
    </>
  );
}
