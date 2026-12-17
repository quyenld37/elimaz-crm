// Danh sách đơn /don (kế hoạch M2 Task M2-28; chuyển sang src/ui ở Task 564 theo docs/mockups/ux-2911/man-chinh.html mục 3).
// HV5: sáu nhóm của Nhanh có số đếm (API countOrders, 17 nhãn gộp ở màn), nhãn con khi chọn nhóm. HV14: chọn nhiều đơn rồi
// Xác nhận / Giao cho; máy chủ vẫn kiểm từng đơn. HV15: bấm mã đơn mở khung bên phải. Báo hiệu order.changed của đơn X:
// đơn X đang hiện thì chỉ đọc lại đúng dòng đó (tìm theo mã) và tô nền 5 giây; đơn X chưa hiện thì đọc đơn X, nhãn khớp
// bộ lọc mới tải lại trang đầu. Cả trang và số đếm tự tải lại mỗi 20 giây (lưới an toàn khi mất báo hiệu) và khi nối lại.
// Task 684 (ux-1212): thanh chọn nhiều chỉ hiện việc làm được cho các đơn đã chọn ("Xác nhận 2/4"); kết quả làm nhiều
// đơn ở khung BulkResult (mã đơn bấm mở khung làm việc); hỏi lại chỉ ở gửi SPX nhiều đơn và đã đóng gói nhiều đơn.
// Khung làm việc ghim bên phải (WorkPanel), đi lần lượt các đơn của tab đang xem.
// Task 693 (docs/mockups/ux-1412/luong-don.html bản 2): mỗi tab một bước. Tab Đóng gói chia 3 ô con (Chưa gửi hãng →
// Chờ đóng gói → Chờ SPX lấy, máy chủ đếm và lọc), mỗi ô chỉ có nút của việc đó; tab chỉ để xem (Đang chuyển trở đi,
// Tất cả) không có ô tích. Một chỗ bấm (usePickQueue): một đơn làm ở khung, từ hai đơn chỉ có thanh chọn nhiều.
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router";
import {
  cancelShipment,
  countOrders,
  createLabelBatch,
  getOrder,
  listOrders,
  listStaff,
  type CountOrdersData,
  type LabelBatchCreated,
  type ListOrdersData,
  type OrderLabel,
  type OrderListItem,
  type OrderPackStep,
  type OrderPage,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey, subscribeChanged } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import {
  type BulkAction,
  BulkBar,
  type BulkProblem,
  Button,
  buttonClass,
  Checkbox,
  cn,
  Count,
  type DataColumn,
  DataTable,
  FilterBar,
  FormDialog,
  Money,
  Notice,
  PageHeader,
  ProductThumb,
  Select,
  ShadButton,
  Stack,
  StatusChip,
  Tabs,
  TextField,
  usePickQueue,
  useWorkQueue,
  WorkSplit,
} from "../../ui";
import { displayPhone } from "../len-don/orderRules";
import { coverPicture } from "../products/productRules";
import {
  GROUP_KEYS,
  GROUP_TEXT,
  PACK_STEPS,
  PACK_STEP_TEXT,
  findGroup,
  groupParam,
  isAttention,
  rowChip,
  LABEL_TEXT,
  type OrderGroupKey,
} from "./labels";
import { ORDER_TOPIC, usePerms, useSources } from "./orderData";
import { sendAct } from "./orderActions";
import { LabelBatchDialog } from "../warehouse/LabelBatchDialog";
import { BulkReportView, pickingAction, shipIdsOf, usePackMany, type BulkReport } from "../warehouse/bulkPack";
import { noCarrierLabel } from "../warehouse/warehouseRules";
import { BulkShipDialog } from "./BulkShipDialog";
import { OrderQuickView } from "./OrderQuickView";
import { ORDERS_GUIDE } from "./guide";

const PAGE = 50;
const REFRESH_MS = 20_000;
const FLASH_MS = 5_000;
const DAY_MS = 86_400_000;
const VN_OFFSET_MS = 7 * 3_600_000;

type Range = "7d" | "today" | "yesterday" | "30d" | "all";
const RANGE_TEXT: Readonly<Record<Range, string>> = {
  "7d": "7 ngày qua",
  today: "Hôm nay",
  yesterday: "Hôm qua",
  "30d": "30 ngày qua",
  all: "Mọi ngày",
};
const RANGES: readonly Range[] = ["7d", "today", "yesterday", "30d", "all"];

const EMPTY_HINT: Partial<Readonly<Record<OrderLabel, string>>> = {
  cancel_requested: "Đơn đã gửi hãng mà bị hủy sẽ nằm ở đây cho tới khi hãng xác nhận.",
  awaiting_discount_approval: "Đơn giảm tay vượt mức của shop sẽ nằm ở đây chờ Chủ hoặc Quản lý duyệt.",
  draft: "Đơn nháp giữ hàng tới khi hết hạn rồi tự hủy.",
};

// 0 giờ (giờ Việt Nam) của ngày cách ngày của now `daysAgo` ngày.
function vnMidnight(now: number, daysAgo: number): number {
  return Math.floor((now + VN_OFFSET_MS) / DAY_MS) * DAY_MS - VN_OFFSET_MS - daysAgo * DAY_MS;
}

function rangeQuery(r: Range, now: number): { createdFrom?: string; createdTo?: string } {
  const iso = (ms: number) => new Date(ms).toISOString();
  switch (r) {
    case "7d":
      return { createdFrom: iso(vnMidnight(now, 6)) };
    case "today":
      return { createdFrom: iso(vnMidnight(now, 0)) };
    case "yesterday":
      return { createdFrom: iso(vnMidnight(now, 1)), createdTo: iso(vnMidnight(now, 0)) };
    case "30d":
      return { createdFrom: iso(vnMidnight(now, 29)) };
    case "all":
      return {};
  }
}

// useVnToday trả 0 giờ (giờ Việt Nam) của ngày hiện tại và tự đổi sang ngày mới đúng lúc qua nửa đêm, để bộ lọc "Hôm
// nay", "Hôm qua"… của màn mở lâu không lệch một ngày (review độc lập M2, D-03).
function useVnToday(): number {
  const [today, setToday] = useState(() => vnMidnight(Date.now(), 0));
  useEffect(() => {
    const t = setTimeout(
      () => {
        setToday(vnMidnight(Date.now(), 0));
      },
      Math.max(today + DAY_MS - Date.now(), 0) + 1_000,
    );
    return () => {
      clearTimeout(t);
    };
  }, [today]);
  return today;
}

type Query = NonNullable<ListOrdersData["query"]>;
type CountQuery = NonNullable<CountOrdersData["query"]>;

/** Giờ trong ngày chỉ ghi giờ; hôm qua ghi "Hôm qua"; ngày khác ghi ngày/tháng (mockup man-chinh mục 3). */
export function listTime(iso: string, today: number): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  if (t >= today) return shortTime(iso).split(" ")[0] ?? "";
  if (t >= today - DAY_MS) return "Hôm qua";
  return shortTime(iso).split(" ")[1] ?? "";
}

function replaceRow(data: InfiniteData<OrderPage> | undefined, row: OrderListItem) {
  if (data === undefined) return data;
  return { ...data, pages: data.pages.map((p) => ({ ...p, items: p.items.map((o) => (o.id === row.id ? row : o)) })) };
}

/** Nghe order.changed: đơn đang hiện → đọc lại đúng dòng; đơn chưa hiện mà nhãn khớp bộ lọc → tải lại danh sách. */
function useRowRefresh(key: QueryKey, labels: readonly OrderLabel[]) {
  const qc = useQueryClient();
  const [flash, setFlash] = useState<ReadonlySet<string>>(new Set());
  const ctx = useRef({ key, labels });
  useEffect(() => {
    ctx.current = { key, labels };
  });
  useEffect(() => {
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const mark = (id: string) => {
      setFlash((s) => new Set(s).add(id));
      const t = setTimeout(() => {
        timers.delete(t);
        setFlash((s) => {
          const n = new Set(s);
          n.delete(id);
          return n;
        });
      }, FLASH_MS);
      timers.add(t);
    };
    const refresh = async (id: string) => {
      const { key: k, labels: ls } = ctx.current;
      const data = qc.getQueryData<InfiniteData<OrderPage>>(k);
      const row = data?.pages.flatMap((p) => p.items).find((o) => o.id === id);
      try {
        if (row !== undefined) {
          const page = await unwrap(listOrders({ query: { q: row.code, limit: 1 } }));
          const fresh = page.items.find((o) => o.id === id);
          if (fresh === undefined) return;
          qc.setQueryData<InfiniteData<OrderPage>>(k, (d) => replaceRow(d, fresh));
          mark(id);
          return;
        }
        const o = await unwrap(getOrder({ path: { id } }));
        if (ls.length === 0 || (o.label !== undefined && ls.includes(o.label))) {
          void qc.invalidateQueries({ queryKey: k, exact: true });
        }
      } catch {
        // Đọc lại hỏng (mạng, đơn đã không còn quyền xem): lần tự tải lại 20 giây sẽ đúng lại.
      }
    };
    const off = subscribeChanged(qc, (e) => {
      if (e.topic === ORDER_TOPIC) {
        void refresh(e.entity.id);
        void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC, "counts") });
      }
    });
    return () => {
      off();
      for (const t of timers) clearTimeout(t);
    };
  }, [qc]);
  return flash;
}

// Dòng dưới tên khách (mockup mục 3): SĐT · "Nhận d/n" — d giao xong, n giao xong + hoàn của khách gốc (Task 593);
// khách chưa có đơn kết thúc thì không hiện phần nhận. Nhãn "Hay hoàn" là chip vàng cạnh tên (ux-0312, không đỏ).
function CustomerSub({ o }: { o: OrderListItem }) {
  const done = o.customerDeliveredCount ?? 0;
  const ended = done + (o.customerReturnedCount ?? 0);
  const parts = [
    o.shipPhone === undefined || o.shipPhone === "" ? "" : displayPhone(o.shipPhone),
    ended > 0 ? `Nhận ${String(done)}/${String(ended)}` : "",
  ].filter((x) => x !== "");
  if (parts.length === 0) return null;
  return <span className="small muted num o-sub-desk">{parts.join(" · ")}</span>;
}

// Dòng ba của thẻ điện thoại (ux-0312 don-b.html `.ocard`): "SĐT · n món · giờ"; laptop ẩn (đã có cột Món, Lúc).
function CardSub({ o, today }: { o: OrderListItem; today: number }) {
  const parts = [
    o.shipPhone === undefined || o.shipPhone === "" ? "" : displayPhone(o.shipPhone),
    `${String(o.itemCount)} món`,
    listTime(o.createdAt, today),
  ].filter((x) => x !== "");
  return (
    <span className="small muted num o-sub-ph" aria-hidden="true">
      {parts.join(" · ")}
    </span>
  );
}

// Luôn có ít nhất một ô ảnh (ô giữ chỗ khi dòng không có ảnh) rồi "+n" số dòng còn lại (ux-0312 don-b.html `.thumbs`).
function Thumbs({ o }: { o: OrderListItem }) {
  const shown = o.thumbnails ?? [];
  const lines = o.lineCount ?? shown.length;
  const holder = shown.length === 0 && lines > 0;
  const extra = lines - Math.max(shown.length, holder ? 1 : 0);
  return (
    <span className="o-thumbs">
      {shown.map((c) => {
        const pic = coverPicture(c);
        return <ProductThumb key={c.imageId} src={pic.kind === "ready" ? pic.src : undefined} alt="Ảnh món" />;
      })}
      {holder && <ProductThumb alt="Ảnh món" />}
      {extra > 0 && <span className="small muted num">{`+${String(extra)}`}</span>}
      {lines === 0 && <span className="small muted num">{`${String(o.itemCount)} món`}</span>}
    </span>
  );
}

function Collect({ o }: { o: OrderListItem }) {
  const paid = o.grandTotal - o.codAmount;
  return (
    <span className="o-cus o-collect">
      <Money amount={o.codAmount > 0 || paid <= 0 ? o.codAmount : o.grandTotal} />
      <span className="xs muted">{paid > 0 ? `Đã cọc ${formatDong(paid)}` : "COD"}</span>
    </span>
  );
}

// Mỗi nhãn con chỉ hiện một lần (dữ liệu lặp nhãn làm hai nút "Nháp" cùng lúc và trùng key).
const uniqueLabels = (l: readonly OrderLabel[] | undefined): readonly OrderLabel[] | undefined =>
  l === undefined ? undefined : [...new Set(l)];

const formatDong = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/gu, ".")} đ`;

// Đơn làm được từng việc của thanh chọn nhiều (máy chủ vẫn kiểm từng đơn).
const confirmable = (o: OrderListItem) =>
  (o.status === "new" || o.status === "draft") && o.pendingReason !== "discount_approval";
const sendable = (o: OrderListItem) => o.status === "confirmed" && o.shipment === undefined;
const waitsPickup = (o: OrderListItem) => o.shipment?.status === "awaiting_pickup";
const packable = (o: OrderListItem) => waitsPickup(o) && o.packingStatus !== "packed";
// In lại nhãn được cả khi đã đóng gói (ô Chờ SPX lấy, ⋯ In lại nhãn).
const printable = (o: OrderListItem) => waitsPickup(o) && o.shipment?.id !== undefined && !noCarrierLabel(o);

/** Tab chỉ để xem: không ô tích, không thanh chọn nhiều (Task 693, ca 12). */
const viewOnlyGroup = (g: OrderGroupKey | "all") => g !== "confirm" && g !== "pack";

/** Lý do một đơn chưa làm được, không bảo người dùng tải lại (danh sách tự cập nhật). */
function bulkReason(e: unknown): string {
  if (e instanceof ApiError && e.code === "version_conflict") return "Đơn vừa đổi ở chỗ khác. Mở đơn để xem bản mới.";
  return errorMessage(e);
}

/** "n đơn còn lại đã có vận đơn nên bỏ qua." cho hộp gửi SPX nhiều đơn. */
function skippedText(rest: readonly OrderListItem[]): string {
  if (rest.length === 0) return "";
  const shipped = rest.filter((o) => o.shipment !== undefined).length;
  const n = String(rest.length);
  if (shipped === rest.length) return `${n} đơn còn lại đã có vận đơn nên bỏ qua.`;
  if (shipped === 0) return `${n} đơn còn lại chưa xác nhận nên bỏ qua.`;
  return `${n} đơn còn lại bỏ qua (${String(shipped)} đã có vận đơn, ${String(rest.length - shipped)} chưa xác nhận).`;
}

export function OrderList() {
  const navigate = useNavigate();
  const openFull = (id: string) => {
    void navigate(`/don/${id}`);
  };
  const perms = usePerms();
  const sources = useSources();
  const qc = useQueryClient();
  // ?nhom=<nhóm> chọn nhóm lúc mở (Task 700: ô Việc cần làm của Tổng quan mở đúng nhóm); sai hay không có → Chờ xác nhận.
  const [sp] = useSearchParams();
  const [group, setGroup] = useState<OrderGroupKey | "all">(() => groupParam(sp.get("nhom")));
  const [sub, setSub] = useState<OrderLabel | "">("");
  const [q, setQ] = useState("");
  const [source, setSource] = useState("");
  const [careBy, setCareBy] = useState("");
  const [range, setRange] = useState<Range>("7d");
  const [dup, setDup] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [step, setStep] = useState<OrderPackStep>("to_send");
  const [unprinted, setUnprinted] = useState(false);
  const [shipping, setShipping] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelWhy, setCancelWhy] = useState("");
  const [assigning, setAssigning] = useState(false);
  const [assignee, setAssignee] = useState("");
  const [report, setReport] = useState<BulkReport | null>(null);
  const today = useVnToday();

  const base: CountQuery = {
    ...rangeQuery(range, today),
    ...(q === "" ? {} : { q }),
    ...(source === "" ? {} : { trafficSourceId: [source] }),
    ...(careBy === "" ? {} : { careBy }),
    ...(dup ? { duplicateSuspect: true } : {}),
  };
  const counts = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "counts", base),
    meta: { realtimeManual: true },
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(countOrders({ query: base })),
  });
  // Nhãn con của nhóm lấy từ câu đếm của máy chủ (Task 635); chưa có số đếm thì chưa gọi danh sách nhóm đó.
  const groupLabels: readonly OrderLabel[] | undefined =
    group === "all" ? [] : uniqueLabels(findGroup(counts.data, group)?.labels);
  const isPack = group === "pack";
  const viewOnly = viewOnlyGroup(group);
  const labels: readonly OrderLabel[] = sub === "" || isPack ? (groupLabels ?? []) : [sub];
  const query: Query = {
    ...base,
    ...(isPack
      ? { packStep: step, ...(step === "to_pack" && unprinted ? { labelPrinted: false } : {}) }
      : labels.length === 0
        ? {}
        : { label: [...labels] }),
    limit: PAGE,
  };
  const key = queryKey(ORDER_TOPIC, "list", query);
  const list = useInfiniteQuery({
    queryKey: key,
    enabled: groupLabels !== undefined,
    meta: { realtimeManual: true },
    refetchInterval: REFRESH_MS,
    // "" là trang đầu (chưa có con trỏ).
    initialPageParam: "",
    getNextPageParam: (last: OrderPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listOrders({ query: { ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
  });
  const flash = useRowRefresh(key, labels);
  const rows = list.data?.pages.flatMap((p) => p.items);
  const work = useWorkQueue((rows ?? []).map((o) => o.id));
  const peek = work.current;
  const pick = usePickQueue(work);
  const selected = pick.selected;
  const setSelected = pick.change;

  const countOf = (l: OrderLabel) => counts.data?.labels.find((x) => x.label === l)?.count;

  const canStaff = perms.can("identity.users.manage");
  const staff = useQuery({
    queryKey: queryKey("identity.staff"),
    enabled: canStaff,
    queryFn: () => unwrap(listStaff()),
  });

  // Thao tác nhiều đơn: mỗi đơn đọc lại version rồi ghi, lần lượt; máy chủ kiểm từng đơn.
  const bulk = useWriteAction(sendAct);
  // In phiếu hàng loạt (Task 594, HV14): vận đơn hiện hành của các đơn đã chọn; đơn chưa có vận đơn bị bỏ qua.
  const printLabels = useWriteAction((key: string, shipmentIds: string[]) =>
    unwrap(createLabelBatch({ body: { shipmentIds }, headers: { "Idempotency-Key": key } })),
  );
  const [printed, setPrinted] = useState<{ created: LabelBatchCreated; rows: OrderListItem[] } | null>(null);
  const chosenRows = (rows ?? []).filter((r) => selected.has(r.id));
  const toPrint = chosenRows.filter(printable);
  const toConfirm = chosenRows.filter(confirmable);
  const toSend = chosenRows.filter(sendable);
  const toPack = chosenRows.filter(packable);
  const toCancel = chosenRows.filter(waitsPickup);
  async function runPrintLabels() {
    setReport(null);
    const r = await printLabels.run(shipIdsOf(toPrint));
    if (r.ok) setPrinted({ created: r.data, rows: toPrint });
  }
  // Đã đóng gói (ca 15): nhiều đơn thì hỏi lại (máy chủ chỉ cho đi tới); một đơn chạy luôn.
  const pack = usePackMany();
  async function runPack() {
    const out = await pack.run("packed", toPack);
    if (out === null) return;
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
    setReport(out.report);
    const items = out.items ?? [];
    setSelected(
      (cur) => new Set([...cur].filter((id) => !items.some((x) => x.orderId === id && x.result !== "not_allowed"))),
    );
  }
  const [busy, setBusy] = useState(false);
  async function runBulk(kind: "confirm" | "assign") {
    const ids = kind === "confirm" ? toConfirm.map((o) => o.id) : [...selected];
    const codeOf = (id: string) => rows?.find((r) => r.id === id)?.code ?? id;
    let done = 0;
    const failed: BulkProblem[] = [];
    const left = new Set(selected);
    setBusy(true);
    setReport(null);
    for (const id of ids) {
      try {
        const o = await unwrap(getOrder({ path: { id } }));
        const version = o.version ?? 0;
        const r = await bulk.run(
          kind === "confirm"
            ? { kind: "confirm", id, version }
            : { kind: "update", id, req: { version, careBy: assignee } },
        );
        if (r.ok) {
          done += 1;
          left.delete(id);
        } else {
          failed.push({ key: id, code: codeOf(id), reason: bulkReason(r.error) });
        }
      } catch (e) {
        failed.push({ key: id, code: codeOf(id), reason: bulkReason(e) });
      }
    }
    setBusy(false);
    setSelected(left);
    setReport({
      done: done > 0 ? `${kind === "confirm" ? "Đã xác nhận" : "Đã giao"} ${String(done)} đơn.` : null,
      problems: failed,
    });
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  }

  // Hủy vận đơn nhiều đơn (Task 693, ca 13): hỏi lại một lần kèm lý do (máy chủ bắt buộc), mỗi vận đơn một lần gọi,
  // kết quả từng đơn ở khung kết quả; đơn hủy xong về ô Chưa gửi hãng với chip "Cần gửi lại".
  const cancelShip = useWriteAction((key: string, b: { id: string; reason: string }) =>
    unwrap(cancelShipment({ path: { id: b.id }, body: { reason: b.reason }, headers: { "Idempotency-Key": key } })),
  );
  async function runCancelShip(reason: string) {
    let done = 0;
    let asked = 0;
    const failed: BulkProblem[] = [];
    const gone = new Set<string>();
    setBusy(true);
    setReport(null);
    for (const o of toCancel) {
      const sid = o.shipment?.id;
      if (sid === undefined) continue;
      const r = await cancelShip.run({ id: sid, reason });
      if (r.ok) {
        // Hãng xác nhận ngay → đã hủy; còn lại là yêu cầu hủy chờ hãng (SPX tay, gọi hãng chạy nền).
        if (r.data.status === "cancelled") done += 1;
        else asked += 1;
        gone.add(o.id);
      } else {
        failed.push({ key: o.id, code: o.code, reason: bulkReason(r.error) });
      }
    }
    setBusy(false);
    setSelected((cur) => new Set([...cur].filter((id) => !gone.has(id))));
    const parts = [
      done > 0 ? `Đã hủy ${String(done)} vận đơn, đơn về "Chưa gửi hãng" để gửi lại.` : "",
      asked > 0 ? `Đã gửi yêu cầu hủy ${String(asked)} vận đơn, chờ hãng xác nhận rồi đơn mới về "Chưa gửi hãng".` : "",
    ].filter((x) => x !== "");
    setReport({ done: parts.length > 0 ? parts.join(" ") : null, problems: failed });
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  }

  const resetSelection = pick.clear;
  // Vào tab Đóng gói: mở ô đầu tiên còn đơn (ca 11), không thì Chưa gửi hãng.
  const stepCount = (st: OrderPackStep) => counts.data?.packSteps?.find((x) => x.step === st)?.count;
  const pickStep = (st: OrderPackStep) => {
    setStep(st);
    setUnprinted(false);
    resetSelection();
  };
  const pickGroup = (g: OrderGroupKey | "all") => {
    setGroup(g);
    setSub("");
    if (g === "pack") {
      setStep(PACK_STEPS.find((st) => (stepCount(st) ?? 0) > 0) ?? "to_send");
      setUnprinted(false);
    }
    resetSelection();
  };
  const groupText = group === "all" ? "Tất cả" : GROUP_TEXT[group];
  const labelName = isPack ? PACK_STEP_TEXT[step] : sub === "" ? groupText : LABEL_TEXT[sub];

  // Nút của thanh chọn nhiều theo tab, ô con (Task 693, ca 10, 11): một nút chính, việc ít dùng vào ⋯.
  const assignAct: BulkAction[] = perms.can("order.update")
    ? [
        {
          label: "Giao cho…",
          more: true,
          onClick: () => {
            setAssigning(true);
          },
        },
      ]
    : [];
  const printAct = (again: boolean): BulkAction[] =>
    perms.can("fulfillment.print")
      ? [
          {
            label: again ? "In lại nhãn" : "In nhãn",
            count: toPrint.length,
            more: again,
            onClick: () => void runPrintLabels(),
          },
        ]
      : [];
  const cancelShipAct: BulkAction[] = perms.can("fulfillment.cancel")
    ? [
        {
          label: "Hủy vận đơn",
          count: toCancel.length,
          more: true,
          variant: "danger-line",
          onClick: () => {
            setCancelWhy("");
            setCancelling(true);
          },
        },
      ]
    : [];
  const bulkActions: BulkAction[] =
    group === "confirm"
      ? [
          ...(perms.can("order.confirm")
            ? [
                {
                  label: "Xác nhận",
                  count: toConfirm.length,
                  variant: "primary" as const,
                  onClick: () => void runBulk("confirm"),
                },
              ]
            : []),
          ...assignAct,
        ]
      : !isPack
        ? []
        : step === "to_send"
          ? [
              ...(perms.can("fulfillment.ship")
                ? [
                    {
                      label: "Gửi SPX",
                      count: toSend.length,
                      variant: "primary" as const,
                      onClick: () => {
                        setReport(null);
                        setShipping(true);
                      },
                    },
                  ]
                : []),
              ...assignAct,
            ]
          : step === "to_pack"
            ? [
                ...printAct(false),
                ...(perms.can("fulfillment.pack")
                  ? [
                      {
                        label: "Đã đóng gói",
                        count: toPack.length,
                        variant: "primary" as const,
                        onClick: () => void runPack(),
                      },
                    ]
                  : []),
                ...(perms.can("fulfillment.print") ? [pickingAction(chosenRows, "")] : []),
                ...assignAct,
                ...cancelShipAct,
              ]
            : [...printAct(true), ...assignAct, ...cancelShipAct];

  // Dòng nguồn dưới mã đơn (ux-0312 don-b.html: "Facebook · Live"): tên nguồn đơn · kênh.
  const sourceLine = (o: OrderListItem) =>
    [sources.nameOf(o.trafficSourceId), o.channel === "manual" ? "Nhập tay" : (o.channel ?? "")]
      .filter((x) => x !== "")
      .join(" · ");
  const columns: DataColumn<OrderListItem>[] = [
    {
      key: "code",
      header: "Đơn",
      phone: "title",
      cell: (o) => (
        <span className="o-code">
          <span className="o-code-top">
            <ShadButton
              variant="ghost"
              type="button"
              className={cn(
                "inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent",
                cn(buttonClass("text", "sm"), "num o-code-btn"),
              )}
              onClick={() => {
                pick.open(o.id);
              }}
            >
              {o.code}
            </ShadButton>
            {o.duplicateSuspect && <StatusChip tone="danger">Nghi trùng</StatusChip>}
          </span>
          {sourceLine(o) !== "" && <span className="small muted o-src">{sourceLine(o)}</span>}
        </span>
      ),
    },
    {
      key: "customer",
      header: "Khách",
      phone: "meta",
      cell: (o) => (
        <span className="o-cus">
          <span className="o-name">
            <span className="ellip" title={o.customerName}>
              {o.customerName}
            </span>
            {o.customerOftenReturns === true && <StatusChip tone="attention">Hay hoàn</StatusChip>}
          </span>
          <CustomerSub o={o} />
          <CardSub o={o} today={today} />
        </span>
      ),
    },
    { key: "items", header: "Món", phone: "hide", cell: (o) => <Thumbs o={o} /> },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      cell: (o) => {
        const c = rowChip({
          ...o,
          ...(o.shipment === undefined
            ? {}
            : {
                labelPrinted: o.shipment.labelPrintedAt !== undefined,
                cancelPending: o.shipment.status === "cancel_requested",
              }),
        });
        return <StatusChip tone={c.tone}>{c.text}</StatusChip>;
      },
    },
    { key: "collect", header: "Thu khách", phone: "value", cell: (o) => <Collect o={o} />, align: "right" },
    {
      key: "care",
      header: "Phụ trách",
      phone: "hide",
      // Tên dài cắt "…" (bộ kiểm check-ui báo bảng rộng 2.450px khi tên người phụ trách 120 ký tự).
      cell: (o) =>
        o.careBy === undefined ? (
          <span className="muted">Chưa giao ai</span>
        ) : (
          <span className="ellip o-care" title={o.careBy.name}>
            {o.careBy.name}
          </span>
        ),
    },
    {
      key: "at",
      header: "Lúc",
      phone: "hide",
      cell: (o) => <span className="num nowrap">{listTime(o.createdAt, today)}</span>,
    },
  ];

  // Khung làm việc mở (ca 4): danh sách ẩn cột Món, Phụ trách, Lúc cho đủ chỗ.
  const HIDE_WHEN_OPEN: ReadonlySet<string> = new Set(["items", "care", "at"]);
  const shownColumns = peek === null ? columns : columns.filter((c) => !HIDE_WHEN_OPEN.has(c.key));

  const chips = [
    ...(source === "" ? [] : [{ key: "source", label: `Nguồn: ${sources.nameOf(source)}` }]),
    ...(careBy === "" ? [] : [{ key: "care", label: `Phụ trách: ${careName(careBy, perms.userId, staff.data)}` }]),
    ...(dup ? [{ key: "dup", label: "Nghi trùng" }] : []),
  ];
  const clearChip = (k: string) => {
    if (k === "source") setSource("");
    if (k === "care") setCareBy("");
    if (k === "dup") setDup(false);
  };

  const updated =
    list.dataUpdatedAt > 0
      ? `Cập nhật ${new Date(list.dataUpdatedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · tự làm mới mỗi 20 giây`
      : undefined;
  const groupCount = group === "all" ? undefined : findGroup(counts.data, group)?.count;

  return (
    <div className="o-list o-fb">
      <Stack gap="lg">
        <PageHeader
          guide={ORDERS_GUIDE}
          title="Đơn hàng"
          {...(updated === undefined ? {} : { meta: <span className="num">{updated}</span> })}
          actions={
            <>
              {perms.can("order.create") && (
                <Button variant="primary" to="/don/moi">
                  Lên đơn
                </Button>
              )}
            </>
          }
        />
        <Stack gap="md">
          <Tabs
            label="Nhóm đơn"
            value={group}
            onChange={(k) => {
              pickGroup(GROUP_KEYS.find((g) => g === k) ?? "all");
            }}
            tabs={[
              ...GROUP_KEYS.map((g) => {
                const n = findGroup(counts.data, g)?.count;
                return { key: g, label: GROUP_TEXT[g], ...(n === undefined ? {} : { count: n }) };
              }),
              { key: "all", label: "Tất cả", ...(counts.data === undefined ? {} : { count: counts.data.total }) },
            ]}
          />
          <FilterBar
            search={{
              label: "Tìm đơn",
              placeholder: "Mã đơn (DH…), SĐT hoặc 4 số cuối, tên khách",
              onSearch: (v) => {
                setQ(v.trim());
                resetSelection();
              },
            }}
            filterCount={chips.length}
            filtersOpen={filtersOpen}
            onToggleFilters={() => {
              setFiltersOpen((v) => !v);
            }}
            chips={chips}
            onRemoveChip={clearChip}
            onClearAll={() => {
              setSource("");
              setCareBy("");
              setRange("7d");
              setDup(false);
            }}
            extra={
              <div className="o-range">
                <Select
                  label="Kỳ"
                  value={range}
                  onChange={(v) => {
                    const r = RANGES.find((x) => x === v);
                    if (r !== undefined) setRange(r);
                  }}
                  options={RANGES.map((r) => ({ value: r, label: RANGE_TEXT[r] }))}
                />
              </div>
            }
            panel={
              <div className="o-filters">
                <Select
                  label="Nguồn đơn"
                  value={source}
                  onChange={setSource}
                  options={[
                    { value: "", label: "Mọi nguồn" },
                    ...sources.items.map((s) => ({ value: s.id, label: s.name })),
                  ]}
                />
                <Select
                  label="Người phụ trách"
                  value={careBy}
                  onChange={setCareBy}
                  options={[{ value: "", label: "Mọi người" }, ...staffOptions(staff.data, perms.userId, "Của tôi")]}
                />
                <Checkbox label="Nghi trùng" checked={dup} onChange={setDup} />
              </div>
            }
          />
          {/* H1 (chủ shop duyệt 03/12): hàng lọc nhanh theo nhãn của nhóm đang chọn, một chạm là lọc; nhãn lấy từ câu đếm. */}
          {isPack && (
            <div className="o-quick" role="group" aria-label="Bước trong nhóm Đóng gói">
              {PACK_STEPS.map((st) => {
                const n = stepCount(st);
                return (
                  <ShadButton
                    variant="ghost"
                    key={st}
                    type="button"
                    className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent o-qchip"
                    aria-pressed={step === st}
                    onClick={() => {
                      pickStep(st);
                    }}
                  >
                    {PACK_STEP_TEXT[st]}
                    {n !== undefined && (
                      <>
                        {" "}
                        <Count n={n} />
                      </>
                    )}
                  </ShadButton>
                );
              })}
              {step === "to_pack" && (
                <ShadButton
                  variant="ghost"
                  type="button"
                  className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent o-qchip o-qchip-end"
                  aria-pressed={unprinted}
                  onClick={() => {
                    setUnprinted((v) => !v);
                    resetSelection();
                  }}
                >
                  Chưa in nhãn
                  {counts.data?.toPackUnprinted !== undefined && (
                    <>
                      {" "}
                      <Count n={counts.data.toPackUnprinted} alert={counts.data.toPackUnprinted > 0} />
                    </>
                  )}
                </ShadButton>
              )}
            </div>
          )}
          {group !== "all" && !isPack && (
            <div className="o-quick" role="group" aria-label={`Nhãn trong nhóm ${groupText}`}>
              <ShadButton
                variant="ghost"
                type="button"
                className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent o-qchip"
                aria-pressed={sub === ""}
                onClick={() => {
                  setSub("");
                  resetSelection();
                }}
              >
                Tất cả
                {groupCount !== undefined && (
                  <>
                    {" "}
                    <Count n={groupCount} />
                  </>
                )}
              </ShadButton>
              {(groupLabels ?? []).map((l) => {
                const n = countOf(l);
                const red = isAttention(l) && (n ?? 0) > 0;
                return (
                  <ShadButton
                    variant="ghost"
                    key={l}
                    type="button"
                    className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent o-qchip"
                    aria-pressed={sub === l}
                    onClick={() => {
                      setSub(sub === l ? "" : l);
                      resetSelection();
                    }}
                  >
                    {LABEL_TEXT[l]}
                    {n !== undefined && (
                      <>
                        {" "}
                        <Count n={n} alert={red} />
                      </>
                    )}
                    {red && <span className="sr-only"> cần xử lý</span>}
                  </ShadButton>
                );
              })}
            </div>
          )}
          <BulkBar
            count={viewOnly ? 0 : pick.many}
            noun="đơn"
            busy={busy || printLabels.pending || pack.pending}
            onClear={resetSelection}
            actions={bulkActions}
          />
          {printLabels.error !== null && <Notice tone="warn">{errorMessage(printLabels.error)}</Notice>}
          {printed !== null && (
            <LabelBatchDialog
              created={printed.created}
              rows={printed.rows}
              canReadAccounts={perms.can("fulfillment.carrier_accounts.read")}
              onClose={() => {
                setPrinted(null);
                printLabels.reset();
              }}
            />
          )}
          <BulkReportView
            report={report}
            onOpen={pick.open}
            onClose={() => {
              setReport(null);
            }}
          />

          {/* D3: bấm bất kỳ chỗ nào trên dòng (trừ ô tích, nút, liên kết) mở khung xem nhanh; DataTable chưa có onRowClick
          (xem "Việc phát hiện thêm" của Task 638), nên bắt ở khung bọc rồi bấm hộ nút mã đơn của dòng đó. */}
          <WorkSplit
            open={peek !== null}
            panel={
              peek !== null && (
                <OrderQuickView
                  key={peek}
                  id={peek}
                  queue={work}
                  where={labelName}
                  row={rows?.find((o) => o.id === peek)}
                />
              )
            }
          >
            <div
              onClick={(e) => {
                const t = e.target;
                if (!(t instanceof Element) || t.closest("input, button, a, label, [role='menu']") !== null) return;
                t.closest("tbody tr")?.querySelector<HTMLButtonElement>(".o-code button")?.click();
              }}
            >
              <DataTable<OrderListItem>
                caption="Danh sách đơn"
                columns={shownColumns}
                rows={rows}
                rowKey={(o) => o.id}
                loading={list.isPending}
                loadingLabel="Đang tải đơn"
                refreshing={busy}
                error={
                  list.isError ? list.error : groupLabels === undefined && counts.isError ? counts.error : undefined
                }
                onRetry={() => void (list.isError ? list.refetch() : counts.refetch())}
                {...(viewOnly
                  ? {}
                  : { selection: { selected, onChange: setSelected, rowLabel: (o) => `Chọn đơn ${o.code}` } })}
                rowClass={(o) =>
                  [o.id === peek ? "is-open" : "", flash.has(o.id) ? "ui-dt-flash" : ""]
                    .filter((x) => x !== "")
                    .join(" ") || undefined
                }
                rowActions={(o) => [
                  {
                    label: "Xem nhanh",
                    icon: "view",
                    onSelect: () => {
                      pick.open(o.id);
                    },
                  },
                  {
                    label: "Mở trang đầy đủ",
                    onSelect: () => {
                      openFull(o.id);
                    },
                  },
                ]}
                actionsLabel={(o) => `Thao tác ${o.code}`}
                empty={
                  q === ""
                    ? {
                        title:
                          sub === "" && group === "all"
                            ? "Không có đơn nào"
                            : isPack
                              ? `Không có đơn "${PACK_STEP_TEXT[step]}"`
                              : `Không có đơn ${groupOrLabel(sub, groupText)}`,
                        text:
                          (sub === "" || isPack ? undefined : EMPTY_HINT[sub]) ??
                          `Chưa có đơn nào trong ${RANGE_TEXT[range].toLowerCase()}.`,
                      }
                    : {
                        title: "Không tìm thấy đơn nào",
                        text:
                          range === "all"
                            ? `Không có đơn khớp "${q}".`
                            : `Không có đơn khớp "${q}" trong ${RANGE_TEXT[range].toLowerCase()}.`,
                        ...(range === "all"
                          ? {}
                          : {
                              action: {
                                label: "Tìm trong mọi ngày",
                                onClick: () => {
                                  setRange("all");
                                },
                              },
                            }),
                      }
                }
                more={
                  rows !== undefined && rows.length > 0
                    ? {
                        shown: rows.length,
                        hasMore: list.hasNextPage,
                        noun: `đơn mới nhất của "${labelName}"`,
                        step: PAGE,
                        loading: list.isFetchingNextPage,
                        onMore: () => void list.fetchNextPage(),
                      }
                    : undefined
                }
              />
            </div>
          </WorkSplit>
        </Stack>
      </Stack>

      {shipping && (
        <BulkShipDialog
          rows={toSend}
          skippedText={skippedText(chosenRows.filter((o) => !sendable(o)))}
          onClose={() => {
            setShipping(false);
          }}
          onDone={(r) => {
            setShipping(false);
            setSelected((cur) => new Set([...cur].filter((id) => !r.sent.includes(id))));
            setReport({
              done: r.sent.length > 0 ? `Đã gửi SPX ${String(r.sent.length)} đơn.` : null,
              problems: r.problems,
            });
            void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
          }}
        />
      )}

      <FormDialog
        open={cancelling}
        onClose={() => {
          setCancelling(false);
        }}
        title={`Hủy ${String(toCancel.length)} vận đơn?`}
        submitLabel={`Hủy ${String(toCancel.length)} vận đơn`}
        submitVariant="danger"
        submitDisabledReason={cancelWhy.trim() === "" ? "Ghi lý do" : undefined}
        onSubmit={() => {
          setCancelling(false);
          void runCancelShip(cancelWhy.trim());
        }}
      >
        <Stack gap="sm">
          <p>
            {`${toCancel.map((o) => o.code).join(", ")}. Hãng xác nhận hủy thì đơn về "Chưa gửi hãng" để gửi lại. SPX không thu phí hủy.`}
          </p>
          <TextField label="Lý do" value={cancelWhy} onChange={setCancelWhy} placeholder="Ví dụ: gửi nhầm địa chỉ" />
        </Stack>
      </FormDialog>

      <FormDialog
        open={assigning}
        onClose={() => {
          setAssigning(false);
        }}
        title="Giao cho"
        submitLabel={`Giao ${String(selected.size)} đơn`}
        submitDisabledReason={assignee === "" ? "Chọn người phụ trách" : undefined}
        onSubmit={() => {
          setAssigning(false);
          void runBulk("assign");
        }}
      >
        <Select
          label="Người phụ trách"
          value={assignee}
          onChange={setAssignee}
          placeholder="Chọn người"
          options={[...staffOptions(staff.data, perms.userId, "Tôi")]}
        />
      </FormDialog>
    </div>
  );
}

// staffOptions là các lựa chọn người phụ trách: chính mình (nếu biết) rồi nhân viên đang hoạt động.
function staffOptions(
  staff: readonly { id: string; displayName: string; status: string }[] | undefined,
  me: string,
  meLabel: string,
): { value: string; label: string }[] {
  return [
    ...(me === "" ? [] : [{ value: me, label: meLabel }]),
    ...(staff ?? [])
      .filter((u) => u.id !== me && u.status === "active")
      .map((u) => ({ value: u.id, label: u.displayName })),
  ];
}

function groupOrLabel(sub: OrderLabel | "", groupText: string): string {
  return sub === "" ? `nhóm "${groupText}"` : `"${LABEL_TEXT[sub]}"`;
}

function careName(id: string, me: string, staff: readonly { id: string; displayName: string }[] | undefined): string {
  if (id === me) return "Của tôi";
  return staff?.find((u) => u.id === id)?.displayName ?? "đã chọn";
}
