// In đơn (plan việc 6): chọn kiểu, xem trước đúng bản sẽ in, bấm In mở hộp in của trình duyệt. Hộp in đóng lại thì hỏi
// đã in xong chưa (trình duyệt không cho biết bấm In hay Hủy); Đã in thì đơn chưa gửi hãng sang Đang đóng gói như Nhanh.
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Check, CircleAlert, Pencil, Printer, TriangleAlert, X } from "lucide-react";
import { toast } from "sonner";
import {
  getShipment,
  setPackingStatus,
  type Order,
  type Return,
  type SetPackingStatusRequest,
  type Shipment,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import {
  EmptyBlock,
  ErrorBlock,
  FullDialog,
  PERM,
  Popup,
  PopupBody,
  PopupFooter,
  Section,
  formatCount,
  usePerms,
} from "../../shared/khung";
import { isMasked } from "../../shared/phone";
import { shipmentKey } from "../shipping/useShipment";
import { DEFAULT_SHOP_NAME, orderValues, returnValues } from "../../shared/in/printData";
import { Paper, PrintPreview, printFrame } from "../../shared/in/PrintFrame";
import { ORDER_KINDS, RETURN_KIND_PRINT, type PrintKind, type Values } from "../../shared/in/printTemplates";
import { useFits, type Fits } from "../../shared/in/printFit";
import { usePrintTemplates, withShopTemplate } from "../../shared/in/shopTemplates";
import { senderOf, useShopProfile, type ShopProfile } from "../../shared/shopProfile";
import { cutText } from "./cutText";
import { failToast, sendAct } from "./orderActions";
import { OrderStatusBadge } from "./orderBits";
import { entityMeta, fetchOrder, orderKey } from "./orderData";

/** Shop, mẫu in của shop: có đủ mới in được. `gate`: đang tải hoặc lỗi, vẽ nó thay cho bản in. */
function useSheet(): { gate: ReactNode } | { shop: ShopProfile; base: boolean; kindOf: (k: PrintKind) => PrintKind } {
  const shop = useShopProfile();
  const templates = usePrintTemplates();
  // Không tải được mẫu của shop thì người in tự chọn dùng mẫu gốc, màn không tự lấy: phiếu ra sẽ khác mẫu shop đã sửa.
  const [base, setBase] = useState(false);
  if (shop.isLoading || (templates.isLoading && !base)) {
    return { gate: <Skeleton className="h-96 rounded-xl" aria-label="Đang tải mẫu in" /> };
  }
  // Không đọc được thông tin shop thì không in: phiếu ra sẽ trống người gửi.
  if (shop.data === undefined) {
    return { gate: <ErrorBlock error={shop.error} what="thông tin shop để in" onRetry={() => void shop.refetch()} /> };
  }
  if (templates.data === undefined && !base) {
    return {
      gate: (
        <EmptyBlock
          icon={CircleAlert}
          title="Chưa tải được mẫu in của shop"
          text={`${errorMessage(templates.error)}. In bằng mẫu gốc thì phiếu không có phần shop đã sửa.`}
          action={
            <div className="flex flex-wrap justify-center gap-2">
              <Button variant="outline" onClick={() => void templates.refetch()}>
                Thử lại
              </Button>
              <Button
                onClick={() => {
                  setBase(true);
                }}
              >
                In bằng mẫu gốc
              </Button>
            </div>
          }
        />
      ),
    };
  }
  const list = base ? null : (templates.data ?? null);
  return { shop: shop.data, base, kindOf: (k) => withShopTemplate(k, list) };
}

/** Mở màn Mẫu in đúng loại phiếu đang chọn; người không vào được màn đó thì không thấy. */
export function EditTemplateLink({ kind }: { kind?: PrintKind }) {
  const { can } = usePerms();
  if (!can("print.templates.read") || !can("print.templates.manage")) return null;
  return (
    <Button asChild variant="outline" size="sm" className="max-md:h-9">
      <Link to={`/cai-dat/mau-in${kind === undefined ? "" : `?loai=${kind.key}`}`}>
        <Pencil /> Sửa mẫu in
      </Link>
    </Button>
  );
}

export interface PrintJob {
  ready: readonly Order[];
  failed: number;
  shop: ShopProfile;
  /** Đang in bằng mẫu gốc vì không tải được mẫu của shop. */
  base: boolean;
  /** Loại phiếu với mẫu, số bản của shop. */
  kindOf: (k: PrintKind) => PrintKind;
  values: readonly Values[];
  /** Đơn sẽ sang Đang đóng gói sau khi in. */
  unsent: readonly Order[];
  busy: boolean;
  /** Hộp in vừa đóng: hỏi đã in xong chưa nếu có đơn cần đổi trạng thái. */
  afterPrint: () => void;
  /** Đang hỏi đã in xong chưa (AskPrinted). */
  asking: boolean;
  /** Trả lời: true là đã in, đơn đổi trạng thái; false là chưa in, đơn giữ nguyên. */
  answer: (printed: boolean) => void;
}

/** Đọc đơn để in và đổi trạng thái sau khi in. `gate`: đang tải hoặc không in được, vẽ nó thay cho màn in. */
export function usePrint(ids: readonly string[]): { gate: ReactNode } | PrintJob {
  const qc = useQueryClient();
  const { can } = usePerms();
  const orders = useQueries({
    queries: ids.map((id) => ({
      queryKey: orderKey(id),
      meta: entityMeta(id),
      queryFn: () => fetchOrder(id),
    })),
  });
  const shipIds = [...new Set(orders.flatMap((q) => q.data?.currentShipmentId ?? []))];
  const ships = useQueries({
    queries: shipIds.map((id) => ({
      queryKey: shipmentKey(id),
      queryFn: () => unwrap(getShipment({ path: { id } })),
    })),
  });
  const loaded = orders.flatMap((q) => q.data ?? []);
  const sheet = useSheet();
  const [asking, setAsking] = useState(false);
  const act = useWriteAction(sendAct);
  const pack = useWriteAction((key, body: SetPackingStatusRequest) =>
    unwrap(setPackingStatus({ body, headers: { "Idempotency-Key": key } })),
  );
  if ([...orders, ...ships].some((q) => q.isPending)) {
    return { gate: <Skeleton className="h-96 rounded-xl" aria-label="Đang tải đơn để in" /> };
  }
  if ("gate" in sheet) return sheet;
  const shipOf = (o: Order): Shipment | undefined => ships.find((q) => q.data?.id === o.currentShipmentId)?.data;
  // Đơn có vận đơn mà chưa đọc được mã thì không in: phiếu ra sẽ ghi sai là chưa gửi hãng.
  const ready = loaded.filter((o) => o.currentShipmentId === undefined || shipOf(o) !== undefined);
  if (ready.length === 0) {
    return {
      gate: (
        <ErrorBlock
          error={[...orders, ...ships].find((q) => q.isError)?.error}
          what="đơn để in"
          onRetry={() => {
            for (const q of [...orders, ...ships]) if (q.isError) void q.refetch();
          }}
        />
      ),
    };
  }
  // Như Nhanh: in đơn chưa gửi hãng thì đơn sang Đang đóng gói; đơn Mới được xác nhận trước.
  // Đơn chỉ đọc (ngoài phạm vi xem) thì in được nhưng không đổi trạng thái.
  const writable = ready.filter((o) => o.readOnly !== true);
  const fresh = can(PERM.orderConfirm) ? writable.filter((o) => o.label === "new") : [];
  const unsent = can(PERM.shipmentPack)
    ? [...writable.filter((o) => o.label === "confirmed" && o.currentShipmentId === undefined), ...fresh]
    : [];
  const toPacking = async () => {
    const ok: string[] = [];
    for (const o of unsent) {
      const c = o.label === "new" ? await act.run({ kind: "confirm", id: o.id, version: o.version ?? 0 }) : null;
      if (c === null || c.ok) ok.push(o.id);
      else failToast(`Chưa xác nhận được đơn ${o.code}`, c.error);
    }
    if (ok.length === 0) return;
    const r = await pack.run({ orderIds: ok, to: "picking" });
    if (r.ok) toast.success(`${formatCount(ok.length)} đơn chuyển sang Đang đóng gói`);
    else failToast("Đơn chưa chuyển được sang Đang đóng gói", r.error);
    void qc.invalidateQueries({ queryKey: queryKey("order.changed") });
  };
  return {
    ready,
    failed: ids.length - ready.length,
    ...sheet,
    values: ready.map((o) => orderValues(o, shipOf(o), sheet.shop)),
    unsent,
    busy: pack.pending || act.pending,
    afterPrint: () => {
      if (unsent.length > 0) setAsking(true);
    },
    asking: asking && unsent.length > 0,
    answer: (printed) => {
      setAsking(false);
      if (printed) void toPacking();
    },
  };
}

export const TEXT_MASKED_PRINT =
  "SĐT khách trên phiếu đang bị che, shipper sẽ không gọi được. Nhờ người có quyền xem SĐT in";

function MaskedPhoneWarning() {
  return (
    <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
      {TEXT_MASKED_PRINT}
    </p>
  );
}

/** Đo mọi khổ của các đơn sắp in, dùng cho câu báo in thiếu món. undefined: đang đo. */
export function useOrderFits(job: ReturnType<typeof usePrint>): Fits | undefined {
  return useFits("gate" in job ? [] : ORDER_KINDS.map(job.kindOf), "gate" in job ? [] : job.values);
}

/** Khổ đang chọn in thiếu món: chỉ báo, vẫn cho in. */
export function CutWarning({ text }: { text: string | null }) {
  if (text === null) return null;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span className="min-w-0 break-words">{text}</span>
    </p>
  );
}

export function PrintWarnings({ job }: { job: PrintJob }) {
  return (
    <>
      {job.ready.some((o) => isMasked(o.shipAddress?.phone ?? "")) && <MaskedPhoneWarning />}
      {job.failed > 0 && (
        <p role="alert" className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
          {formatCount(job.failed)} đơn chưa tải được nên không có trong bản in.
        </p>
      )}
      <ShopWarning shop={job.shop} warehouses={job.ready.map((o) => o.warehouseId)} />
      {job.base && <BaseWarning />}
    </>
  );
}

function BaseWarning() {
  return (
    <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
      Đang in bằng mẫu gốc của CRM, không có phần shop đã sửa.
    </p>
  );
}

/** Shop và kho của đơn chưa nhập đủ thông tin: nói trước khi in, kèm chỗ nhập. */
function ShopWarning({ shop, warehouses }: { shop: ShopProfile; warehouses: readonly (string | undefined)[] }) {
  const { can } = usePerms();
  const noName = shop.name.trim() === "";
  const from = warehouses.map((id) => senderOf(shop, id));
  const missing = [
    from.some((f) => f.phone === "") ? "SĐT" : "",
    from.some((f) => f.address === "") ? "địa chỉ" : "",
  ].filter((x) => x !== "");
  if (!noName && missing.length === 0) return null;
  return (
    <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
      {noName && `Chưa có tên shop, phiếu đang ghi ${DEFAULT_SHOP_NAME}. `}
      {missing.length > 0 && `Chưa có ${missing.join(", ")} của kho, chỗ đó trên phiếu để trống. `}
      {can("shop.settings.manage") ? (
        <Link to="/cai-dat/chung" className="font-semibold underline">
          Nhập ở Cài đặt chung
        </Link>
      ) : (
        "Nhờ Chủ shop nhập ở Cài đặt chung."
      )}
    </p>
  );
}

/** Câu của Nhanh: in xong đơn sang trạng thái nào. Đơn đã gửi hãng thì in không đổi trạng thái, không hiện. */
export function NextStatus({ job, many = false }: { job: PrintJob; many?: boolean }) {
  if (job.unsent.length === 0) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
      {many ? `${formatCount(job.unsent.length)} đơn` : "Đơn"} sẽ chuyển trạng thái thành
      <OrderStatusBadge o={{ label: "packing" }} />
    </p>
  );
}

/** Hỏi sau khi hộp in đóng: chỉ bấm Đã in thì đơn mới đổi trạng thái. */
export function AskPrinted({ job }: { job: PrintJob }) {
  if (!job.asking) return null;
  const [first] = job.unsent;
  const many = job.unsent.length > 1;
  const who = many ? `${formatCount(job.unsent.length)} đơn` : "Đơn";
  const notYet = () => {
    job.answer(false);
  };
  return (
    // dirty: bấm nhầm ra ngoài không tính là trả lời.
    <Popup
      icon={Printer}
      title="Đã in xong phiếu chưa?"
      text={many ? who : `Đơn ${first?.code ?? ""}`}
      dirty
      onClose={notYet}
    >
      <PopupBody>
        <dl className="flex flex-col gap-2 rounded-lg bg-muted px-3 py-2.5">
          <div className="flex gap-3">
            <dt className="w-16 shrink-0 text-foreground-mid">Đã in</dt>
            <dd className="flex flex-wrap items-center gap-x-2 gap-y-1">
              {who} chuyển sang <OrderStatusBadge o={{ label: "packing" }} />
            </dd>
          </div>
          <div className="flex gap-3">
            <dt className="w-16 shrink-0 text-foreground-mid">Chưa in</dt>
            <dd>{who} giữ nguyên trạng thái</dd>
          </div>
        </dl>
      </PopupBody>
      <PopupFooter
        cancel="Chưa in"
        confirm="Đã in"
        icon={Check}
        onCancel={notYet}
        onConfirm={() => {
          job.answer(true);
        }}
      />
    </Popup>
  );
}

function PrintPanel({ ids }: { ids: readonly string[] }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [kind, setKind] = useState<PrintKind>(ORDER_KINDS[1] ?? RETURN_KIND_PRINT);
  const job = usePrint(ids);
  const fits = useOrderFits(job);
  if ("gate" in job) return job.gate;
  const { ready } = job;
  const shown = job.kindOf(kind);
  const copies = shown.copies ?? 1;
  const many = ready.length > 1;
  return (
    <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <Section title="In phiếu gửi" className="flex flex-col gap-4" aside={<EditTemplateLink kind={kind} />}>
        <ToggleGroup
          type="single"
          variant="outline"
          spacing={2}
          aria-label="Kiểu in"
          className="grid w-full grid-cols-3 items-stretch"
          value={kind.key}
          onValueChange={(v) => {
            const k = ORDER_KINDS.find((x) => x.key === v);
            if (k !== undefined) setKind(k);
          }}
        >
          {ORDER_KINDS.map((k) => (
            <ToggleGroupItem
              key={k.key}
              value={k.key}
              className="h-auto flex-col justify-start gap-2 px-1.5 py-2.5 text-muted-foreground data-[state=on]:border-primary data-[state=on]:bg-primary-soft data-[state=on]:text-primary"
            >
              <Paper kind={k} />
              <span
                className={cn(
                  "text-xs leading-4 whitespace-normal text-foreground",
                  k.key === kind.key && "font-semibold text-primary-strong",
                )}
              >
                {k.text}
              </span>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <PrintWarnings job={job} />
        {fits !== undefined && <CutWarning text={cutText(ready, kind.key, fits)} />}
        <div className="flex flex-col gap-2">
          <Button
            size="lg"
            className="h-11 w-full"
            disabled={job.busy || fits === undefined}
            onClick={() => {
              printFrame(frame.current);
              job.afterPrint();
            }}
          >
            <Printer /> {many ? `In ${formatCount(ready.length)} đơn` : "In"}
          </Button>
          <NextStatus job={job} many={many} />
        </div>
      </Section>
      <Section
        title="Xem trước"
        className="p-3 md:p-4"
        aside={
          <span className="text-small text-foreground-mid">
            {kind.text}
            {copies > 1 && ` · ${many ? "mỗi đơn " : ""}${formatCount(copies)} bản`}
          </span>
        }
      >
        <PrintPreview kind={shown} values={job.values} frame={frame} />
      </Section>
      <AskPrinted job={job} />
    </div>
  );
}

function PrintShell({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <FullDialog title={title} text="Xem trước rồi in" onClose={onClose}>
      <div className="flex shrink-0 items-center justify-between gap-3 border-b bg-background px-4 py-2.5 md:px-6">
        <h2 className="text-2xl font-bold tracking-tight max-md:text-base">{title}</h2>
        <Button variant="ghost" size="icon-lg" aria-label="Đóng" onClick={onClose}>
          <X />
        </Button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-7xl p-4 md:p-6">{children}</div>
      </div>
    </FullDialog>
  );
}

export function PrintDialog({ ids, onClose }: { ids: readonly string[]; onClose: () => void }) {
  return (
    <PrintShell title={ids.length > 1 ? `In ${formatCount(ids.length)} đơn` : "In đơn"} onClose={onClose}>
      <PrintPanel ids={ids} />
    </PrintShell>
  );
}

export function PrintReturn({ r, onClose }: { r: Return; onClose: () => void }) {
  const sheet = useSheet();
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <PrintShell title={`In phiếu ${r.code}`} onClose={onClose}>
      <Section
        title={RETURN_KIND_PRINT.text}
        outer="mx-auto max-w-3xl"
        className="flex flex-col gap-3"
        aside={
          <span className="flex gap-2">
            <EditTemplateLink kind={RETURN_KIND_PRINT} />
            <Button
              disabled={"gate" in sheet}
              onClick={() => {
                printFrame(frame.current);
              }}
            >
              <Printer /> In
            </Button>
          </span>
        }
      >
        {"gate" in sheet ? (
          sheet.gate
        ) : (
          <>
            <ShopWarning shop={sheet.shop} warehouses={[undefined]} />
            {sheet.base && <BaseWarning />}
            {isMasked(r.customerPhone ?? "") && <MaskedPhoneWarning />}
            <PrintPreview kind={sheet.kindOf(RETURN_KIND_PRINT)} values={[returnValues(r, sheet.shop)]} frame={frame} />
          </>
        )}
      </Section>
    </PrintShell>
  );
}
