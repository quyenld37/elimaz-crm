// Màn mẫu "Thêm/sửa sản phẩm" (Task 715): thông tin chung, ảnh, giá, lưới biến thể (màu × size), trạng thái bán.
// Trạng thái "loi" là lần bấm Lưu bị chặn: tên trống, SKU trùng, giá biến thể bằng 0.
import { AlertTriangle, ChevronLeft, ImagePlus, Plus, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { COLORS, PRODUCT, SIZES, count, makeVariants, money, type Huong, type TrangThai } from "./data";
import { Money } from "./parts";

const P = PRODUCT;

function variantsFor(err: boolean) {
  const v = makeVariants();
  if (err) {
    const a = v[1];
    const b = v[2];
    const c = v[6];
    if (a !== undefined && b !== undefined && c !== undefined) {
      b.sku = a.sku;
      c.price = 0;
    }
  }
  return v;
}

function num(n: number): string {
  return new Intl.NumberFormat("vi-VN").format(n);
}

function SaveBar({ huong, err, name }: { huong: Huong; err: boolean; name?: string }) {
  return (
    <div
      className={cn(
        "sticky z-10 flex items-center gap-2 border-b px-4 md:px-6",
        huong === "c"
          ? "top-10 h-14 bg-background max-md:top-[5.5rem]"
          : huong === "b"
            ? "top-16 h-16 bg-page/95 backdrop-blur"
            : "top-12 h-12 bg-background/95 backdrop-blur",
        huong !== "c" && "max-md:top-12",
      )}
    >
      {huong !== "c" && (
        <Button variant="ghost" size="icon-sm" aria-label="Quay lại">
          <ChevronLeft />
        </Button>
      )}
      <div className="min-w-0 flex-1">
        <div className={cn("truncate font-semibold", huong === "a" ? "text-base" : "text-lg")}>
          {name ?? "Sửa sản phẩm"}
        </div>
        <div className={cn("truncate text-xs", err ? "text-destructive" : "text-muted-foreground")}>
          {err ? "Chưa lưu: 3 lỗi cần sửa" : "Có thay đổi chưa lưu · sửa lần cuối 14:02 bởi Hồ Thị Lan"}
        </div>
      </div>
      <Button variant="outline" className="hidden h-ctl bg-background md:inline-flex">
        Hủy thay đổi
      </Button>
      <Button className="h-ctl">Lưu</Button>
    </div>
  );
}

function ErrorSummary() {
  return (
    <Alert variant="destructive">
      <AlertTriangle />
      <AlertTitle>Chưa lưu được: 3 lỗi cần sửa</AlertTitle>
      <AlertDescription>
        <ul className="list-disc pl-4">
          <li>
            <a href="#ten" className="underline">
              Tên sản phẩm
            </a>{" "}
            đang trống.
          </li>
          <li>SKU DSCS-2412-BE-M bị trùng ở 2 biến thể (Be sữa · M và Be sữa · L).</li>
          <li>Giá của biến thể Đen · L đang là 0 ₫.</li>
        </ul>
      </AlertDescription>
    </Alert>
  );
}

function General({ err, name = P.name, sku = P.sku }: { err: boolean; name?: string; sku?: string }) {
  return (
    <FieldGroup className="gap-4">
      <Field data-invalid={err || undefined}>
        <FieldLabel htmlFor="ten">Tên sản phẩm</FieldLabel>
        <Input id="ten" className="h-ctl" defaultValue={err ? "" : name} aria-invalid={err || undefined} />
        {err ? (
          <FieldError>Nhập tên sản phẩm (tối đa 120 ký tự).</FieldError>
        ) : (
          <FieldDescription>{name.length} / 120 ký tự</FieldDescription>
        )}
      </Field>
      <div className="grid gap-4 md:grid-cols-2">
        <Field>
          <FieldLabel htmlFor="ma">Mã sản phẩm</FieldLabel>
          <Input id="ma" className="h-ctl font-mono" defaultValue={sku} />
        </Field>
        <Field>
          <FieldLabel>Danh mục</FieldLabel>
          <Select defaultValue="cs">
            <SelectTrigger className="h-ctl! w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="cs">{P.category}</SelectItem>
            </SelectContent>
          </Select>
        </Field>
      </div>
      <Field>
        <FieldLabel htmlFor="mota">Mô tả</FieldLabel>
        <Textarea id="mota" rows={3} defaultValue={P.description} />
      </Field>
    </FieldGroup>
  );
}

function Photos() {
  return (
    <div className="grid grid-cols-4 gap-2 md:grid-cols-8">
      {Array.from({ length: 4 }, (_, i) => (
        <div
          key={i}
          className={cn("relative aspect-[3/4] rounded-md border bg-muted", i === 0 && "ring-2 ring-primary")}
        >
          {i === 0 && <Badge className="absolute top-1.5 left-1.5">Ảnh bìa</Badge>}
        </div>
      ))}
      <button
        type="button"
        className="grid aspect-[3/4] place-items-center rounded-md border border-dashed text-xs text-muted-foreground hover:bg-muted"
      >
        <span className="flex flex-col items-center gap-1">
          <ImagePlus className="size-5" />
          Thêm ảnh
        </span>
      </button>
    </div>
  );
}

function Pricing() {
  const margin = Math.round(((P.price - P.cost) / P.price) * 100);
  return (
    <div className="grid gap-4 md:grid-cols-3">
      {(
        [
          ["Giá bán", P.price],
          ["Giá gạch (so sánh)", P.compareAt],
          ["Giá vốn", P.cost],
        ] as const
      ).map(([label, v]) => (
        <Field key={label}>
          <FieldLabel>{label}</FieldLabel>
          <InputGroup className="h-ctl">
            <InputGroupInput className="font-mono tabular-nums" defaultValue={num(v)} />
            <InputGroupAddon align="inline-end">
              <InputGroupText>₫</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          {label === "Giá vốn" && (
            <FieldDescription>
              Lãi gộp {money(P.price - P.cost)} · {margin}%
            </FieldDescription>
          )}
        </Field>
      ))}
    </div>
  );
}

function OptionChips() {
  return (
    <div className="flex flex-col gap-3">
      {(
        [
          ["Màu", COLORS],
          ["Size", SIZES],
        ] as const
      ).map(([label, vals]) => (
        <div key={label} className="flex flex-wrap items-center gap-1.5">
          <span className="w-12 text-sm text-muted-foreground">{label}</span>
          {vals.map((v) => (
            <Badge key={v} variant="secondary" className="h-7 gap-1 px-2.5 pr-1.5 text-small">
              {v}
              <X className="size-3" />
            </Badge>
          ))}
          <Button variant="ghost" size="xs">
            <Plus />
            Thêm
          </Button>
        </div>
      ))}
    </div>
  );
}

function VariantGrid({ huong, err }: { huong: Huong; err: boolean }) {
  const rows = variantsFor(err);
  const dupe = err ? rows[1]?.sku : undefined;
  const inp = huong === "a" ? "h-7 text-small" : huong === "b" ? "h-9" : "h-8";
  const totalStock = rows.reduce((s, r) => s + r.stock, 0);
  return (
    <>
      <div className="hidden overflow-hidden rounded-md border md:block">
        <Table className="table-fixed">
          <TableHeader className="bg-muted/50">
            <TableRow className="h-row hover:bg-transparent">
              <TableHead className="w-36 pl-3">Biến thể</TableHead>
              <TableHead>SKU</TableHead>
              <TableHead className="w-36">Giá bán</TableHead>
              <TableHead className="w-20 text-right">Tồn</TableHead>
              <TableHead className="w-40">Mã vạch</TableHead>
              <TableHead className="w-16 pr-3 text-right">Bán</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r, i) => {
              const skuBad = dupe !== undefined && r.sku === dupe;
              const priceBad = err && r.price === 0;
              return (
                <TableRow key={`${r.color}-${r.size}`} className={cn("h-row", !r.on && "text-muted-foreground")}>
                  <TableCell className="py-1 pl-3">
                    <span className={cn(huong === "a" && "text-small")}>
                      {i % SIZES.length === 0 ? (
                        <span className="font-medium">{r.color}</span>
                      ) : (
                        <span className="text-muted-foreground">{r.color}</span>
                      )}
                      {" · "}
                      {r.size}
                    </span>
                  </TableCell>
                  <TableCell className="py-1">
                    <Input className={cn(inp, "font-mono")} defaultValue={r.sku} aria-invalid={skuBad || undefined} />
                    {skuBad && <div className="pt-0.5 text-xs text-destructive">SKU bị trùng</div>}
                  </TableCell>
                  <TableCell className="py-1">
                    <Input
                      className={cn(inp, "font-mono tabular-nums")}
                      defaultValue={num(r.price)}
                      aria-invalid={priceBad || undefined}
                    />
                    {priceBad && <div className="pt-0.5 text-xs text-destructive">Giá phải lớn hơn 0</div>}
                  </TableCell>
                  <TableCell
                    className={cn(
                      "py-1 text-right font-mono tabular-nums",
                      r.stock === 0 ? "text-st-red-fg" : r.stock < 5 && "text-st-amber-fg",
                      huong === "a" && "text-small",
                    )}
                  >
                    {r.stock === 0 ? "Hết" : r.stock}
                  </TableCell>
                  <TableCell className="py-1">
                    <Input className={cn(inp, "font-mono")} defaultValue={r.barcode} />
                  </TableCell>
                  <TableCell className="py-1 pr-3 text-right">
                    <Switch checked={r.on} aria-label={`Bán ${r.color} ${r.size}`} />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
        <div className="flex items-center gap-2 border-t bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          12 biến thể · 11 đang bán · tồn <span className="font-mono tabular-nums">{count(totalStock)}</span>
          <span className="ml-auto">Tồn sửa ở màn Kho (có sổ ghi).</span>
        </div>
      </div>
      <div className="flex flex-col gap-3 md:hidden">
        {COLORS.map((color) => (
          <div key={color} className={cn("overflow-hidden border", huong === "b" ? "rounded-xl" : "rounded-md")}>
            <div className="bg-muted/60 px-3 py-2 text-sm font-medium">{color}</div>
            {rows
              .filter((r) => r.color === color)
              .map((r) => {
                const skuBad = dupe !== undefined && r.sku === dupe;
                const priceBad = err && r.price === 0;
                return (
                  <div key={r.size} className="flex flex-col gap-1.5 border-t px-3 py-2.5">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-medium">Size {r.size}</span>
                      <span
                        className={cn("font-mono text-xs", r.stock === 0 ? "text-st-red-fg" : "text-muted-foreground")}
                      >
                        {r.stock === 0 ? "Hết hàng" : `Tồn ${String(r.stock)}`}
                      </span>
                      <Switch className="ml-auto" checked={r.on} aria-label={`Bán ${r.color} ${r.size}`} />
                    </div>
                    <div className="grid grid-cols-[1fr_8rem] gap-2">
                      <Input
                        className="h-9 font-mono text-small"
                        defaultValue={r.sku}
                        aria-invalid={skuBad || undefined}
                      />
                      <Input
                        className="h-9 font-mono text-small tabular-nums"
                        defaultValue={num(r.price)}
                        aria-invalid={priceBad || undefined}
                      />
                    </div>
                    {(skuBad || priceBad) && (
                      <div className="text-xs text-destructive">{skuBad ? "SKU bị trùng" : "Giá phải lớn hơn 0"}</div>
                    )}
                  </div>
                );
              })}
          </div>
        ))}
      </div>
    </>
  );
}

function SidePanel() {
  return (
    <FieldGroup className="gap-4">
      <Field>
        <FieldLabel>Trạng thái</FieldLabel>
        <Select defaultValue="ban">
          <SelectTrigger className="h-ctl! w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="ban">Đang bán</SelectItem>
            <SelectItem value="nhap">Nháp</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <div className="flex flex-col gap-2.5">
        <span className="text-sm font-medium">Kênh bán</span>
        {["Website elimaz.vn", "Facebook Shop", "TikTok Shop", "Cửa hàng Q.1"].map((k, i) => (
          <label key={k} className="flex items-center gap-2 text-sm">
            <Switch checked={i !== 2} />
            {k}
          </label>
        ))}
      </div>
      <Field>
        <FieldLabel>Thẻ</FieldLabel>
        <div className="flex flex-wrap gap-1.5">
          {["Tết 2025", "Công sở", "Bán chạy"].map((t) => (
            <Badge key={t} variant="outline">
              {t}
            </Badge>
          ))}
        </div>
      </Field>
    </FieldGroup>
  );
}

function Section({
  huong,
  title,
  desc,
  children,
}: {
  huong: Huong;
  title: string;
  desc?: string;
  children: React.ReactNode;
}) {
  if (huong === "a") {
    return (
      <section className="grid gap-3 border-b py-5 last:border-0 md:grid-cols-[200px_1fr] md:gap-6">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {desc !== undefined && <p className="mt-0.5 text-xs text-muted-foreground">{desc}</p>}
        </div>
        <div className="min-w-0">{children}</div>
      </section>
    );
  }
  return (
    <Card className={cn("gap-4 py-5", huong === "b" ? "rounded-xl shadow-xs" : "shadow-none")}>
      <CardHeader className="px-5">
        <CardTitle className={cn(huong === "c" && "text-sm")}>{title}</CardTitle>
        {desc !== undefined && <CardDescription>{desc}</CardDescription>}
      </CardHeader>
      <CardContent className="px-5">{children}</CardContent>
    </Card>
  );
}

function Form({ huong, err, name, sku }: { huong: Huong; err: boolean; name?: string; sku?: string }) {
  const main = (
    <>
      {err && <ErrorSummary />}
      <Section huong={huong} title="Thông tin chung">
        <General err={err} name={name} sku={sku} />
      </Section>
      {huong === "a" && (
        <Section huong={huong} title="Bán ở đâu">
          <SidePanel />
        </Section>
      )}
      <Section huong={huong} title="Biến thể" desc="3 màu × 4 size = 12 biến thể.">
        <div className="flex flex-col gap-4">
          <OptionChips />
          <VariantGrid huong={huong} err={err} />
        </div>
      </Section>
      <Section huong={huong} title="Giá" desc="Giá chung cho biến thể mới; giá từng biến thể sửa ở lưới trên.">
        <Pricing />
      </Section>
      <Section huong={huong} title="Ảnh" desc="Ảnh đầu là ảnh bìa; kéo để đổi thứ tự.">
        <Photos />
      </Section>
    </>
  );
  if (huong === "a") {
    return (
      <div className="mx-auto flex max-w-6xl flex-col px-4 md:px-6">
        {err && <div className="pt-4" />}
        {main}
      </div>
    );
  }
  return (
    <div
      className={cn(
        "mx-auto grid gap-4 p-4",
        huong === "b" ? "max-w-screen-xl md:p-8 lg:grid-cols-[1fr_320px]" : "md:p-5 xl:grid-cols-[1fr_280px]",
      )}
    >
      <div className="flex min-w-0 flex-col gap-4">{main}</div>
      <div className="flex flex-col gap-4">
        <Section huong={huong} title="Bán ở đâu">
          <SidePanel />
        </Section>
        <Section huong={huong} title="Tóm tắt">
          <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
            <dt className="text-muted-foreground">Tổng tồn</dt>
            <dd className="text-right font-mono">137</dd>
            <dt className="text-muted-foreground">Đã bán 30 ngày</dt>
            <dd className="text-right font-mono">412</dd>
            <dt className="text-muted-foreground">Doanh thu 30 ngày</dt>
            <dd className="text-right">
              <Money value={283_868_000} />
            </dd>
          </dl>
        </Section>
      </div>
    </div>
  );
}

function Loading() {
  return (
    <div className="flex flex-col gap-4 p-4 md:p-6">
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-48 w-full" />
      <Skeleton className="h-80 w-full" />
    </div>
  );
}

/** Form sửa một sản phẩm (đầu + nội dung); C đặt nó vào khung danh sách – chi tiết (ProductsDesk). */
export function ProductEditor({ huong, tt, name, sku }: { huong: Huong; tt: TrangThai; name?: string; sku?: string }) {
  const err = tt === "loi";
  if (tt === "tai") return <Loading />;
  return (
    <>
      <SaveBar huong={huong} err={err} name={name} />
      <Form huong={huong} err={err} name={name} sku={sku} />
    </>
  );
}

export function ProductScreen({ huong, tt }: { huong: Huong; tt: TrangThai }) {
  return <ProductEditor huong={huong} tt={tt} />;
}
