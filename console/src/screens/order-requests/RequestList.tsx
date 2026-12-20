// Màn Yêu cầu về đơn hàng /don/yeu-cau (Task 726 làm lại trên khung mới, theo màn Góp ý và mẫu
// src/mau1812/ListDetail.tsx; chức năng từ màn cũ 41cddb47 RequestList, RequestDetail, StatusPanel, Thread, History).
// - Bảng: mới nhất trước; thanh trạng thái "Đang mở" (mặc định, các trạng thái chưa đóng), từng trạng thái mở, "Đã đóng"
//   (ba trạng thái đã đóng) và "Tất cả"; lọc một loại, ô tìm (mã yêu cầu, mã đơn, SĐT, tên khách không dấu). Số trên
//   thanh đếm cả shop (countOrderRequests). Báo hiệu order_request.changed tải lại danh sách và số.
// - Khung phải (?mo=<id>): đơn và khách (getOrder khi có order.read), món, ảnh (link ký 10 phút, mở tab mới), trao đổi
//   với khách, lịch sử; thẻ "Xử lý" theo sơ đồ trạng thái của máy chủ (order.requests.manage), 409 version_conflict →
//   báo, tải lại, giữ chữ đang gõ, không tự gửi lại.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { listOrderRequests, type OrderRequestKind, type OrderRequestStatus, type OrderRequestSummary } from "../../api";
import { ApiError, listState, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import {
  Code,
  DataTable,
  FilterBar,
  ListDetail,
  Num,
  OneLine,
  PageHeader,
  StatusBadge,
  formatDate,
  formatDateTime,
  useCursorPages,
  useOpenParam,
  type Column,
} from "../../shared/khung";
import { usePerms } from "../don/orderData";
import { RequestPanel } from "./RequestPanel";
import { REQUEST_TOPIC, useRequestCounts } from "./requestData";
import { KINDS, KIND_TEXT, OPEN_STATUSES, STATUSES, STATUS_TEXT, isClosed, statusTone } from "./requestRules";

const Q_MAX = 100;
const SEARCH_DELAY_MS = 300;
const ALL = "tat-ca";
const OPEN = "dang-mo";
const CLOSED = "da-dong";
const CLOSED_STATUSES = STATUSES.filter(isClosed);
const asKind = (v: string): OrderRequestKind | "" => KINDS.find((k) => k === v) ?? "";

/** Bộ lọc trạng thái: "open" = các trạng thái chưa đóng, "closed" = ba trạng thái đã đóng, "" = tất cả. */
type StatusFilter = OrderRequestStatus | "open" | "closed" | "";
const TAB_KEY = (s: StatusFilter) =>
  s === "" ? ALL : s === "open" ? OPEN : s === "closed" || isClosed(s) ? CLOSED : s;
const fromTab = (k: string): StatusFilter =>
  k === ALL ? "" : k === OPEN ? "open" : k === CLOSED ? "closed" : (STATUSES.find((s) => s === k) ?? "open");

/** Chữ trạng thái của dòng; đã xác nhận đổi kèm hạn gửi hàng về ("Đã xác nhận đổi · gửi trước 25/11"). */
function statusLine(r: OrderRequestSummary): string {
  const text = STATUS_TEXT[r.status];
  if (r.status !== "confirmed" || r.shipBackDeadline === undefined) return text;
  return `${text} · gửi trước ${formatDate(r.shipBackDeadline).slice(0, 5)}`;
}

/** Số ảnh: đổi, trả hiện số (cả 0); hủy, hỏi không gửi ảnh → "—". */
const photos = (r: OrderRequestSummary): string =>
  r.kind === "exchange" || r.kind === "return" ? String(r.photoCount) : "—";

export function RequestList() {
  const { can } = usePerms();
  const [status, setStatus] = useState<StatusFilter>("open");
  const [kind, setKind] = useState<OrderRequestKind | "">("");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [openId, setOpen] = useOpenParam();
  const pages = useCursorPages("yeu-cau");
  const { size } = pages;
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      const v = text.trim().slice(0, Q_MAX);
      if (v !== q) {
        setQ(v);
        pages.reset();
      }
    }, SEARCH_DELAY_MS);
    return () => {
      clearTimeout(t);
    };
  }, [text, q, pages]);

  const counts = useRequestCounts();
  const query = {
    ...(status === "open"
      ? { statuses: [...OPEN_STATUSES] }
      : status === "closed"
        ? { statuses: [...CLOSED_STATUSES] }
        : status === ""
          ? {}
          : { status }),
    ...(kind === "" ? {} : { kind }),
    ...(q === "" ? {} : { q }),
    limit: size,
    ...pages.cursorQuery,
  };
  const list = useQuery({
    queryKey: queryKey(REQUEST_TOPIC, "list", query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listOrderRequests({ query })),
  });
  const rows = list.data?.items ?? [];
  const c = counts.data;
  const countOf = (s: StatusFilter): number | undefined =>
    c === undefined
      ? undefined
      : s === "open"
        ? c.open
        : s === ""
          ? c.total
          : s === "closed"
            ? c.total - c.open
            : (c.statuses.find((x) => x.status === s)?.count ?? 0);
  const filtered = kind !== "" || q !== "";
  const err = list.error;
  const canOrder = can("order.read");
  /** Bỏ trạng thái (về Tất cả), loại và chữ tìm. */
  const clearFilters = () => {
    setStatus("");
    setKind("");
    setText("");
    setQ("");
    pages.reset();
  };

  const tabs = (
    <Tabs
      value={TAB_KEY(status)}
      onValueChange={(v) => {
        setStatus(fromTab(v));
        pages.reset();
      }}
    >
      <TabsList
        aria-label="Trạng thái"
        className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
      >
        {(["open", ...OPEN_STATUSES, "closed", ""] as const).map((s) => (
          <TabsTrigger key={TAB_KEY(s)} value={TAB_KEY(s)} className="h-7 flex-none gap-1.5 px-2.5">
            {s === "open" ? "Đang mở" : s === "closed" ? "Đã đóng" : s === "" ? "Tất cả" : STATUS_TEXT[s]}
            {countOf(s) !== undefined && " "}
            {countOf(s) !== undefined && (
              <Num
                value={countOf(s) ?? 0}
                className={cn("text-xs", TAB_KEY(s) === TAB_KEY(status) ? "text-primary" : "text-muted-foreground")}
              />
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );
  // Đã đóng: lọc tiếp một trong ba trạng thái đã đóng (D15 của màn cũ).
  const closedPick = TAB_KEY(status) === CLOSED && (
    <ToggleGroup
      type="single"
      variant="outline"
      size="sm"
      aria-label="Trạng thái đã đóng"
      value={status === "closed" ? CLOSED : status}
      onValueChange={(v) => {
        if (v === "") return;
        setStatus(v === CLOSED ? "closed" : fromTab(v));
        pages.reset();
      }}
    >
      {([CLOSED, ...CLOSED_STATUSES] as const).map((k) => (
        <ToggleGroupItem key={k} value={k} className="gap-1.5 px-2.5">
          {k === CLOSED ? "Mọi trạng thái đã đóng" : STATUS_TEXT[k]}
          {c !== undefined && k !== CLOSED && <Num value={countOf(k) ?? 0} className="text-xs text-muted-foreground" />}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );

  const filters = (
    <FilterBar>
      <Input
        type="search"
        className="w-72 max-w-full"
        aria-label="Tìm yêu cầu"
        placeholder="Tìm mã yêu cầu, mã đơn, SĐT, tên khách"
        maxLength={Q_MAX}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
        }}
      />
      <Select
        value={kind === "" ? ALL : kind}
        onValueChange={(v) => {
          setKind(asKind(v));
          pages.reset();
        }}
      >
        <SelectTrigger className="w-40" aria-label="Loại yêu cầu">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Mọi loại</SelectItem>
          {KINDS.map((k) => (
            <SelectItem key={k} value={k}>
              {KIND_TEXT[k]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FilterBar>
  );

  const badge = (r: OrderRequestSummary) => <StatusBadge hue={statusTone(r.status)}>{statusLine(r)}</StatusBadge>;
  const columns: Column<OrderRequestSummary>[] = [
    {
      key: "yc",
      header: "Yêu cầu",
      width: "w-36",
      cell: (r) => (
        <span className="flex min-w-0 flex-col">
          <Code cut className="font-medium">
            {r.ref}
          </Code>
          <span className="text-xs text-muted-foreground">{KIND_TEXT[r.kind]}</span>
        </span>
      ),
    },
    {
      key: "don",
      header: "Đơn",
      width: "w-32",
      cell: (r) => <Code cut>{r.orderCode}</Code>,
    },
    {
      key: "kh",
      header: "Khách",
      cell: (r) => <OneLine text={r.customerName ?? "—"} />,
    },
    { key: "tt", header: "Trạng thái", width: "w-56", cell: badge },
    {
      key: "anh",
      header: "Ảnh",
      width: "w-16",
      align: "right",
      hideBelow: "xl",
      className: "tabular-nums",
      cell: (r) => photos(r),
    },
    {
      key: "cn",
      header: "Cập nhật",
      width: "w-32",
      hideBelow: "xl",
      className: "text-muted-foreground tabular-nums",
      cell: (r) => <OneLine text={formatDateTime(r.updatedAt)} />,
    },
  ];

  const card = (r: OrderRequestSummary) => (
    <div
      className={cn(
        "flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-3 text-sm",
        isClosed(r.status) && "opacity-70",
      )}
    >
      <div className="flex min-w-0 items-center gap-2">
        <Code className="font-medium">{r.ref}</Code>
        <span className="ml-auto">{badge(r)}</span>
      </div>
      {/* Loại xuống dòng dưới: chung dòng với mã và nhãn trạng thái dài thì bị bóp còn ~25px ở 768 (do-vo 50636379675). */}
      <OneLine
        text={`${KIND_TEXT[r.kind]} · ${r.orderCode} · ${r.customerName ?? "—"}`}
        className="text-muted-foreground"
      />
    </div>
  );

  return (
    <ListDetail
      rows={rows}
      rowId={(r) => r.id}
      openId={openId}
      onOpen={(id) => {
        setDirty(false);
        setOpen(id);
      }}
      noun="Yêu cầu"
      dirty={dirty}
      wide={
        <>
          <PageHeader title="Yêu cầu về đơn hàng" aside={c === undefined ? "Đang tải" : `${String(c.open)} đang mở`} />
          {tabs}
          {closedPick}
          {filters}
          <DataTable
            columns={columns}
            rows={rows}
            rowId={(r) => r.id}
            noun="yêu cầu"
            state={listState(list)}
            onRetry={() => void list.refetch()}
            requestId={err instanceof ApiError ? err.requestId : undefined}
            empty={
              filtered || (status !== "" && status !== "open")
                ? {
                    title: "Không có yêu cầu nào khớp bộ lọc",
                    action: (
                      <Button variant="outline" size="sm" onClick={clearFilters}>
                        Bỏ mọi bộ lọc
                      </Button>
                    ),
                  }
                : status === "open"
                  ? {
                      title: "Không có yêu cầu đang mở",
                      text: "Yêu cầu mới từ website sẽ tự hiện ở đây.",
                      action: (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setStatus("");
                            pages.reset();
                          }}
                        >
                          Xem tất cả yêu cầu
                        </Button>
                      ),
                    }
                  : { title: "Chưa có yêu cầu nào", text: "Yêu cầu mới từ website sẽ tự hiện ở đây." }
            }
            card={card}
            pager={pages.pager(list, rows.length, filtered ? undefined : countOf(status))}
          />
        </>
      }
      compactHead={
        <div className="flex shrink-0 flex-col gap-2 border-b p-3">
          <h1 className="text-lg font-semibold max-md:sr-only">Yêu cầu về đơn hàng</h1>
          {tabs}
          {closedPick}
        </div>
      }
      compactRow={(r) => (
        <div className="flex min-w-0 flex-col gap-1 px-3 py-2.5 text-sm">
          <div className="flex min-w-0 items-center gap-2">
            <Code className="font-medium">{r.ref}</Code>
            <span className="ml-auto">{badge(r)}</span>
          </div>
          <OneLine text={`${KIND_TEXT[r.kind]} · ${r.customerName ?? "—"}`} className="text-xs text-muted-foreground" />
        </div>
      )}
      detail={(id) => (
        <RequestPanel
          key={id}
          id={id}
          canOrder={canOrder}
          canManage={can("order.requests.manage")}
          onDirty={setDirty}
        />
      )}
    />
  );
}
