// Nhận hàng hoàn của hãng /warehouse/returns/receive[/:returnId] (kế hoạch M3 Task 136, HV26, TD02, TD04; G11 Task 649;
// Task 729 làm lại trên khung). Trái: phiếu hoàn chờ nhận (listReturns: carrier_return và partial_delivery, status
// requested; tải theo con trỏ). Phải: thẻ nhận theo món dùng chung phần đếm Tốt / Hỏng / Thiếu với chi tiết đơn
// (useReceiveSplit). Hãng báo "đã hoàn về" chưa làm đổi tồn: tồn chỉ đổi khi bấm nhận.
// Task 729: giữ hai cột và "Tải thêm" của màn cũ (hai danh sách theo loại gộp một, thanh phân trang không hợp); bỏ nút
// hướng dẫn (khung chưa có).
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";
import {
  getOrder,
  getReturn,
  getShipment,
  listReturns,
  receiveReturn,
  type OrderItem,
  type ReceiveReturnRequest,
  type Return,
  type ReturnKind,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "cn";
import {
  Code,
  ErrorBlock,
  ErrorLine,
  LoadingLines,
  OneLine,
  PageHeader,
  Section,
  StatusBadge,
} from "../../shared/khung";
import { ORDER_TOPIC, orderKey, usePerms } from "../don/orderData";
import { useReceiveSplit } from "../don/ReceiveSplit";
import { QTY_KEYS, QTY_TEXT } from "../don/receiveRules";
import { TrackingScan } from "./TrackingScan";
import { carrierName } from "./warehouseRules";

const PAGE = 50;
const BASE = "/warehouse/returns/receive";

function usePending(kind: ReturnKind) {
  return useInfiniteQuery({
    queryKey: queryKey(ORDER_TOPIC, "returns", { kind, status: "requested" }),
    queryFn: ({ pageParam }) =>
      unwrap(
        listReturns({
          query: { kind, status: "requested", limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor,
  });
}

/** Đơn của phiếu (mã, dòng hàng); id rỗng thì chưa đọc. Cùng khóa với chi tiết đơn (tải lại theo order.changed). */
function useOrderOf(id: string) {
  return useQuery({ queryKey: orderKey(id), queryFn: () => unwrap(getOrder({ path: { id } })), enabled: id !== "" });
}

/** Vận đơn của phiếu (hãng, mã hãng, trạng thái); chỉ đọc khi có quyền fulfillment.read. */
function useShipment(id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: queryKey("fulfillment.shipment", id),
    queryFn: () => unwrap(getShipment({ path: { id: id ?? "" } })),
    enabled: enabled && id !== undefined,
  });
}

/** "Hãng mã"; bỏ mã khi trùng mã đơn hoặc tên hãng (tránh "DAM0001 · Hãng DAM0001"). */
const carrierLabel = (name: string, code: string, orderCode: string) =>
  code === orderCode || code === name ? name : `${name} ${code}`;

const itemCount = (r: Return) => r.items.reduce((s, i) => s + i.qty, 0);

/** Khối có tiêu đề, đọc được như một vùng (trình đọc màn hình, test). */
function Region({
  label,
  title,
  aside,
  children,
}: {
  label: string;
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className="min-w-0">
      <Section title={title} aside={aside}>
        {children}
      </Section>
    </section>
  );
}

function PendingRow({ ret, canShip, current }: { ret: Return; canShip: boolean; current: boolean }) {
  const order = useOrderOf(ret.orderId);
  const ship = useShipment(ret.shipmentId, canShip);
  const head = [order.data?.code ?? "…", ship.data === undefined ? null : carrierName(ship.data.carrierKey)]
    .filter((x) => x !== null)
    .join(" · ");
  const lines = `${String(ret.items.length)} dòng · ${String(itemCount(ret))} món`;
  const sub =
    ret.kind === "partial_delivery"
      ? `Giao một phần · ${String(itemCount(ret))} món về kho`
      : ship.data?.status === "returned"
        ? `${lines} · hãng báo đã hoàn về`
        : ship.data?.status === "returning"
          ? "Đang hoàn, hãng chưa báo về"
          : lines;
  return (
    <li className={cn("flex min-w-0 items-start gap-3 py-2", current && "bg-primary-soft")}>
      <Code className="shrink-0 pt-0.5 text-xs text-muted-foreground">{ret.code}</Code>
      <span className="flex min-w-0 flex-col">
        <Link
          className="truncate font-medium text-primary hover:underline"
          to={`${BASE}/${ret.id}`}
          aria-current={current ? "true" : undefined}
        >
          {head}
        </Link>
        <span className={cn("text-sm", ship.data?.status === "returning" && "text-muted-foreground")}>{sub}</span>
      </span>
    </li>
  );
}

function Received({ ret }: { ret: Return }) {
  const order = useOrderOf(ret.orderId);
  const skuOf = (id: string) => order.data?.items.find((i) => i.id === id)?.sku ?? "";
  return (
    <Region
      label={`Đã nhận · ${ret.code}`}
      title={`Nhận hàng hoàn · ${ret.code}`}
      aside={<StatusBadge hue="green">Đã nhận vào kho</StatusBadge>}
    >
      <ul className="flex min-w-0 flex-col divide-y">
        {ret.items.map((it) => (
          <li key={it.id} className="flex min-w-0 flex-col gap-1 py-2">
            <span className="flex min-w-0 items-baseline gap-2">
              <Code cut className="font-medium">
                {skuOf(it.orderItemId) || "Mã chưa có tên"}
              </Code>
              <span className="ml-auto shrink-0 text-xs">{`Gửi đi ${String(it.qty)}`}</span>
            </span>
            <span className="text-sm tabular-nums">
              {QTY_KEYS.map((k) => `${QTY_TEXT[k]} ${it[k] === undefined ? "—" : String(it[k])}`).join(" · ")}
            </span>
          </li>
        ))}
      </ul>
    </Region>
  );
}

function sendReceive(key: string, a: { returnId: string; req: ReceiveReturnRequest }): Promise<Return> {
  return unwrap(receiveReturn({ path: { returnId: a.returnId }, body: a.req, headers: { "Idempotency-Key": key } }));
}

/** Thẻ nhận một phiếu đang chờ: đếm Tốt / Hỏng / Thiếu từng dòng rồi Nhận vào kho (gửi version của phiếu). */
function ReceiveCard(p: {
  ret: Return;
  items: readonly OrderItem[];
  sub: string;
  pending: boolean;
  error: string | null;
  onReceive: (lines: ReceiveReturnRequest["lines"]) => void;
}) {
  const split = useReceiveSplit(p.ret, p.items);
  const problem = split.problem ?? p.error;
  return (
    <Region label={`Nhận hàng hoàn · ${p.ret.code}`} title={`Nhận hàng hoàn · ${p.ret.code}`}>
      <div className="flex min-w-0 flex-col gap-3">
        <OneLine className="text-sm text-muted-foreground" text={p.sub} />
        {split.body}
        {problem !== null && <ErrorLine text={problem} />}
        <div>
          <Button
            disabled={!split.ok || p.pending}
            onClick={() => {
              const lines = split.submit();
              if (lines !== null) p.onReceive(lines);
            }}
          >
            {p.pending ? "Đang nhận…" : "Nhận vào kho"}
          </Button>
        </div>
      </div>
    </Region>
  );
}

function ReceivePanel({ returnId, canShip }: { returnId: string; canShip: boolean }) {
  const qc = useQueryClient();
  const ret = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "return", returnId),
    queryFn: () => unwrap(getReturn({ path: { returnId } })),
  });
  const order = useOrderOf(ret.data?.orderId ?? "");
  const ship = useShipment(ret.data?.shipmentId, canShip);
  const write = useWriteAction(sendReceive);
  const failed = ret.error ?? order.error;
  if (failed !== null) {
    return (
      <ErrorBlock
        what="phiếu hoàn"
        {...(failed instanceof ApiError ? { requestId: failed.requestId } : {})}
        onRetry={() => {
          void ret.refetch();
          void order.refetch();
        }}
      />
    );
  }
  if (ret.data === undefined || order.data === undefined) return <LoadingLines />;
  const r = ret.data;
  if (r.status !== "requested") {
    return r.receivedAt !== undefined ? (
      <Received ret={r} />
    ) : (
      <Alert>
        <AlertTitle>{`Phiếu ${r.code} không còn chờ nhận.`}</AlertTitle>
      </Alert>
    );
  }
  const o = order.data;
  const sh = ship.data;
  const sub = [
    o.code,
    sh === undefined ? null : carrierLabel(carrierName(sh.carrierKey), sh.trackingCode ?? sh.code, o.code),
    `${String(itemCount(r))} món`,
  ]
    .filter((x) => x !== null)
    .join(" · ");
  return (
    <ReceiveCard
      key={`${r.id}:${String(r.version)}`}
      ret={r}
      items={o.items}
      sub={sub}
      pending={write.pending}
      error={write.message}
      onReceive={(lines) => {
        void (async () => {
          const res = await write.run({ returnId: r.id, req: { version: r.version, lines } });
          if (!res.ok) return;
          qc.setQueryData(queryKey(ORDER_TOPIC, "return", r.id), res.data);
          void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "returns") });
          void qc.invalidateQueries({ queryKey: orderKey(r.orderId) });
        })();
      }}
    />
  );
}

/** G11: tìm phiếu chờ nhận theo mã vận đơn; một phiếu thì nhảy thẳng tới, nhiều phiếu (mã trùng giữa hãng) thì liệt kê. */
function useTrackingLookup() {
  const navigate = useNavigate();
  const [state, setState] = useState<{ pending: boolean; error: string; found: Return[] }>({
    pending: false,
    error: "",
    found: [],
  });
  const lookup = (code: string) => {
    setState({ pending: true, error: "", found: [] });
    void (async () => {
      try {
        // Chỉ hai loại của hãng như danh sách bên dưới: phiếu khách trả / đổi hàng cũng có thể mang vận đơn gốc.
        const pages = await Promise.all(
          (["carrier_return", "partial_delivery"] as const).map((kind) =>
            unwrap(listReturns({ query: { trackingCode: code, kind, status: "requested", limit: 10 } })),
          ),
        );
        const items = pages.flatMap((p) => p.items);
        const only = items.length === 1 ? items[0] : undefined;
        if (items.length === 0) {
          setState({ pending: false, error: `Không có phiếu chờ nhận cho mã ${code}`, found: [] });
        } else if (only !== undefined) {
          setState({ pending: false, error: "", found: [] });
          void navigate(`${BASE}/${only.id}`);
        } else {
          setState({ pending: false, error: "", found: items });
        }
      } catch (e) {
        setState({ pending: false, error: errorMessage(e), found: [] });
      }
    })();
  };
  return { ...state, lookup };
}

export function ReturnReceiptPage() {
  const { returnId } = useParams();
  const scan = useTrackingLookup();
  const perms = usePerms();
  const canShip = perms.can("fulfillment.read");
  const carrier = usePending("carrier_return");
  const partial = usePending("partial_delivery");
  const lists = [carrier, partial];
  const err = lists.find((l) => l.isError)?.error;
  const loading = lists.some((l) => l.data === undefined && !l.isError);
  const rets = lists
    .flatMap((l) => l.data?.pages.flatMap((p) => p.items) ?? [])
    .sort((a, b) => b.code.localeCompare(a.code));
  const more = lists.some((l) => l.hasNextPage);
  const fetching = lists.some((l) => l.isFetchingNextPage);
  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-6">
      <PageHeader title="Nhận hàng hoàn" aside="Đếm từng món của kiện hoàn: Tốt / Hỏng / Thiếu." />
      <div className="grid min-w-0 gap-4 lg:grid-cols-5">
        <div className={cn("flex min-w-0 flex-col gap-4 lg:col-span-2", returnId !== undefined && "max-lg:hidden")}>
          <TrackingScan onCode={scan.lookup} pending={scan.pending} error={scan.error} />
          {scan.found.length > 0 && (
            <Region label="Phiếu khớp mã vận đơn" title="Nhiều phiếu khớp mã này">
              <ul className="flex flex-col divide-y">
                {scan.found.map((r) => (
                  <li key={r.id} className="py-2">
                    <Link className="font-medium text-primary hover:underline" to={`${BASE}/${r.id}`}>
                      {`${r.code} · ${r.trackingCode ?? ""}`}
                    </Link>
                  </li>
                ))}
              </ul>
            </Region>
          )}
          <Region
            label="Phiếu hoàn chờ nhận"
            title="Phiếu hoàn chờ nhận"
            aside={
              !loading && err === undefined ? (
                <span className="text-sm text-muted-foreground">{`${String(rets.length)}${more ? "+" : ""} phiếu`}</span>
              ) : undefined
            }
          >
            <div className="flex min-w-0 flex-col gap-2">
              {err !== undefined ? (
                <ErrorLine
                  text={errorMessage(err)}
                  action={
                    <Button size="sm" variant="outline" onClick={() => void Promise.all(lists.map((l) => l.refetch()))}>
                      Thử lại
                    </Button>
                  }
                />
              ) : loading ? (
                <LoadingLines rows={4} />
              ) : rets.length === 0 ? (
                <p className="text-muted-foreground">Không có phiếu hoàn nào chờ nhận.</p>
              ) : (
                <ul className="flex min-w-0 flex-col divide-y">
                  {rets.map((r) => (
                    <PendingRow key={r.id} ret={r} canShip={canShip} current={r.id === returnId} />
                  ))}
                </ul>
              )}
              {more && (
                <div>
                  <Button
                    variant="outline"
                    disabled={fetching}
                    onClick={() => {
                      for (const l of lists) if (l.hasNextPage) void l.fetchNextPage();
                    }}
                  >
                    {fetching ? "Đang tải…" : "Tải thêm"}
                  </Button>
                </div>
              )}
            </div>
          </Region>
          <Alert>
            <AlertTitle>Hãng báo "đã hoàn về shop" chưa làm đổi tồn.</AlertTitle>
            <AlertDescription>Tồn chỉ tăng khi kho đếm hàng và bấm "Nhận vào kho".</AlertDescription>
          </Alert>
        </div>
        <div className="flex min-w-0 flex-col gap-3 lg:col-span-3">
          {returnId === undefined ? (
            <p className="text-muted-foreground max-lg:hidden">
              Chọn một phiếu ở danh sách để đếm hàng và nhận vào kho.
            </p>
          ) : (
            <>
              <div className="lg:hidden">
                <Button variant="outline" size="sm" asChild>
                  <Link to={BASE}>Về danh sách phiếu</Link>
                </Button>
              </div>
              <ReceivePanel key={returnId} returnId={returnId} canShip={canShip} />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
