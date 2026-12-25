// In đơn (plan việc 6): chọn kiểu, xem trước đúng bản sẽ in, bấm In mở hộp in của trình duyệt. In xong, đơn Đã xác nhận
// mà chưa gửi hãng chuyển sang Đang đóng gói như Nhanh.
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode, type RefObject } from "react";
import { Link } from "react-router";
import { Printer, X } from "lucide-react";
import { toast } from "sonner";
import { getOrder, getShipment, setPackingStatus, type Order, type SetPackingStatusRequest } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import { ErrorBlock, FullDialog, LockedMenu, Section, formatCount, usePerms } from "../../shared/khung";
import { shipmentKey } from "../shipping/useShipment";
import { useShopProfile, type ShopProfile } from "../../shared/shopProfile";
import { failToast, sendAct } from "./orderActions";
import { OrderStatusBadge } from "./orderBits";
import { entityMeta, orderKey } from "./orderData";
import type { LabelShipment, ReturnRow } from "./pendingApi";
import { DEFAULT_SHOP_NAME, orderValues, returnValues } from "./printData";
import { ORDER_KINDS, RETURN_KIND_PRINT, printDoc, type PrintKind, type Values } from "./printTemplates";

const PX_PER_MM = 96 / 25.4;

/** Thu nhỏ cho vừa khung; giấy cuộn thì đặt chiều dài trang bằng nội dung. Gọi khi khung tải xong, trước khi in. */
export function fitFrame(f: HTMLIFrameElement, kind: PrintKind) {
  const doc = f.contentDocument;
  if (doc === null) return;
  const style = doc.createElement("style");
  const zoom = Math.min(1, f.clientWidth / (kind.width * PX_PER_MM + 24));
  let css = `@media screen{body{zoom:${zoom.toFixed(3)}}}`;
  // Giấy cuộn: mỗi phiếu một trang dài đúng bằng nội dung của nó.
  if (kind.page === "cuon") {
    [...doc.querySelectorAll<HTMLElement>(".to")].forEach((el, i) => {
      const n = String(i);
      const tall = String(Math.ceil(el.offsetHeight / PX_PER_MM) + 2);
      el.style.setProperty("page", `p${n}`);
      css += `@page p${n}{size:${String(kind.width)}mm ${tall}mm;margin:0}`;
    });
  }
  style.textContent = css;
  doc.head.append(style);
}

/** Khung xem trước, cũng chính là thứ đem in (`printFrame`). sandbox không cho chạy mã trong mẫu. */
function Preview({
  kind,
  values,
  frame,
}: {
  kind: PrintKind;
  values: readonly Values[];
  frame: RefObject<HTMLIFrameElement | null>;
}) {
  return (
    <iframe
      ref={frame}
      title="Xem trước bản in"
      sandbox="allow-same-origin allow-modals"
      srcDoc={printDoc(kind, values)}
      className="h-[65dvh] min-h-96 w-full rounded-lg border lg:h-[calc(100dvh-13.5rem)]"
      onLoad={(e) => {
        fitFrame(e.currentTarget, kind);
      }}
    />
  );
}

export const printFrame = (f: HTMLIFrameElement | null) => {
  f?.contentWindow?.focus();
  f?.contentWindow?.print();
};

/** Hình tờ giấy vẽ đúng tỷ lệ giữa các khổ, để chọn bằng mắt. */
export function Paper({ kind }: { kind: PrintKind }) {
  // Giấy cuộn không có chiều dài cố định: vẽ một phiếu thường gặp.
  const [w = 80, h = 150] = kind.page === "cuon" ? [] : kind.page.split(" ").map((x) => parseInt(x, 10));
  const bill = (n: number) => (
    <span key={n} className="flex min-h-0 flex-col gap-0.5 p-1">
      <span className="h-0.5 w-2/3 bg-current" />
      <span className="h-0.5 bg-current opacity-50" />
      <span className="min-h-0 flex-1 bg-current opacity-15" />
    </span>
  );
  return (
    <span className="flex h-14 items-center justify-center" aria-hidden>
      <span
        className={cn(
          "grid rounded-xs border border-current bg-background",
          kind.perSheet === 4 && "grid-cols-2 grid-rows-2",
        )}
        style={{ width: w * 0.18, height: h * 0.18 }}
      >
        {Array.from({ length: kind.perSheet }, (_, n) => bill(n))}
      </span>
    </span>
  );
}

export interface PrintJob {
  ready: readonly Order[];
  failed: number;
  shop: ShopProfile;
  values: readonly Values[];
  /** Đơn sẽ sang Đang đóng gói sau khi in. */
  unsent: readonly Order[];
  busy: boolean;
  afterPrint: () => void;
}

/** Đọc đơn để in và đổi trạng thái sau khi in. `gate`: đang tải hoặc không in được, vẽ nó thay cho màn in. */
export function usePrint(ids: readonly string[]): { gate: ReactNode } | PrintJob {
  const qc = useQueryClient();
  const { can } = usePerms();
  const orders = useQueries({
    queries: ids.map((id) => ({
      queryKey: orderKey(id),
      meta: entityMeta(id),
      queryFn: () => unwrap(getOrder({ path: { id } })),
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
  const shop = useShopProfile();
  const act = useWriteAction(sendAct);
  const pack = useWriteAction((key, body: SetPackingStatusRequest) =>
    unwrap(setPackingStatus({ body, headers: { "Idempotency-Key": key } })),
  );
  if ([...orders, ...ships].some((q) => q.isPending) || shop.isLoading) {
    return { gate: <Skeleton className="h-96 rounded-xl" aria-label="Đang tải đơn để in" /> };
  }
  // Không đọc được thông tin shop thì không in: phiếu ra sẽ trống người gửi.
  if (shop.data === undefined) return { gate: <ShopError shop={shop} /> };
  const sheetShop = shop.data;
  const shipOf = (o: Order): LabelShipment | undefined => ships.find((q) => q.data?.id === o.currentShipmentId)?.data;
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
  const fresh = can("order.confirm") ? ready.filter((o) => o.label === "new") : [];
  const unsent = can("fulfillment.pack")
    ? [...ready.filter((o) => o.label === "confirmed" && o.currentShipmentId === undefined), ...fresh]
    : [];
  const afterPrint = async () => {
    if (unsent.length === 0) return;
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
    shop: sheetShop,
    values: ready.map((o) => orderValues(o, shipOf(o), sheetShop)),
    unsent,
    busy: pack.pending || act.pending,
    afterPrint: () => void afterPrint(),
  };
}

export function PrintWarnings({ job }: { job: PrintJob }) {
  return (
    <>
      {job.failed > 0 && (
        <p role="alert" className="rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg">
          {formatCount(job.failed)} đơn chưa tải được nên không có trong bản in.
        </p>
      )}
      <ShopWarning shop={job.shop} />
    </>
  );
}

function ShopError({ shop }: { shop: { error: unknown; refetch: () => unknown } }) {
  return <ErrorBlock error={shop.error} what="thông tin shop để in" onRetry={() => void shop.refetch()} />;
}

/** Shop chưa nhập đủ thông tin: nói trước khi in, kèm chỗ nhập. */
function ShopWarning({ shop }: { shop: ShopProfile }) {
  const { can } = usePerms();
  const noName = shop.name.trim() === "";
  const missing = [shop.phone === "" ? "SĐT" : "", shop.address === "" ? "địa chỉ" : ""].filter((x) => x !== "");
  if (!noName && missing.length === 0) return null;
  return (
    <p role="alert" className="rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
      {noName && `Chưa có tên shop, phiếu đang ghi ${DEFAULT_SHOP_NAME}. `}
      {missing.length > 0 && `Chưa có ${missing.join(", ")} của shop, chỗ đó trên phiếu để trống. `}
      {can("shop.settings.manage") && can("fulfillment.settings.manage") ? (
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

function PrintPanel({ ids }: { ids: readonly string[] }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [kind, setKind] = useState<PrintKind>(ORDER_KINDS[1] ?? RETURN_KIND_PRINT);
  const job = usePrint(ids);
  if ("gate" in job) return job.gate;
  const { ready } = job;
  const many = ready.length > 1;
  return (
    <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
      <Section title="In phiếu gửi" className="flex flex-col gap-4" aside={<LockedMenu items={["Sửa mẫu in"]} />}>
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
        <div className="flex flex-col gap-2">
          <Button
            size="lg"
            className="h-11 w-full"
            disabled={job.busy}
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
        aside={<span className="text-small text-foreground-mid">{kind.text}</span>}
      >
        <Preview kind={kind} values={job.values} frame={frame} />
      </Section>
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

export function PrintReturn({ r, onClose }: { r: ReturnRow; onClose: () => void }) {
  const shop = useShopProfile();
  const frame = useRef<HTMLIFrameElement>(null);
  return (
    <PrintShell title={`In phiếu ${r.code}`} onClose={onClose}>
      <Section
        title={RETURN_KIND_PRINT.text}
        outer="mx-auto max-w-3xl"
        className="flex flex-col gap-3"
        aside={
          <Button
            disabled={shop.data === undefined}
            onClick={() => {
              printFrame(frame.current);
            }}
          >
            <Printer /> In
          </Button>
        }
      >
        {shop.data !== undefined ? (
          <>
            <ShopWarning shop={shop.data} />
            <Preview kind={RETURN_KIND_PRINT} values={[returnValues(r, shop.data)]} frame={frame} />
          </>
        ) : shop.isError ? (
          <ShopError shop={shop} />
        ) : (
          <Skeleton className="h-96 rounded-xl" aria-label="Đang tải thông tin shop" />
        )}
      </Section>
    </PrintShell>
  );
}
