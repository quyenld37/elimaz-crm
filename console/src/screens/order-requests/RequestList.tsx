// Danh sách Yêu cầu về đơn hàng /don/yeu-cau (kế hoạch M5 Task 207, M5-24; Task 486; mockup
// docs/mockups/m5/order-requests.html trạng thái A, F; HV03). Máy chủ trả mới nhất trước, lọc trạng thái (một, hay nhãn
// "Đang mở" = các trạng thái chưa đóng — mặc định), một loại, q (mã yêu cầu, mã đơn, SĐT, tên khách không dấu). Số trên
// nhãn đếm cả shop (countOrderRequests), không theo loại, ô tìm. Báo hiệu order_request.changed tải lại danh sách và
// số (yêu cầu mới tự hiện).
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  listOrderRequests,
  type OrderRequestKind,
  type OrderRequestPage,
  type OrderRequestStatus,
  type OrderRequestSummary,
} from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { shortTime, VN_TIME_ZONE } from "../../app/time";
import {
  DataTable,
  PageHeader,
  Segmented,
  Select,
  Stack,
  StatusChip,
  Tabs,
  FilterBar,
  type DataColumn,
  DetailDialog,
  useDetailParam,
} from "../../ui";
import { RequestDetail } from "./RequestDetail";
import { PAGE, REQUEST_TOPIC, usePerms, useRequestCounts } from "./requestData";
import { KINDS, KIND_TEXT, OPEN_STATUSES, STATUSES, STATUS_TEXT, isClosed, statusTone } from "./requestRules";
import "../don/don.css";
import "./order-requests.css";

const Q_MAX = 100;
const CLOSED_STATUSES = STATUSES.filter(isClosed);
/** Khóa của thẻ "Đã đóng ▾" trên thanh trạng thái (D15): gom ba trạng thái đã đóng và "Tất cả". */
const CLOSED_TAB = "closed";
const asKind = (v: string): OrderRequestKind | "" => KINDS.find((k) => k === v) ?? "";

/** Bộ lọc trạng thái của thanh nhãn: "open" là nhãn "Đang mở", "" là "Tất cả". */
type StatusFilter = OrderRequestStatus | "open" | "";

const dayMonth = new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", timeZone: VN_TIME_ZONE });

/** Chữ trạng thái của dòng; đã xác nhận đổi kèm hạn gửi hàng về (mockup A: "Đã xác nhận đổi · gửi trước 25/11"). */
function statusLine(r: OrderRequestSummary): string {
  const text = STATUS_TEXT[r.status];
  if (r.status !== "confirmed" || r.shipBackDeadline === undefined) return text;
  return `${text} · gửi trước ${dayMonth.format(new Date(r.shipBackDeadline))}`;
}

/** Số ảnh: đổi, trả hiện số (cả 0); hủy, hỏi không gửi ảnh → "—". */
const photos = (r: OrderRequestSummary): string =>
  r.kind === "exchange" || r.kind === "return" ? String(r.photoCount) : "—";

export function RequestList() {
  const perms = usePerms();
  // Task 714: chi tiết yêu cầu mở trong hộp ngay trên danh sách (?yc=<id>).
  const detail = useDetailParam("yc");
  const [status, setStatus] = useState<StatusFilter>("open");
  const [kind, setKind] = useState<OrderRequestKind | "">("");
  const [q, setQ] = useState("");
  const query = {
    ...(status === "open" ? { statuses: [...OPEN_STATUSES] } : status === "" ? {} : { status }),
    ...(kind === "" ? {} : { kind }),
    ...(q === "" ? {} : { q }),
    limit: PAGE,
  };
  const list = useInfiniteQuery({
    queryKey: queryKey(REQUEST_TOPIC, "list", query),
    // "" là trang đầu (chưa có con trỏ).
    initialPageParam: "",
    getNextPageParam: (last: OrderRequestPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listOrderRequests({ query: { ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
  });
  const rows = list.data?.pages.flatMap((p) => p.items);
  const counts = useRequestCounts();
  const filtered = (status !== "" && status !== "open") || kind !== "" || q !== "";
  const canOrder = perms.can("order.read");
  const closedMode = status !== "open" && !OPEN_STATUSES.some((o) => o === status);

  const countOf = (value: StatusFilter): number | undefined => {
    const c = counts.data;
    if (c === undefined) return undefined;
    if (value === "open") return c.open;
    if (value === "") return c.total;
    return c.statuses.find((x) => x.status === value)?.count;
  };
  const segLabel = (name: string, n: number | undefined) => (n === undefined ? name : `${name} ${String(n)}`);
  const tab = (value: StatusFilter, name: string) => {
    const n = countOf(value);
    return { key: value === "" ? "all" : value, label: name, ...(n === undefined ? {} : { count: n }) };
  };
  // Ô tìm tự giữ chữ (SearchField): đổi khóa để dựng lại ô rỗng khi bỏ mọi bộ lọc.
  const [searchKey, setSearchKey] = useState(0);
  const showAll = () => {
    setStatus("");
    setKind("");
    setQ("");
    setSearchKey((n) => n + 1);
  };

  const columns: DataColumn<OrderRequestSummary>[] = [
    {
      key: "ref",
      header: "Yêu cầu",
      phone: "title",
      cell: (r) => (
        <span className="who">
          <Link className="bold num" to={detail.href(r.id)}>
            {r.ref}
          </Link>
          <span className="small">{KIND_TEXT[r.kind]}</span>
        </span>
      ),
    },
    {
      key: "order",
      header: "Đơn",
      phone: "value",
      cell: (r) =>
        canOrder ? (
          <Link className="num" to={`/don/${r.orderId}`}>
            {r.orderCode}
          </Link>
        ) : (
          <span className="num">{r.orderCode}</span>
        ),
    },
    {
      key: "customer",
      header: "Khách",
      phone: "meta",
      cell: (r) => <span className="clamp2 wrap-any">{r.customerName ?? "—"}</span>,
    },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      cell: (r) => <StatusChip tone={statusTone(r.status)}>{statusLine(r)}</StatusChip>,
    },
    { key: "photos", header: "Ảnh", kind: "number", cell: (r) => <span className="num">{photos(r)}</span> },
    {
      key: "updated",
      header: "Cập nhật",
      kind: "date",
      phone: "hide",
      cell: (r) => <span className="small num">{shortTime(r.updatedAt)}</span>,
    },
  ];

  return (
    <div className="rq o-fb">
      <Stack gap="lg">
        <PageHeader title="Yêu cầu về đơn hàng" />
        <Stack gap="md">
          <Tabs
            label="Lọc theo trạng thái"
            value={status === "open" ? "open" : closedMode ? CLOSED_TAB : status}
            onChange={(k) => {
              if (k === CLOSED_TAB) setStatus(CLOSED_STATUSES[0] ?? "");
              else setStatus(k === "open" ? "open" : (OPEN_STATUSES.find((s) => s === k) ?? "open"));
            }}
            tabs={[
              tab("open", "Đang mở"),
              ...OPEN_STATUSES.map((s) => tab(s, STATUS_TEXT[s])),
              {
                key: CLOSED_TAB,
                label: "Đã đóng ▾",
                ...(counts.data === undefined ? {} : { count: counts.data.total - counts.data.open }),
              },
            ]}
          />
          {closedMode && (
            <Segmented
              label="Yêu cầu đã đóng"
              value={status === "" ? "all" : status}
              onChange={(k) => {
                setStatus(k === "all" ? "" : (CLOSED_STATUSES.find((s) => s === k) ?? "resolved"));
              }}
              options={[
                ...CLOSED_STATUSES.map((s) => ({ value: s, label: segLabel(STATUS_TEXT[s], countOf(s)) })),
                { value: "all", label: segLabel("Tất cả", countOf("")) },
              ]}
            />
          )}
          <FilterBar
            key={searchKey}
            search={{
              label: "Tìm yêu cầu",
              placeholder: "Tìm mã yêu cầu, mã đơn, tên khách (gõ không dấu cũng được)",
              onSearch: (v) => {
                // Hợp đồng listOrderRequests: q tối đa 100 ký tự (quá thì 400 và bảng lỗi mãi).
                setQ(v.trim().slice(0, Q_MAX));
              },
            }}
            extra={
              <div className="o-range">
                <Select
                  label="Loại yêu cầu"
                  value={kind}
                  onChange={(v) => {
                    setKind(asKind(v));
                  }}
                  options={[{ value: "", label: "Mọi loại" }, ...KINDS.map((k) => ({ value: k, label: KIND_TEXT[k] }))]}
                />
              </div>
            }
          />

          <DataTable<OrderRequestSummary>
            caption="Yêu cầu về đơn hàng"
            columns={columns}
            rows={rows}
            rowKey={(r) => r.id}
            rowClass={(r) => (isClosed(r.status) ? "is-muted" : undefined)}
            loading={list.isPending}
            loadingLabel="Đang tải danh sách yêu cầu"
            error={list.isError ? list.error : undefined}
            onRetry={() => void list.refetch()}
            filtered={filtered}
            filteredText="Không có yêu cầu nào khớp bộ lọc."
            onClearFilters={showAll}
            empty={{
              title: status === "open" ? "Không có yêu cầu đang mở" : "Chưa có yêu cầu nào",
              text: "Yêu cầu mới từ website sẽ tự hiện ở đây.",
              ...(status === "open" ? { action: { label: "Xem tất cả yêu cầu", onClick: showAll } } : {}),
            }}
            more={
              rows !== undefined && rows.length > 0
                ? {
                    shown: rows.length,
                    hasMore: list.hasNextPage,
                    noun: "yêu cầu",
                    loading: list.isFetchingNextPage,
                    onMore: () => void list.fetchNextPage(),
                  }
                : undefined
            }
          />
        </Stack>
      </Stack>
      <DetailDialog open={detail.id !== null} title="Yêu cầu về đơn" onClose={detail.close}>
        {detail.id !== null && <RequestDetail id={detail.id} inPanel />}
      </DetailDialog>
    </div>
  );
}
