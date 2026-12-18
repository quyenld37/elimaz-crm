// Màn thử lô 2 (form thêm/sửa, hộp thoại): danh sách sản phẩm – chi tiết, bấm một dòng mở form sửa ở khung phải.
// Tham số trang: tt=sach|sua|loi|luu (form: chưa đổi, có thay đổi, bấm Lưu bị chặn, đang lưu); hop=ncc|ncc-loi|ghi-chu|
// xoa|gia (mở sẵn: hộp Thêm nhà cung cấp, hộp đó báo lỗi, hỏi xóa ghi chú cạnh nút, hộp xóa sản phẩm gõ mã, xem trước đổi
// giá 12 sản phẩm). Dữ liệu bịa, không có dữ liệu thật.
import { Ellipsis, Plus, Search, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  BulkBar,
  BulkPreview,
  Code,
  ConfirmDialog,
  ConfirmPopover,
  DataTable,
  ErrorSummary,
  FilterBar,
  FormBar,
  FormDialog,
  ListDetail,
  Money,
  Num,
  OneLine,
  PageHeader,
  Section,
  formatMoney,
  useOpenParam,
  type Column,
  type FormError,
} from "../shared/khung";
import { NAME_120, NAME_EMOJI, NOSPACE_60, NOTE_MULTI } from "./data";

interface Product {
  id: string;
  sku: string;
  name: string;
  category: string;
  price: number;
  stock: number;
  selling: boolean;
}

const NAMES = [NAME_120, "Áo sơ mi lụa", NAME_EMOJI, NOSPACE_60, "Quần ống rộng", "Chân váy xếp ly dáng dài"];
const CATS = ["Đầm công sở", "Áo", "Áo thun", "Đầm", "Quần", "Chân váy"];
const pick = (l: readonly string[], i: number) => l[i % l.length] ?? "";

const ROWS: Product[] = Array.from({ length: 30 }, (_, i) => ({
  id: `SP-${String(2400 + i)}`,
  sku: `SP-${String(2400 + i)}`,
  name: pick(NAMES, i),
  category: pick(CATS, i),
  price: i === 3 ? 0 : 189_000 + i * 50_000,
  stock: i === 1 ? 99_999 : (i * 7) % 40,
  selling: i % 5 !== 4,
}));

const COLUMNS: Column<Product>[] = [
  { key: "sku", header: "Mã", width: "w-32", className: "font-mono text-primary", cell: (r) => r.sku },
  { key: "ten", header: "Sản phẩm", className: "font-medium", cell: (r) => <OneLine text={r.name} /> },
  { key: "dm", header: "Danh mục", width: "w-40", hideBelow: "xl", cell: (r) => <OneLine text={r.category} /> },
  { key: "gia", header: "Giá bán", width: "w-36", align: "right", cell: (r) => <Money value={r.price} /> },
  { key: "ton", header: "Tồn", width: "w-24", align: "right", cell: (r) => <Num value={r.stock} /> },
  {
    key: "ban",
    header: "Bán",
    width: "w-28",
    cell: (r) => (
      <span className={cn("text-sm", !r.selling && "text-muted-foreground")}>{r.selling ? "Đang bán" : "Ngừng"}</span>
    ),
  },
];

const NOTES = [
  { id: "n1", by: "Hồ Thị Lan · 16/12 14:02", text: NOTE_MULTI },
  { id: "n2", by: "Trần Minh Khoa · 12/12 09:15", text: "Hàng về đợt 2 lỗi đường may ở size M, đã đổi với xưởng." },
];

/** Lỗi khi bấm Lưu bị chặn (tt=loi): tên trống, giá 0. */
const SAVE_ERRORS: FormError[] = [
  { field: "sp-ten", label: "Tên sản phẩm", text: "đang trống." },
  { field: "sp-gia", label: "Giá bán", text: "phải lớn hơn 0 ₫." },
];

function ProductForm({
  p,
  tt,
  hop,
  onDirty,
  onDelete,
}: {
  p: Product;
  tt: string;
  hop: string | null;
  onDirty: (d: boolean) => void;
  onDelete: () => void;
}) {
  const err = tt === "loi";
  const [dirty, setDirty] = useState(tt === "sua" || tt === "loi" || tt === "luu");
  const [saving, setSaving] = useState(tt === "luu");
  const mark = () => {
    setDirty(true);
    onDirty(true);
  };
  return (
    <div className="flex min-h-full flex-col">
      <FormBar
        title={err ? "Sửa sản phẩm" : p.name}
        note="Sửa lần cuối 14:02 bởi Hồ Thị Lan"
        dirty={dirty}
        saving={saving}
        errorCount={err ? SAVE_ERRORS.length : 0}
        onReset={() => {
          setDirty(false);
          onDirty(false);
        }}
        onSave={() => {
          setSaving(true);
          setTimeout(() => {
            setSaving(false);
            setDirty(false);
            onDirty(false);
          }, 600);
        }}
        extra={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Thao tác khác">
                <Ellipsis />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem variant="destructive" onSelect={onDelete}>
                <Trash2 />
                Xóa sản phẩm
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
      <div className="flex min-w-0 flex-col gap-4 p-4">
        {err && <ErrorSummary errors={SAVE_ERRORS} />}
        <Section title="Thông tin chung">
          <FieldGroup className="gap-4">
            <Field data-invalid={err || undefined}>
              <FieldLabel htmlFor="sp-ten">Tên sản phẩm</FieldLabel>
              <Input
                id="sp-ten"
                className="h-ctl"
                defaultValue={err ? "" : p.name}
                aria-invalid={err || undefined}
                onChange={mark}
              />
              {err ? (
                <FieldError>Nhập tên sản phẩm (tối đa 120 ký tự).</FieldError>
              ) : (
                <FieldDescription>{p.name.length} / 120 ký tự</FieldDescription>
              )}
            </Field>
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="sp-ma">Mã sản phẩm</FieldLabel>
                <Input id="sp-ma" className="h-ctl font-mono" defaultValue={p.sku} onChange={mark} />
              </Field>
              <Field>
                <FieldLabel>Danh mục</FieldLabel>
                <Select defaultValue={p.category} onValueChange={mark}>
                  <SelectTrigger className="h-ctl! w-full" aria-label="Danh mục">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATS.map((c) => (
                      <SelectItem key={c} value={c}>
                        {c}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            </div>
            <Field>
              <FieldLabel htmlFor="sp-mota">Mô tả</FieldLabel>
              <Textarea id="sp-mota" rows={3} defaultValue={NAME_120} onChange={mark} />
            </Field>
          </FieldGroup>
        </Section>
        <Section title="Giá và bán">
          <FieldGroup className="gap-4">
            <div className="grid gap-4 md:grid-cols-2">
              <Field data-invalid={err || undefined}>
                <FieldLabel htmlFor="sp-gia">Giá bán</FieldLabel>
                <InputGroup className="h-ctl">
                  <InputGroupInput
                    id="sp-gia"
                    inputMode="numeric"
                    className="text-right font-mono"
                    defaultValue={err ? "0" : new Intl.NumberFormat("vi-VN").format(p.price)}
                    aria-invalid={err || undefined}
                    onChange={mark}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>₫</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
                {err && <FieldError>Giá phải lớn hơn 0 ₫.</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="sp-von">Giá vốn</FieldLabel>
                <InputGroup className="h-ctl">
                  <InputGroupInput
                    id="sp-von"
                    inputMode="numeric"
                    className="text-right font-mono"
                    defaultValue="1.234.567.890"
                    onChange={mark}
                  />
                  <InputGroupAddon align="inline-end">
                    <InputGroupText>₫</InputGroupText>
                  </InputGroupAddon>
                </InputGroup>
              </Field>
            </div>
            <Field orientation="horizontal">
              <Switch id="sp-ban" defaultChecked={p.selling} onCheckedChange={mark} />
              <FieldLabel htmlFor="sp-ban">Đang bán trên web và các kênh</FieldLabel>
            </Field>
          </FieldGroup>
        </Section>
        <Section title="Ghi chú nội bộ" aside={<span className="text-xs text-muted-foreground">2 ghi chú</span>}>
          <ul className="flex flex-col divide-y">
            {NOTES.map((n, i) => (
              <li key={n.id} className="flex min-w-0 gap-2 py-2.5 first:pt-0 last:pb-0">
                <div className="min-w-0 flex-1">
                  <p className="text-xs text-muted-foreground">{n.by}</p>
                  <p className="mt-0.5 text-sm break-words whitespace-pre-line">{n.text}</p>
                </div>
                <ConfirmPopover
                  question="Xóa ghi chú này?"
                  text="Không khôi phục được."
                  onConfirm={() => undefined}
                  defaultOpen={hop === "ghi-chu" && i === 0}
                >
                  <Button variant="ghost" size="icon-sm" aria-label="Xóa ghi chú">
                    <Trash2 />
                  </Button>
                </ConfirmPopover>
              </li>
            ))}
          </ul>
        </Section>
      </div>
    </div>
  );
}

function SupplierDialog({
  open,
  onOpenChange,
  failed,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  failed: boolean;
}) {
  const [dirty, setDirty] = useState(failed);
  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Thêm nhà cung cấp"
      description="Nhà cung cấp dùng khi nhập hàng và đối chiếu công nợ."
      submitLabel="Thêm nhà cung cấp"
      dirty={dirty}
      error={failed ? "Tên nhà cung cấp này đã có (NCC-0042). Đặt tên khác hoặc mở nhà cung cấp cũ." : undefined}
      onSubmit={() => {
        onOpenChange(false);
      }}
    >
      <FieldGroup className="gap-4">
        <Field data-invalid={failed || undefined}>
          <FieldLabel htmlFor="ncc-ten">Tên nhà cung cấp</FieldLabel>
          <Input
            id="ncc-ten"
            className="h-ctl"
            defaultValue={failed ? "Xưởng may Hòa Bình" : ""}
            aria-invalid={failed || undefined}
            onChange={() => {
              setDirty(true);
            }}
          />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="ncc-sdt">Số điện thoại</FieldLabel>
            <Input
              id="ncc-sdt"
              className="h-ctl font-mono"
              inputMode="tel"
              onChange={() => {
                setDirty(true);
              }}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="ncc-mst">Mã số thuế</FieldLabel>
            <Input
              id="ncc-mst"
              className="h-ctl font-mono"
              onChange={() => {
                setDirty(true);
              }}
            />
            <FieldDescription>Không bắt buộc.</FieldDescription>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="ncc-dc">Địa chỉ</FieldLabel>
          <Textarea
            id="ncc-dc"
            rows={2}
            onChange={() => {
              setDirty(true);
            }}
          />
        </Field>
      </FieldGroup>
    </FormDialog>
  );
}

const PRICE_ROWS = ROWS.slice(0, 14);

export function FormsDemo({ tt, hop }: { tt: string; hop: string | null }) {
  const [openId, setOpen] = useOpenParam();
  const [dirty, setDirty] = useState(false);
  const [sel, setSel] = useState<Set<string>>(() => (hop === "gia" ? new Set(PRICE_ROWS.map((r) => r.id)) : new Set()));
  const [dialog, setDialog] = useState<string | null>(
    hop === "ncc" || hop === "ncc-loi" || hop === "gia" || hop === "xoa" ? hop : null,
  );
  const [page, setPage] = useState(0);
  const close = () => {
    setDialog(null);
  };
  const picked = ROWS.filter((r) => sel.has(r.id));
  const changes = picked
    .filter((r) => r.selling && r.price > 0)
    .map((r) => ({
      id: r.id,
      code: r.sku,
      name: r.name,
      before: formatMoney(r.price),
      after: formatMoney(Math.round((r.price * 0.9) / 1000) * 1000),
    }));
  const skipped = picked
    .filter((r) => !r.selling || r.price === 0)
    .map((r) => ({
      id: r.id,
      code: r.sku,
      name: r.name,
      reason: r.selling ? "Giá đang là 0 ₫: đặt giá trước khi giảm." : "Đã ngừng bán: bật bán lại trước khi đổi giá.",
    }));
  const target = ROWS.find((r) => r.id === (openId ?? "")) ?? ROWS[1];
  const bulk = (
    <BulkBar
      count={sel.size}
      noun="sản phẩm"
      onClear={() => {
        setSel(new Set());
      }}
    >
      <Button
        size="sm"
        onClick={() => {
          setDialog("gia");
        }}
      >
        Đổi giá
      </Button>
    </BulkBar>
  );
  const search = (
    <InputGroup className="w-full md:w-64 xl:w-80">
      <InputGroupAddon>
        <Search />
      </InputGroupAddon>
      <InputGroupInput placeholder="Mã, tên sản phẩm" aria-label="Tìm sản phẩm" />
    </InputGroup>
  );
  return (
    <>
      <ListDetail
        rows={ROWS}
        rowId={(r) => r.id}
        openId={openId}
        onOpen={(id) => {
          setDirty(false);
          setOpen(id);
        }}
        noun="Sản phẩm"
        dirty={dirty}
        onSave={async () => {
          await new Promise((r) => setTimeout(r, 600));
          setDirty(false);
          return true;
        }}
        expandable
        wide={
          <>
            <PageHeader
              title="Sản phẩm"
              actions={
                <>
                  <Button
                    variant="outline"
                    onClick={() => {
                      setDialog("ncc");
                    }}
                  >
                    Thêm nhà cung cấp
                  </Button>
                  <Button>
                    <Plus />
                    Thêm sản phẩm
                  </Button>
                </>
              }
            />
            <FilterBar>{search}</FilterBar>
            {bulk}
            <DataTable
              columns={COLUMNS}
              rows={ROWS}
              rowId={(r) => r.id}
              noun="sản phẩm"
              selection={{ selected: sel, onChange: setSel }}
              rowLabel={(r) => `Chọn ${r.sku}`}
              card={(r, check) => (
                <div className="flex min-w-0 flex-col gap-1 rounded-lg border bg-card p-3">
                  <div className="flex items-center gap-2">
                    {check}
                    <Code className="text-sm text-primary">{r.sku}</Code>
                    <Money value={r.price} className="ml-auto text-sm font-medium" />
                  </div>
                  <OneLine className="font-medium" text={r.name} />
                </div>
              )}
              pager={{
                page,
                pageSize: 50,
                total: ROWS.length,
                hasNext: false,
                onPage: setPage,
                onPageSize: () => undefined,
              }}
            />
          </>
        }
        compactHead={
          <div className="flex shrink-0 flex-col gap-2 border-b p-3">
            <h1 className="text-lg font-semibold max-md:sr-only">Sản phẩm</h1>
            {search}
          </div>
        }
        compactRow={(r) => (
          <div className={cn("flex min-w-0 gap-2.5 px-3 py-2.5 text-sm", sel.has(r.id) && "bg-muted/60")}>
            <Checkbox
              className="mt-0.5"
              checked={sel.has(r.id)}
              aria-label={`Chọn ${r.sku}`}
              onCheckedChange={() => {
                const n = new Set(sel);
                if (n.has(r.id)) n.delete(r.id);
                else n.add(r.id);
                setSel(n);
              }}
            />
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <OneLine text={r.name} className="font-medium" />
              <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                <Code>{r.sku}</Code>
                <Money value={r.price} className="ml-auto" />
              </div>
            </div>
          </div>
        )}
        detail={(_, r) =>
          r === undefined ? null : (
            <ProductForm
              key={r.id}
              p={r}
              tt={tt}
              hop={hop}
              onDirty={setDirty}
              onDelete={() => {
                setDialog("xoa");
              }}
            />
          )
        }
      />
      <SupplierDialog
        open={dialog === "ncc" || dialog === "ncc-loi"}
        onOpenChange={(o) => {
          if (!o) close();
        }}
        failed={dialog === "ncc-loi"}
      />
      <BulkPreview
        open={dialog === "gia"}
        onOpenChange={(o) => {
          if (!o) close();
        }}
        title="Giảm giá 10%"
        noun="sản phẩm"
        beforeLabel="Giá cũ"
        afterLabel="Giá mới"
        changes={changes}
        skipped={skipped}
        confirmLabel="Đổi giá"
        onConfirm={close}
      >
        <Field orientation="horizontal" className="w-auto items-center justify-start">
          <FieldLabel htmlFor="gia-pt" className="shrink-0">
            Giảm theo %
          </FieldLabel>
          <InputGroup className="h-ctl w-32">
            <InputGroupInput id="gia-pt" inputMode="numeric" className="text-right font-mono" defaultValue="10" />
            <InputGroupAddon align="inline-end">
              <InputGroupText>%</InputGroupText>
            </InputGroupAddon>
          </InputGroup>
          <FieldDescription>Làm tròn tới nghìn đồng.</FieldDescription>
        </Field>
      </BulkPreview>
      <ConfirmDialog
        open={dialog === "xoa"}
        onOpenChange={(o) => {
          if (!o) close();
        }}
        title={`Xóa sản phẩm ${target?.sku ?? ""}?`}
        text="Sản phẩm, 12 biến thể và lịch sử giá sẽ bị xóa. Đơn cũ vẫn giữ tên và giá lúc bán. Không khôi phục được."
        confirmLabel="Xóa sản phẩm"
        cancelLabel="Không xóa"
        typeToConfirm={target?.sku}
        onConfirm={close}
      />
    </>
  );
}
