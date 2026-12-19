// Danh sách đơn /don (Task 719, theo mẫu đã chốt src/khung1812/DonMau.tsx; logic chuyển từ OrderList cũ, Task 564/693).
// Sáu nhóm của Nhanh có số đếm (countOrders), nhãn con theo nhóm; tab chỉ xem (Đang chuyển trở đi, Tất cả) không có ô
// tích. Chi tiết mở ở khung phải (?mo=<id>). Báo hiệu order.changed: đơn đang hiện thì đọc lại đúng dòng và tô nền 5 giây,
// đơn chưa hiện mà nhãn khớp bộ lọc thì tải lại trang. Cả trang và số đếm tự tải lại mỗi 20 giây.
// Trang Đóng gói (/don/dong-goi) là chính màn này khoá ở nhóm Đóng gói (`packOnly`), có ô kho và nút của từng bước.
import { keepPreviousData, useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { ListFilter, MoreHorizontal, Plus, Search, X } from "lucide-react";
import {
  countOrders,
  getOrder,
  listOrders,
  listStaff,
  type CountOrdersData,
  type ListOrdersData,
  type OrderLabel,
  type OrderListItem,
  type OrderPackStep,
  type OrderPage,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey, subscribeChanged } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { useNow } from "../../app/useNow";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "cn";
import {
  BulkBar,
  BulkResult,
  Code,
  DataTable,
  FilterBar,
  FormDialog,
  ListDetail,
  LoadingLines,
  Money,
  Num,
  OneLine,
  ORDER_HUE,
  PageHeader,
  Phone,
  StatusBadge,
  Thumb,
  formatCount,
  NEW_ID,
  useOpenParam,
  usePageSize,
  type BulkSkip,
  type Column,
  type TableState,
} from "../../shared/khung";
import {
  GROUP_KEYS,
  GROUP_TEXT,
  LABEL_TEXT,
  PACK_STEPS,
  PACK_STEP_TEXT,
  findGroup,
  groupParam,
  isAttention,
  rowChip,
  type OrderGroupKey,
} from "./labels";
import {
  EMPTY_HINT,
  RANGES,
  RANGE_TEXT,
  bulkReason,
  collect,
  confirmable,
  listTime,
  rangeQuery,
  receivedText,
  skippedText,
  thumbSrc,
  vnMidnight,
  type Range,
} from "./listRules";
import { sendAct } from "./orderActions";
import { ORDER_TOPIC, usePerms, useSources } from "./orderData";
import { NewOrderPane } from "../len-don/NewOrder";
import { OrderPanel } from "./OrderPanel";
import { PackBulk, PackHead, usePackScope } from "./PackBulk";

const REFRESH_MS = 20_000;
const FLASH_MS = 5_000;

type Group = OrderGroupKey | "all";
const GROUPS: readonly Group[] = [...GROUP_KEYS, "all"];
const groupText = (g: Group) => (g === "all" ? "Tất cả" : GROUP_TEXT[g]);
/** Tab chỉ để xem: không ô tích, không thanh chọn nhiều. */
const selectableGroup = (g: Group) => g === "confirm" || g === "pack";

type Query = NonNullable<ListOrdersData["query"]>;
type CountQuery = NonNullable<CountOrdersData["query"]>;

/** 0 giờ hôm nay theo giờ Việt Nam; tự sang ngày mới khi qua nửa đêm (màn mở lâu không lệch "Hôm nay"). */
function useVnToday(): number {
  const now = useNow();
  return vnMidnight(now, 0);
}

/** Nghe order.changed: đơn đang hiện → đọc lại đúng dòng; đơn chưa hiện mà nhãn khớp bộ lọc → tải lại trang. */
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
      const row = qc.getQueryData<OrderPage>(k)?.items.find((o) => o.id === id);
      try {
        if (row !== undefined) {
          const page = await unwrap(listOrders({ query: { q: row.code, limit: 1 } }));
          const fresh = page.items.find((o) => o.id === id);
          if (fresh === undefined) return;
          qc.setQueryData<OrderPage>(k, (d) =>
            d === undefined ? d : { ...d, items: d.items.map((o) => (o.id === id ? fresh : o)) },
          );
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

const statusOf = (o: OrderListItem) =>
  rowChip({
    ...o,
    labelPrinted: o.shipment === undefined ? undefined : o.shipment.labelPrintedAt !== undefined,
    cancelPending: o.shipment?.status === "cancel_requested",
  }).text;

const DupBadge = () => (
  <Badge variant="destructive" className="shrink-0">
    Nghi trùng
  </Badge>
);
const RiskBadge = () => <StatusBadge hue="amber">Hay hoàn</StatusBadge>;

function Thumbs({ o }: { o: OrderListItem }) {
  const all = o.thumbnails ?? [];
  const lines = o.lineCount ?? Math.min(all.length, 2);
  // Cột Món 112px như mẫu: số còn lại 3 chữ số trở lên thì chỉ một ảnh, để "+N" không chạm cột bên.
  const shown = all.slice(0, lines - 2 >= 100 ? 1 : 2);
  if (lines === 0) return <span className="text-xs text-muted-foreground">{o.itemCount} món</span>;
  const extra = lines - Math.max(shown.length, 1);
  return (
    <div className="flex items-center gap-1">
      {shown.length === 0 ? (
        <Thumb alt="Ảnh món" size="sm" />
      ) : (
        shown.map((c) => <Thumb key={c.imageId} src={thumbSrc(c)} alt="Ảnh món" size="sm" />)
      )}
      {extra > 0 && <span className="text-xs whitespace-nowrap text-muted-foreground">+{formatCount(extra)}</span>}
    </div>
  );
}

function Collect({ o }: { o: OrderListItem }) {
  const c = collect(o);
  return (
    <div className="flex flex-col items-end leading-tight">
      <Money value={c.amount} className="font-medium" />
      <span className="text-2xs whitespace-nowrap text-muted-foreground">
        {c.paid > 0 ? (
          <>
            Đã cọc <Money value={c.paid} />
          </>
        ) : (
          "COD"
        )}
      </span>
    </div>
  );
}

export function OrderList({ packOnly = false }: { packOnly?: boolean }) {
  const perms = usePerms();
  const sources = useSources();
  const qc = useQueryClient();
  const [sp] = useSearchParams();
  const [group, setGroup] = useState<Group>(() => (packOnly ? "pack" : groupParam(sp.get("nhom"))));
  const [sub, setSub] = useState<OrderLabel | "">("");
  const [step, setStep] = useState<OrderPackStep>("to_send");
  const [unprinted, setUnprinted] = useState(false);
  const [q, setQ] = useState("");
  const [source, setSource] = useState("");
  const [careBy, setCareBy] = useState("");
  const [dup, setDup] = useState(false);
  const [range, setRange] = useState<Range>("7d");
  const [openId, setOpen] = useOpenParam();
  const [size, setSize] = usePageSize("don");
  const [cursors, setCursors] = useState<string[]>([""]);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [dirty, setDirty] = useState(false);
  const today = useVnToday();
  const pack = usePackScope(packOnly || group === "pack");
  const page = cursors.length - 1;

  const resetPage = () => {
    setCursors([""]);
    setSel(new Set());
  };

  const base: CountQuery = {
    ...rangeQuery(range, today),
    ...(q === "" ? {} : { q }),
    ...(source === "" ? {} : { trafficSourceId: [source] }),
    ...(careBy === "" ? {} : { careBy }),
    ...(dup ? { duplicateSuspect: true } : {}),
    ...pack.query,
  };
  const counts = useQuery({
    queryKey: queryKey(ORDER_TOPIC, "counts", base),
    meta: { realtimeManual: true },
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(countOrders({ query: base })),
  });
  const isPack = group === "pack";
  const groupLabels: readonly OrderLabel[] | undefined =
    group === "all" ? [] : (findGroup(counts.data, group)?.labels ?? (counts.isError ? [] : undefined));
  // Số đếm đã về mà không có nhóm này (nhóm không có đơn nào): bảng trống, không chờ mãi danh sách nhãn của nhóm.
  const noGroup = group !== "all" && counts.data !== undefined && findGroup(counts.data, group) === undefined;
  const labels: readonly OrderLabel[] = sub === "" || isPack ? [...new Set(groupLabels ?? [])] : [sub];
  const query: Query = {
    ...base,
    ...(isPack
      ? { packStep: step, ...(step === "to_pack" && unprinted ? { labelPrinted: false } : {}) }
      : labels.length === 0
        ? {}
        : { label: [...labels] }),
    limit: size,
    ...(cursors[page] === "" ? {} : { cursor: cursors[page] }),
  };
  const key = queryKey(ORDER_TOPIC, "list", query);
  const list = useQuery({
    queryKey: key,
    enabled: groupLabels !== undefined,
    meta: { realtimeManual: true },
    refetchInterval: REFRESH_MS,
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listOrders({ query })),
  });
  const flash = useRowRefresh(key, labels);
  const rows = noGroup ? [] : (list.data?.items ?? []);
  const selectable =
    selectableGroup(group) && (isPack ? true : perms.can("order.confirm") || perms.can("order.update"));
  const chosen = rows.filter((r) => sel.has(r.id));

  // Số đếm và danh sách đọc riêng (mỗi 20 giây): số của tab đang xem không bao giờ nhỏ hơn số dòng đã hiện tới trang này.
  const seen = list.data !== undefined && !list.isPlaceholderData ? page * size + rows.length : 0;
  const atLeast = (n: number, mine: boolean) => (mine ? Math.max(n, seen) : n);
  const countOf = (l: OrderLabel) =>
    atLeast(counts.data?.labels.find((x) => x.label === l)?.count ?? 0, !isPack && l === sub);
  const stepCount = (st: OrderPackStep) =>
    atLeast(counts.data?.packSteps?.find((x) => x.step === st)?.count ?? 0, isPack && st === step);
  const groupCount = (g: Group) =>
    atLeast(
      g === "all" ? (counts.data?.total ?? 0) : (findGroup(counts.data, g)?.count ?? 0),
      !isPack && g === group && sub === "",
    );
  const total = isPack ? stepCount(step) : sub !== "" ? countOf(sub) : groupCount(group);

  const pickGroup = (g: Group) => {
    setGroup(g);
    setSub("");
    if (g === "pack") {
      setStep(PACK_STEPS.find((st) => stepCount(st) > 0) ?? "to_send");
      setUnprinted(false);
    }
    resetPage();
  };

  // Việc nhiều đơn của nhóm Xác nhận: mỗi đơn đọc lại version rồi ghi, lần lượt; máy chủ kiểm từng đơn.
  const bulk = useWriteAction(sendAct);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ done: string; count: number; failed: BulkSkip[] } | null>(null);
  const [assigning, setAssigning] = useState(false);
  const [assignee, setAssignee] = useState("");
  const [assignTried, setAssignTried] = useState(false);
  const canStaff = perms.can("identity.users.manage");
  const staff = useQuery({
    queryKey: queryKey("identity.staff"),
    enabled: canStaff && assigning,
    queryFn: () => unwrap(listStaff()),
  });
  const toConfirm = chosen.filter(confirmable);
  const openAssign = () => {
    setAssignee("");
    setAssignTried(false);
    setAssigning(true);
  };
  async function runBulk(kind: "confirm" | "assign") {
    const targets = kind === "confirm" ? toConfirm : chosen;
    const failed: BulkSkip[] = [];
    const left = new Set(sel);
    let done = 0;
    setBusy(true);
    setResult(null);
    for (const o of targets) {
      try {
        const cur = await unwrap(getOrder({ path: { id: o.id } }));
        const version = cur.version ?? 0;
        const r = await bulk.run(
          kind === "confirm"
            ? { kind: "confirm", id: o.id, version }
            : { kind: "update", id: o.id, req: { version, careBy: assignee } },
        );
        if (r.ok) {
          done += 1;
          left.delete(o.id);
        } else failed.push({ id: o.id, code: o.code, reason: bulkReason(r.error) });
      } catch (e) {
        failed.push({ id: o.id, code: o.code, reason: bulkReason(e) });
      }
    }
    setBusy(false);
    setSel(left);
    setAssigning(false);
    setResult({ done: kind === "confirm" ? "Đã xác nhận" : "Đã giao", count: done, failed });
    void qc.invalidateQueries({ queryKey: queryKey(ORDER_TOPIC) });
  }

  const head = (
    <PageHeader
      title={packOnly ? "Đóng gói" : "Đơn hàng"}
      aside={
        (list.error ?? counts.error) !== null
          ? "Chưa tải được · tự thử lại mỗi 20 giây"
          : list.dataUpdatedAt > 0
            ? `Cập nhật ${shortTime(new Date(list.dataUpdatedAt).toISOString()).split(" ")[0] ?? ""} · tự làm mới mỗi 20 giây`
            : "Đang tải · tự làm mới mỗi 20 giây"
      }
      actions={
        <>
          {!packOnly && perms.can("order.create") && (
            <Button
              onClick={() => {
                setDirty(false);
                setOpen(NEW_ID);
              }}
            >
              <Plus />
              Lên đơn
            </Button>
          )}
        </>
      }
    />
  );

  const tabs = !packOnly && (
    <div className="min-w-0 overflow-x-auto">
      <Tabs
        value={group}
        onValueChange={(v) => {
          const g = GROUPS.find((x) => x === v);
          if (g !== undefined) pickGroup(g);
        }}
      >
        {/* Tabs mặc định của shadcn: nền xám, nhóm đang chọn nổi nền trắng (chủ shop chốt 19/12); hẹp thì xuống dòng. */}
        <TabsList
          aria-label="Nhóm đơn"
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          {GROUPS.map((g) => (
            <TabsTrigger key={g} value={g} className="h-7 flex-none gap-1.5 px-2.5">
              {groupText(g)}
              {!counts.isError && (
                <Num
                  value={groupCount(g)}
                  className={cn("text-xs", g === group ? "text-primary" : "text-muted-foreground")}
                />
              )}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </div>
  );

  const chips = isPack ? (
    <div className="flex flex-wrap items-center gap-2">
      {/* Hàng lọc phụ: Tabs mặc định của shadcn (nền xám, mục đang chọn nổi nền trắng; chủ shop 19/12); hẹp thì xuống dòng. */}
      <Tabs
        value={step}
        onValueChange={(v) => {
          const st = PACK_STEPS.find((x) => x === v);
          if (st === undefined) return;
          setStep(st);
          setUnprinted(false);
          resetPage();
        }}
      >
        <TabsList
          aria-label="Bước đóng gói"
          className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
        >
          {PACK_STEPS.map((st) => (
            <TabsTrigger key={st} value={st} className="h-7 flex-none gap-1.5 px-2.5">
              {PACK_STEP_TEXT[st]}
              <Num value={stepCount(st)} className="text-xs text-muted-foreground" />
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      {step === "to_pack" && (
        <Field orientation="horizontal" className="w-auto">
          <Checkbox
            id="chua-in-nhan"
            checked={unprinted}
            onCheckedChange={(v) => {
              setUnprinted(v === true);
              resetPage();
            }}
          />
          <FieldLabel htmlFor="chua-in-nhan">Chưa in nhãn</FieldLabel>
        </Field>
      )}
      {packOnly && <PackHead scope={pack} />}
    </div>
  ) : (
    group !== "all" &&
    (groupLabels?.length ?? 0) > 0 && (
      <Tabs
        value={sub === "" ? "tat-ca" : sub}
        onValueChange={(v) => {
          setSub(v === "tat-ca" ? "" : ((groupLabels ?? []).find((l) => l === v) ?? ""));
          resetPage();
        }}
      >
        <TabsList aria-label="Nhãn" className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto">
          <TabsTrigger value="tat-ca" className="h-7 flex-none gap-1.5 px-2.5">
            Tất cả
            <Num value={groupCount(group)} className="text-xs text-muted-foreground" />
          </TabsTrigger>
          {[...new Set(groupLabels)].map((l) => (
            <TabsTrigger key={l} value={l} className="h-7 flex-none gap-1.5 px-2.5">
              {LABEL_TEXT[l]}
              <Num
                value={countOf(l)}
                className={cn(
                  "text-xs",
                  isAttention(l) && countOf(l) > 0 ? "font-semibold text-destructive" : "text-muted-foreground",
                )}
              />
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    )
  );

  const active: { text: string; off: () => void }[] = [];
  if (source !== "")
    active.push({
      text: `Nguồn: ${sources.nameOf(source) || "đã chọn"}`,
      off: () => {
        setSource("");
      },
    });
  if (careBy !== "")
    active.push({
      text: `Phụ trách: ${careBy === perms.userId ? "Của tôi" : "đã chọn"}`,
      off: () => {
        setCareBy("");
      },
    });
  if (dup)
    active.push({
      text: "Nghi trùng",
      off: () => {
        setDup(false);
      },
    });
  const filters = (
    <FilterBar>
      <InputGroup className="w-full md:w-72 xl:w-96">
        <InputGroupAddon>
          <Search />
        </InputGroupAddon>
        <InputGroupInput
          aria-label="Tìm đơn"
          placeholder="Mã đơn (DH…), SĐT hoặc 4 số cuối, tên khách"
          value={q}
          onChange={(e) => {
            setQ(e.target.value.trim());
            resetPage();
          }}
        />
      </InputGroup>
      <Select
        value={range}
        onValueChange={(v) => {
          setRange(RANGES.find((r) => r === v) ?? "7d");
          resetPage();
        }}
      >
        <SelectTrigger className="w-36" aria-label="Kỳ">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {RANGES.map((r) => (
            <SelectItem key={r} value={r}>
              {RANGE_TEXT[r]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Popover>
        <PopoverTrigger asChild>
          <Button variant={active.length > 0 ? "secondary" : "outline"}>
            <ListFilter />
            Thêm lọc{active.length > 0 && ` · ${String(active.length)}`}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="flex w-72 flex-col gap-3">
          <Field>
            <FieldLabel>Nguồn đơn</FieldLabel>
            <Select
              value={source === "" ? "all" : source}
              onValueChange={(v) => {
                setSource(v === "all" ? "" : v);
                resetPage();
              }}
            >
              <SelectTrigger aria-label="Nguồn đơn">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Mọi nguồn</SelectItem>
                {sources.items.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Người phụ trách</FieldLabel>
            <Select
              value={careBy === "" ? "all" : careBy === perms.userId ? "me" : careBy}
              onValueChange={(v) => {
                setCareBy(v === "all" ? "" : v === "me" ? perms.userId : v);
                resetPage();
              }}
            >
              <SelectTrigger aria-label="Người phụ trách">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Mọi người</SelectItem>
                <SelectItem value="me">Của tôi</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field orientation="horizontal">
            <Checkbox
              id="loc-nghi-trung"
              checked={dup}
              onCheckedChange={(v) => {
                setDup(v === true);
                resetPage();
              }}
            />
            <FieldLabel htmlFor="loc-nghi-trung">Nghi trùng</FieldLabel>
          </Field>
        </PopoverContent>
      </Popover>
      {active.map(({ text: t, off }) => (
        <Badge key={t} variant="secondary" className="h-7 gap-1 pr-1">
          {t}
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Bỏ lọc ${t}`}
            onClick={() => {
              off();
              resetPage();
            }}
          >
            <X />
          </Button>
        </Badge>
      ))}
      {active.length > 0 && (
        <Button
          variant="link"
          size="sm"
          className="px-1"
          onClick={() => {
            setSource("");
            setCareBy("");
            setDup(false);
            setRange("7d");
            resetPage();
          }}
        >
          Xóa lọc
        </Button>
      )}
    </FilterBar>
  );

  const assignMenu = perms.can("order.update") && (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button size="sm" variant="outline" aria-label="Thêm việc cho đơn đã chọn">
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={openAssign}>Giao cho…</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const bulkBar =
    selectable &&
    (isPack ? (
      <PackBulk
        step={step}
        chosen={chosen}
        warehouseId={pack.warehouseId}
        perms={perms}
        onClear={() => {
          setSel(new Set());
        }}
        onDone={(gone) => {
          setSel((cur) => new Set([...cur].filter((id) => !gone.has(id))));
        }}
        onAssign={perms.can("order.update") ? openAssign : undefined}
        onOpen={setOpen}
      />
    ) : (
      <BulkBar
        count={sel.size}
        noun="đơn"
        onClear={() => {
          setSel(new Set());
        }}
        note={skippedText(chosen.filter((o) => !confirmable(o)))}
      >
        {perms.can("order.confirm") && (
          <Button size="sm" disabled={toConfirm.length === 0 || busy} onClick={() => void runBulk("confirm")}>
            {busy ? "Đang xác nhận…" : `Xác nhận ${String(toConfirm.length)}/${String(sel.size)}`}
          </Button>
        )}
        {assignMenu}
      </BulkBar>
    ));

  const bulkResult = result !== null && (
    <BulkResult
      done={result.done}
      noun="đơn"
      doneCount={result.count}
      failed={result.failed}
      onOpen={setOpen}
      onClose={() => {
        setResult(null);
      }}
    />
  );

  const assignDialog = (
    <FormDialog
      open={assigning}
      onOpenChange={setAssigning}
      title="Giao cho"
      submitLabel={`Giao ${String(sel.size)} đơn`}
      busy={busy}
      error={assignTried && assignee === "" ? "Chọn người phụ trách" : undefined}
      onSubmit={() => {
        setAssignTried(true);
        if (assignee !== "") void runBulk("assign");
      }}
    >
      <Field>
        <FieldLabel>Người phụ trách</FieldLabel>
        <Select value={assignee} onValueChange={setAssignee}>
          <SelectTrigger aria-label="Người phụ trách">
            <SelectValue placeholder="Chọn người" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={perms.userId}>Tôi</SelectItem>
            {(staff.data ?? [])
              .filter((u) => u.id !== perms.userId && u.status === "active")
              .map((u) => (
                <SelectItem key={u.id} value={u.id}>
                  {u.displayName}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </Field>
    </FormDialog>
  );

  const name = isPack ? PACK_STEP_TEXT[step] : sub === "" ? groupText(group) : LABEL_TEXT[sub];
  const empty =
    q !== ""
      ? { title: "Không tìm thấy đơn nào", text: `Không có đơn khớp "${q}" trong ${RANGE_TEXT[range].toLowerCase()}.` }
      : {
          title:
            group === "all" && sub === ""
              ? "Không có đơn nào"
              : isPack || sub !== ""
                ? `Không có đơn "${name}"`
                : `Không có đơn nhóm "${name}"`,
          text:
            (sub === "" ? undefined : EMPTY_HINT[sub]) ?? `Chưa có đơn nào trong ${RANGE_TEXT[range].toLowerCase()}.`,
        };
  const err = list.error ?? counts.error;
  const state: TableState =
    err !== null
      ? err instanceof ApiError && err.status === 403
        ? "forbidden"
        : "error"
      : noGroup
        ? "ready"
        : list.isPending || groupLabels === undefined
          ? "loading"
          : "ready";

  const sourceLine = (o: OrderListItem) =>
    [sources.nameOf(o.trafficSourceId), o.channel === "manual" ? "Nhập tay" : (o.channel ?? "")]
      .filter((x) => x !== "")
      .join(" · ");

  const columns: Column<OrderListItem>[] = [
    {
      key: "don",
      header: "Đơn",
      width: "w-48",
      cell: (o) => (
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="flex min-w-0 items-center gap-1.5">
            <Code cut className="text-primary">
              {o.code}
            </Code>
            {o.duplicateSuspect && <DupBadge />}
          </span>
          {sourceLine(o) !== "" && <OneLine text={sourceLine(o)} className="text-xs text-muted-foreground" />}
        </div>
      ),
    },
    {
      key: "khach",
      header: "Khách",
      cell: (o) => (
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="flex min-w-0 items-center gap-1.5">
            <OneLine text={o.customerName} className="font-medium" />
            {o.customerOftenReturns === true && <RiskBadge />}
          </span>
          <span className="flex min-w-0 gap-1 text-xs whitespace-nowrap text-muted-foreground">
            {o.shipPhone !== undefined && o.shipPhone !== "" && <Phone value={o.shipPhone} />}
            {receivedText(o) !== "" && <span>· {receivedText(o)}</span>}
          </span>
        </div>
      ),
    },
    { key: "mon", header: "Món", width: "w-28", hideBelow: "xl", cell: (o) => <Thumbs o={o} /> },
    {
      key: "tt",
      header: "Trạng thái",
      width: "w-40",
      cell: (o) => <StatusBadge hue={ORDER_HUE[o.label]}>{statusOf(o)}</StatusBadge>,
    },
    { key: "thu", header: "Thu khách", width: "w-32", align: "right", cell: (o) => <Collect o={o} /> },
    {
      key: "pt",
      header: "Phụ trách",
      width: "w-36",
      hideBelow: "xl",
      cell: (o) =>
        o.careBy === undefined ? (
          <span className="text-muted-foreground">Chưa giao ai</span>
        ) : (
          <OneLine text={o.careBy.name} />
        ),
    },
    {
      key: "luc",
      header: "Lúc",
      width: "w-20",
      hideBelow: "xl",
      className: "text-muted-foreground tabular-nums",
      cell: (o) => listTime(o.createdAt, today),
    },
  ];

  const card = (o: OrderListItem, check: ReactNode) => (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-3">
      <div className="flex min-w-0 items-center gap-2">
        {check}
        <Code cut className="text-sm text-muted-foreground">
          {o.code}
        </Code>
        {o.duplicateSuspect && <DupBadge />}
        <span className="ml-auto">
          <StatusBadge hue={ORDER_HUE[o.label]}>{statusOf(o)}</StatusBadge>
        </span>
      </div>
      <div className="flex min-w-0 items-center gap-1.5">
        <OneLine text={o.customerName} className="font-semibold" />
        {o.customerOftenReturns === true && <RiskBadge />}
      </div>
      <div className="flex min-w-0 items-end gap-2 text-xs text-muted-foreground">
        <span className="flex min-w-0 flex-1 gap-1 whitespace-nowrap">
          {o.shipPhone !== undefined && o.shipPhone !== "" && <Phone value={o.shipPhone} />}
          <span>
            · {o.itemCount} món · {listTime(o.createdAt, today)}
          </span>
        </span>
        <Money value={collect(o).amount} className="text-base font-semibold text-foreground" />
      </div>
    </div>
  );

  const pager = {
    page,
    pageSize: size,
    total,
    hasNext: list.data?.nextCursor !== undefined,
    busy: list.isFetching && list.isPlaceholderData,
    onPage: (p: number) => {
      const next = list.data?.nextCursor;
      if (p > page && next !== undefined) setCursors([...cursors, next]);
      else if (p < page) setCursors(cursors.slice(0, p + 1));
      setSel(new Set());
    },
    onPageSize: (n: typeof size) => {
      setSize(n);
      resetPage();
    },
  };

  /** Làm xong việc của bước ở khung phải: sang đơn kế của trang (C2), hết trang thì đóng khung. */
  const rowsNow = useRef(rows);
  useEffect(() => {
    rowsNow.current = rows;
  });
  const goNext = (id: string) => {
    // Đọc trang lúc việc xong (không phải lúc bấm); đơn không có trên trang (trang chưa tải xong) thì giữ khung.
    const cur = rowsNow.current;
    const i = cur.findIndex((r) => r.id === id);
    if (i >= 0) setOpen(cur[i + 1]?.id ?? null);
  };

  return (
    <>
      <ListDetail
        rows={rows}
        rowId={(r) => r.id}
        openId={openId}
        onOpen={(id) => {
          setDirty(false);
          setOpen(id);
        }}
        noun="Đơn"
        dirty={dirty}
        expandable
        wide={
          <>
            {head}
            {tabs}
            {chips}
            {filters}
            {bulkBar}
            {bulkResult}
            <DataTable
              columns={columns}
              rows={rows}
              rowId={(r) => r.id}
              noun="đơn"
              state={state}
              onRetry={() => void list.refetch()}
              selection={selectable ? { selected: sel, onChange: setSel } : undefined}
              rowLabel={(r) => `Chọn ${r.code}`}
              empty={empty}
              card={card}
              pager={pager}
              flash={flash}
            />
          </>
        }
        compactHead={
          <div className="flex shrink-0 flex-col gap-2 border-b p-3">
            <h1 className="text-lg font-semibold max-md:sr-only">{packOnly ? "Đóng gói" : "Đơn hàng"}</h1>
            <InputGroup className="h-ctl">
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupInput
                aria-label="Tìm đơn"
                placeholder="Mã đơn, SĐT, tên khách"
                value={q}
                onChange={(e) => {
                  setQ(e.target.value.trim());
                  resetPage();
                }}
              />
            </InputGroup>
            {!packOnly && (
              <Select
                value={group}
                onValueChange={(v) => {
                  const g = GROUPS.find((x) => x === v);
                  if (g !== undefined) pickGroup(g);
                }}
              >
                <SelectTrigger size="sm" aria-label="Nhóm đơn">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GROUPS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {groupText(g)} · {formatCount(groupCount(g))}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>
        }
        compactRow={(o) => (
          <div className="flex min-w-0 flex-col gap-1 px-3 py-2.5 text-sm">
            <div className="flex min-w-0 items-center gap-2">
              <OneLine text={o.customerName} className="font-medium" />
              <Money value={collect(o).amount} className="ml-auto font-medium" />
            </div>
            <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
              <Code cut>{o.code}</Code>
              <span className="shrink-0">· {listTime(o.createdAt, today)}</span>
              <span className="ml-auto">
                <StatusBadge hue={ORDER_HUE[o.label]}>{statusOf(o)}</StatusBadge>
              </span>
            </div>
          </div>
        )}
        detail={(id) => <OrderPanel id={id} onDirty={setDirty} onStepDone={goNext} />}
        {...(!packOnly && !perms.loaded
          ? // Chưa biết quyền: khung phải hiện ngay (?mo=moi), không để bảng chiếm chỗ rồi mới nhảy sang form.
            { create: <LoadingLines /> }
          : !packOnly && perms.can("order.create")
            ? {
                create: (
                  <NewOrderPane
                    onDirty={setDirty}
                    onOpenOrder={(id) => {
                      setDirty(false);
                      setOpen(id);
                    }}
                  />
                ),
              }
            : {})}
      />
      {assignDialog}
    </>
  );
}
