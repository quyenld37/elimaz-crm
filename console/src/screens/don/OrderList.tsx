// Danh sách đơn /don (kế hoạch M2 Task M2-28; chuyển sang src/ui ở Task 564 theo docs/mockups/ux-2911/man-chinh.html mục 3).
// HV5: sáu nhóm của Nhanh có số đếm (API countOrders, 17 nhãn gộp ở màn), nhãn con khi chọn nhóm. HV14: chọn nhiều đơn rồi
// Xác nhận / Giao cho; máy chủ vẫn kiểm từng đơn. HV15: bấm mã đơn mở khung bên phải. Báo hiệu order.changed của đơn X:
// đơn X đang hiện thì chỉ đọc lại đúng dòng đó (tìm theo mã) và tô nền 5 giây; đơn X chưa hiện thì đọc đơn X, nhãn khớp
// bộ lọc mới tải lại trang đầu. Cả trang và số đếm tự tải lại mỗi 20 giây (lưới an toàn khi mất báo hiệu) và khi nối lại.
import {
  keepPreviousData,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryKey,
} from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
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
  type OrderPage,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey, subscribeChanged } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import {
  BulkBar,
  Button,
  Checkbox,
  Count,
  DataTable,
  Drawer,
  FilterBar,
  FormDialog,
  Money,
  Notice,
  PageHeader,
  ProductThumb,
  Select,
  Stack,
  StatusChip,
  Tabs,
  type DataColumn,
} from "../../ui";
import { displayPhone } from "../len-don/orderRules";
import { coverPicture } from "../products/productRules";
import { GROUP_KEYS, GROUP_TEXT, findGroup, isAttention, rowChip, LABEL_TEXT, type OrderGroupKey } from "./labels";
import { ORDER_TOPIC, usePerms, useSources } from "./orderData";
import { sendAct } from "./orderActions";
import { LabelBatchDialog } from "../warehouse/LabelBatchDialog";
import { pickingListPath } from "../warehouse/ShipmentsToPackPage";
import { OrderQuickView } from "./OrderQuickView";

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

interface BulkReport {
  verb: string;
  done: number;
  failed: { code: string; reason: string }[];
}

export function OrderList() {
  const navigate = useNavigate();
  const openFull = (id: string) => {
    void navigate(`/don/${id}`);
  };
  const perms = usePerms();
  const sources = useSources();
  const qc = useQueryClient();
  const [group, setGroup] = useState<OrderGroupKey | "all">("confirm");
  const [sub, setSub] = useState<OrderLabel | "">("");
  const [q, setQ] = useState("");
  const [source, setSource] = useState("");
  const [careBy, setCareBy] = useState("");
  const [range, setRange] = useState<Range>("7d");
  const [dup, setDup] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [peek, setPeek] = useState<string | null>(null);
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
  const labels: readonly OrderLabel[] = sub === "" ? (groupLabels ?? []) : [sub];
  const query: Query = { ...base, ...(labels.length === 0 ? {} : { label: [...labels] }), limit: PAGE };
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
  const shipmentIds = chosenRows.flatMap((o) => (o.shipment?.id === undefined ? [] : [o.shipment.id]));
  const noPrint = !perms.can("fulfillment.print")
    ? "Cần quyền in phiếu"
    : shipmentIds.length === 0
      ? "Các đơn đã chọn chưa có vận đơn"
      : undefined;
  async function runPrintLabels() {
    setReport(null);
    const r = await printLabels.run(shipmentIds);
    if (r.ok) setPrinted({ created: r.data, rows: chosenRows });
  }
  const [busy, setBusy] = useState(false);
  async function runBulk(kind: "confirm" | "assign") {
    const ids = [...selected];
    const codeOf = (id: string) => rows?.find((r) => r.id === id)?.code ?? id;
    const out: BulkReport = { verb: kind === "confirm" ? "Đã xác nhận" : "Đã giao", done: 0, failed: [] };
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
          out.done += 1;
          left.delete(id);
        } else {
          out.failed.push({ code: codeOf(id), reason: errorText(r.error) });
        }
      } catch (e) {
        out.failed.push({ code: codeOf(id), reason: errorText(e) });
      }
    }
    setBusy(false);
    setSelected(left);
    setReport(out);
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  }

  const resetSelection = () => {
    setSelected(new Set());
  };
  const pickGroup = (g: OrderGroupKey | "all") => {
    setGroup(g);
    setSub("");
    resetSelection();
  };
  const groupText = group === "all" ? "Tất cả" : GROUP_TEXT[group];
  const labelName = sub === "" ? groupText : LABEL_TEXT[sub];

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
            <button
              type="button"
              className="ui-btn ui-btn-text ui-btn-sm num o-code-btn"
              onClick={() => {
                setPeek(o.id);
              }}
            >
              {o.code}
            </button>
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
        const c = rowChip(o);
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
  const noConfirm = perms.can("order.confirm") ? undefined : "Cần quyền xác nhận đơn";
  const noAssign = perms.can("order.update") ? undefined : "Cần quyền sửa đơn";

  const updated =
    list.dataUpdatedAt > 0
      ? `Cập nhật ${new Date(list.dataUpdatedAt).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })} · tự làm mới mỗi 20 giây`
      : undefined;
  const groupCount = group === "all" ? undefined : findGroup(counts.data, group)?.count;

  return (
    <div className="o-list o-fb">
      <Stack gap="lg">
        <PageHeader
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
          {group !== "all" && (
            <div className="o-quick" role="group" aria-label={`Nhãn trong nhóm ${groupText}`}>
              <button
                type="button"
                className="o-qchip"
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
              </button>
              {(groupLabels ?? []).map((l) => {
                const n = countOf(l);
                const red = isAttention(l) && (n ?? 0) > 0;
                return (
                  <button
                    key={l}
                    type="button"
                    className="o-qchip"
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
                  </button>
                );
              })}
            </div>
          )}
          <BulkBar
            count={selected.size}
            noun="đơn"
            busy={busy || printLabels.pending}
            onClear={resetSelection}
            actions={[
              {
                label: `Xác nhận ${String(selected.size)} đơn`,
                disabledReason: noConfirm,
                onClick: () => void runBulk("confirm"),
              },
              {
                label: "Giao cho…",
                disabledReason: noAssign,
                onClick: () => {
                  setAssigning(true);
                },
              },
              {
                label: "In nhãn",
                disabledReason: noPrint,
                onClick: () => void runPrintLabels(),
              },
              {
                label: "In phiếu nhặt",
                disabledReason: noPrint,
                onClick: () => {
                  window.open(pickingListPath(shipmentIds, ""), "_blank", "noopener");
                },
              },
            ]}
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
          {report !== null && (
            <Notice tone={report.failed.length === 0 ? "ok" : "warn"}>
              {report.done > 0 && `${report.verb} ${String(report.done)} đơn. `}
              {report.failed.length > 0 && (
                <>
                  {`${String(report.failed.length)} đơn chưa làm được:`}
                  <ul>
                    {report.failed.map((f) => (
                      <li key={f.code}>{`${f.code}: ${f.reason}`}</li>
                    ))}
                  </ul>
                </>
              )}
            </Notice>
          )}

          {/* D3: bấm bất kỳ chỗ nào trên dòng (trừ ô tích, nút, liên kết) mở khung xem nhanh; DataTable chưa có onRowClick
          (xem "Việc phát hiện thêm" của Task 638), nên bắt ở khung bọc rồi bấm hộ nút mã đơn của dòng đó. */}
          <div
            onClick={(e) => {
              const t = e.target;
              if (!(t instanceof Element) || t.closest("input, button, a, label, [role='menu']") !== null) return;
              t.closest("tbody tr")?.querySelector<HTMLButtonElement>(".o-code button")?.click();
            }}
          >
            <DataTable<OrderListItem>
              caption="Danh sách đơn"
              columns={columns}
              rows={rows}
              rowKey={(o) => o.id}
              loading={list.isPending}
              loadingLabel="Đang tải đơn"
              refreshing={busy}
              error={list.isError ? list.error : groupLabels === undefined && counts.isError ? counts.error : undefined}
              onRetry={() => void (list.isError ? list.refetch() : counts.refetch())}
              selection={{ selected, onChange: setSelected, rowLabel: (o) => `Chọn đơn ${o.code}` }}
              rowClass={(o) => (flash.has(o.id) ? "ui-dt-flash" : undefined)}
              rowActions={(o) => [
                {
                  label: "Xem nhanh",
                  onSelect: () => {
                    setPeek(o.id);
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
                          : `Không có đơn ${groupOrLabel(sub, groupText)}`,
                      text:
                        (sub === "" ? undefined : EMPTY_HINT[sub]) ??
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
        </Stack>
      </Stack>

      <Drawer
        open={peek !== null}
        onClose={() => {
          setPeek(null);
        }}
        title={rows?.find((o) => o.id === peek)?.code ?? "Đơn"}
      >
        {peek !== null && <OrderQuickView id={peek} />}
      </Drawer>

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

const errorText = (e: unknown) => errorMessage(e);
