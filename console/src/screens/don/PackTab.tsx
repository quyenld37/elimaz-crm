// Tab In & đóng gói của chi tiết đơn, đúng bốn khối của Nhanh (docs/luong-nhanh/don-hang.md): Ghi chú nội bộ, In phiếu gửi,
// Thống kê trạng thái đơn hàng của khách kèm bảng sản phẩm, Đổi kho hàng. Bấm kiểu in là mở hộp in của trình duyệt.
import { useState } from "react";
import { ArrowLeftRight, Lock, Save } from "lucide-react";
import type { Order, OrderItem, VariantSearchHit } from "../../api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LockedMenu, Money, PERM, Section, Thumb, formatCount, thumbSrc, usePerms } from "../../shared/khung";
import { CustomerBar } from "../../shared/CustomerBar";
import { Paper, fitFrame, printFrame } from "../../shared/in/PrintFrame";
import { ORDER_KINDS, printDoc, type PrintKind } from "../../shared/in/printTemplates";
import { useItemStock, useOrderWarehouse, useTimeline } from "./orderData";
import { useOrderCustomer } from "./useOrderCustomer";
import { cutKindsText } from "./cutText";
import {
  AskPrinted,
  CutWarning,
  EditTemplateLink,
  NextStatus,
  PrintWarnings,
  useOrderFits,
  usePrint,
} from "./PrintDialog";

export function PackTab({ o, hold }: { o: Order; /** Vì sao chưa in được. */ hold: string | undefined }) {
  const { can } = usePerms();
  return (
    <>
      <div className="flex flex-col gap-4 md:gap-6 xl:flex-row">
        {can(PERM.shipmentPrint) &&
          (hold === undefined ? (
            <Labels o={o} />
          ) : (
            <Section title="In phiếu gửi" outer="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-muted-foreground">
                <Lock className="size-4 shrink-0" aria-hidden /> {hold}
              </p>
            </Section>
          ))}
        <Notes id={o.id} />
      </div>
      <Products o={o} />
      <Warehouse o={o} />
    </>
  );
}

/** Khối In phiếu gửi: chỉ dựng (và chỉ đọc vận đơn) khi có quyền in. */
function Labels({ o }: { o: Order }) {
  const job = usePrint([o.id]);
  const fits = useOrderFits(job);
  // Bản đem in giữ nguyên từ lúc bấm: đơn đổi trạng thái sau đó không làm khung tải lại rồi in lần hai.
  const [sheet, setSheet] = useState<{ n: number; kind: PrintKind; html: string } | null>(null);
  if ("gate" in job) return job.gate;
  return (
    <Section title="In phiếu gửi" outer="min-w-0 flex-1" className="flex flex-col gap-4" aside={<EditTemplateLink />}>
      <PrintWarnings job={job} />
      {fits !== undefined && <CutWarning text={cutKindsText(o, fits)} />}
      <NextStatus job={job} />
      <div className="grid grid-cols-6 gap-2 md:grid-cols-5 md:gap-3">
        {ORDER_KINDS.map((kind, i) => (
          <Button
            key={kind.key}
            variant="outline"
            className={cn(
              "h-auto flex-col gap-2 border-primary/30 bg-primary-soft px-1.5 py-3 whitespace-normal text-primary hover:border-primary hover:bg-primary-soft hover:text-primary max-md:text-xs md:py-5",
              i < 3 ? "max-md:col-span-2" : "max-md:col-span-3",
            )}
            disabled={job.busy || fits === undefined}
            onClick={() => {
              const shown = job.kindOf(kind);
              setSheet((s) => ({ n: (s?.n ?? 0) + 1, kind: shown, html: printDoc(shown, job.values) }));
            }}
          >
            <Paper kind={kind} />
            <span className="text-foreground">
              {kind.text}
              {(job.kindOf(kind).copies ?? 1) > 1 && ` · ${formatCount(job.kindOf(kind).copies ?? 1)} bản`}
            </span>
          </Button>
        ))}
      </div>
      <div className="flex flex-col gap-2 md:flex-row md:items-center md:gap-4">
        <Label className="text-muted-foreground">
          Lý do không nhặt được hàng <Lock aria-label="Đang khóa" className="size-3.5" />
        </Label>
        <div className="flex gap-2 md:w-96">
          <Select disabled>
            <SelectTrigger
              aria-label="Lý do không nhặt được hàng"
              className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
            >
              <SelectValue placeholder="Chọn lý do" />
            </SelectTrigger>
            <SelectContent />
          </Select>
          <Button size="lg" className="max-md:h-11" disabled>
            <Save /> Lưu
          </Button>
        </div>
      </div>
      {sheet !== null && (
        <iframe
          key={sheet.n}
          title="Bản in"
          aria-hidden
          tabIndex={-1}
          sandbox="allow-same-origin allow-modals"
          srcDoc={sheet.html}
          // Ngoài màn hình chứ không ẩn hẳn: khung ẩn không có kích thước nên không đo được chiều dài giấy cuộn.
          className="pointer-events-none fixed top-0 left-[-2000px] h-screen w-[900px]"
          onLoad={(e) => {
            fitFrame(e.currentTarget, sheet.kind);
            printFrame(e.currentTarget);
            job.afterPrint();
          }}
        />
      )}
      <AskPrinted job={job} />
    </Section>
  );
}

function Notes({ id }: { id: string }) {
  const timeline = useTimeline(id);
  const notes = (timeline.data?.items ?? []).filter((t) => t.kind === "note" && t.actorType === "staff");
  if (timeline.isError) return <p className="text-destructive">Chưa tải được ghi chú nội bộ của đơn.</p>;
  if (notes.length === 0) return null;
  return (
    <Section title="Ghi chú nội bộ" outer="xl:w-80 xl:shrink-0" className="py-3">
      <ul className="flex list-disc flex-col gap-1 pl-4">
        {notes.map((t) => (
          <li key={t.refId} className="break-words whitespace-pre-line">
            {t.note}
          </li>
        ))}
      </ul>
    </Section>
  );
}

/** Cột của Nhanh mà CRM chưa có dữ liệu: vẫn hiện tên, có khóa. */
function LockedHead({ text }: { text: string }) {
  return (
    <TableHead className="text-muted-foreground max-lg:hidden">
      <span className="inline-flex items-center gap-1">
        {text} <Lock aria-label="Chưa có dữ liệu" className="size-3" />
      </span>
    </TableHead>
  );
}

function Products({ o }: { o: Order }) {
  const customer = useOrderCustomer(o.customerId);
  const items: readonly OrderItem[] = o.items;
  const sum = (f: (i: OrderItem) => number) => items.reduce((n, i) => n + f(i), 0);
  const off = sum((i) => i.lineDiscount ?? 0);
  const goods = sum((i) => i.unitPrice * i.qty);
  const grams = items.some((i) => i.weightGrams === undefined) ? null : sum((i) => (i.weightGrams ?? 0) * i.qty);
  const num = "text-right tabular-nums";
  const wide = `${num} max-lg:hidden`;
  const discount = (n: number) =>
    n > 0 && <Money value={-n} className="text-st-orange-fg [&>span]:text-st-orange-fg" />;
  return (
    <Section
      title="Thống kê trạng thái đơn hàng của khách"
      className="flex flex-col gap-3"
      aside={
        <span className="lg:hidden">
          <LockedMenu items={["ĐVT", "IMEI", "VAT", "Mô tả"]} />
        </span>
      }
    >
      {customer.data !== undefined && <CustomerBar stats={customer.data.stats} />}
      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted hover:bg-muted">
              <TableHead className="pl-3">Sản phẩm</TableHead>
              <LockedHead text="ĐVT" />
              <TableHead className={wide}>Khối lượng</TableHead>
              <TableHead className={wide}>Giá bán</TableHead>
              <LockedHead text="IMEI" />
              <LockedHead text="VAT" />
              <TableHead className={num}>SL</TableHead>
              <TableHead className={wide}>Giảm giá</TableHead>
              <TableHead className={`${num} max-lg:pr-3`}>Thành tiền</TableHead>
              <LockedHead text="Mô tả" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {items.map((it) => (
              <TableRow key={it.id} className="hover:bg-transparent">
                <TableCell className="w-full py-2.5 pl-3 whitespace-normal">
                  <div className="flex items-center gap-3">
                    <Thumb src={thumbSrc(it.thumbnail)} className="size-12" />
                    <div className="min-w-0">
                      <div className="font-medium">{it.name}</div>
                      <div className="text-xs break-all text-foreground-mid">{it.sku}</div>
                      <div className="text-xs text-foreground-mid lg:hidden">
                        <Money value={it.unitPrice} />
                        {it.weightGrams !== undefined && ` · ${formatCount(it.weightGrams)} gram`}
                      </div>
                    </div>
                  </div>
                </TableCell>
                <TableCell className="max-lg:hidden" />
                <TableCell className={wide}>
                  {it.weightGrams !== undefined && `${formatCount(it.weightGrams)} gram`}
                </TableCell>
                <TableCell className={wide}>
                  <Money value={it.unitPrice} />
                </TableCell>
                <TableCell className="max-lg:hidden" />
                <TableCell className="max-lg:hidden" />
                <TableCell className={`${num} font-semibold`}>{formatCount(it.qty)}</TableCell>
                <TableCell className={wide}>{discount(it.lineDiscount ?? 0)}</TableCell>
                <TableCell className={`${num} max-lg:pr-3`}>
                  <Money value={it.unitPrice * it.qty - (it.lineDiscount ?? 0)} className="font-semibold" />
                  <div className="text-xs lg:hidden">{discount(it.lineDiscount ?? 0)}</div>
                </TableCell>
                <TableCell className="max-lg:hidden" />
              </TableRow>
            ))}
          </TableBody>
          <TableFooter>
            <TableRow className="hover:bg-transparent">
              <TableCell className="pl-3 font-semibold">Tổng</TableCell>
              <TableCell className="max-lg:hidden" />
              <TableCell className={wide}>{grams !== null && `${formatCount(grams)} gram`}</TableCell>
              <TableCell className={wide}>
                <Money value={goods} />
              </TableCell>
              <TableCell className="max-lg:hidden" />
              <TableCell className="max-lg:hidden" />
              <TableCell className={`${num} font-semibold`}>{formatCount(sum((i) => i.qty))}</TableCell>
              <TableCell className={wide}>{discount(off)}</TableCell>
              <TableCell className={`${num} max-lg:pr-3`}>
                <Money value={goods - off} className="text-base font-semibold" />
              </TableCell>
              <TableCell className="max-lg:hidden" />
            </TableRow>
          </TableFooter>
        </Table>
      </div>
    </Section>
  );
}

/** Tồn từng sản phẩm theo kho như Nhanh. Shop có một kho và máy chủ chưa đổi kho của đơn được nên nút khóa. */
function Warehouse({ o }: { o: Order }) {
  const stock = useItemStock(o.items, useOrderWarehouse(o));
  return (
    <Section
      title="Đổi kho hàng"
      aside={
        <Button variant="outline" size="sm" className="max-md:h-9" disabled>
          <ArrowLeftRight /> Đổi kho <Lock aria-label="Đang khóa" />
        </Button>
      }
    >
      <div className="overflow-hidden rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted hover:bg-muted">
              <TableHead className="pl-3">Kho</TableHead>
              <TableHead className="text-right">Đang xử lý</TableHead>
              {o.items.map((it) => (
                <TableHead key={it.id} className="h-auto min-w-40 py-2 text-right whitespace-normal">
                  <span className="block">{it.name}</span>
                  <span className="text-xs font-normal text-foreground-mid">{it.sku}</span>{" "}
                  <span className="text-xs text-st-red-fg">({formatCount(it.qty)})</span>
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            <TableRow className="hover:bg-transparent">
              <TableCell className="pl-3 font-medium">Elimaz</TableCell>
              <TableCell className="text-right text-muted-foreground">Chưa có</TableCell>
              {o.items.map((it, i) => {
                const hits: readonly VariantSearchHit[] = stock[i]?.data ?? [];
                const free = hits.find((h) => h.variantId === it.variantId)?.available;
                return (
                  <TableCell key={it.id} className="text-right tabular-nums">
                    {free === undefined ? <span className="text-muted-foreground">Chưa có</span> : formatCount(free)}
                  </TableCell>
                );
              })}
            </TableRow>
          </TableBody>
        </Table>
      </div>
    </Section>
  );
}
