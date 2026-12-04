// Cần gọi lại /ops/callbacks (kế hoạch M3 Task 135; VC07, KH09; dựng lại bằng src/ui, Task 571, HV20). Quá hạn đứng đầu
// (máy chủ sắp), nhãn "Quá hạn 3 giờ"; bảng tải thêm theo con trỏ ("Tải thêm" khi còn nextCursor). Bấm "Gọi lại" ở một
// dòng mở khung bên phải (CallbackDrawer): nút Gọi, kết quả, "Lưu và sang đơn tiếp". SĐT không có trong danh sách: chỉ
// đọc (getOrder) khi bấm "Hiện số để gọi".
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { listCallbackTasks, type CallbackTask } from "../../api";
import { unwrap } from "../../app/errors";
import { useNow } from "../../app/useNow";
import { Button, DataTable, Notice, Segmented, Select, StatusChip, type DataColumn } from "../../ui";
import { carrierName } from "../shipping/QuoteTable";
import { AssignDialog } from "./AssignDialog";
import { CallbackDrawer } from "./CallbackDrawer";
import { callbacksKey, usePerms, useOpsCounts, useOpsPaged } from "./opsData";
import { OpsFrame, pagedTable, refreshError } from "./OpsTabs";
import { clock, dueText, overdueLabel, riskChip, statsText, statusText } from "./opsRules";
import "./ops.css";

type StatusFilter = "" | "open" | "in_progress" | "done";
// G2: bốn trạng thái gom vào một ô chọn; "" (đang mở) là giá trị "active" của ô.
const STATUS_FILTERS = [
  { value: "active", label: "Đang mở" },
  { value: "open", label: "Chưa xử lý" },
  { value: "in_progress", label: "Đang xử lý" },
  { value: "done", label: "Đã xong" },
];

type Who = "all" | "mine" | "none";
const WHO_FILTERS = [
  { value: "mine", label: "Của tôi" },
  { value: "none", label: "Chưa ai nhận" },
  { value: "all", label: "Tất cả" },
];

const isClosed = (t: CallbackTask) => t.status === "done" || t.status === "closed";

export function CallbacksPage() {
  const perms = usePerms();
  const [status, setStatus] = useState<StatusFilter>("");
  const [who, setWho] = useState<Who>("all");
  const mine = who === "mine";
  // Khung gọi và hộp giao việc mở cho một việc: giữ mã đã bấm, nhưng gửi đi bản mới nhất trong danh sách (sau 409
  // danh sách tải lại, khung phải dùng version mới, không thì lưu lại cứ 409 mãi).
  const [openId, setOpenId] = useState<string | null>(null);
  const [assignId, setAssignId] = useState<string | null>(null);
  const counts = useOpsCounts().data;
  const now = useNow();
  const { list } = useOpsPaged(callbacksKey(status, mine), (query) =>
    unwrap(
      listCallbackTasks({ query: { ...query, ...(status === "" ? {} : { status }), assignee: mine ? "me" : "any" } }),
    ),
  );
  const loaded = list.data?.pages.flatMap((p) => p.items);
  const rows = who === "none" ? loaded?.filter((r) => r.assignee === undefined) : loaded;
  // Bộ lọc "Chưa ai nhận" chạy ở trình duyệt: các trang đã tải đều có người nhận mà còn con trỏ thì lấy trang kế, không
  // báo "không có việc" khi máy chủ còn.
  const { hasNextPage, isFetchingNextPage, isError, fetchNextPage } = list;
  const needMore = who === "none" && rows?.length === 0 && hasNextPage && !isFetchingNextPage && !isError;
  useEffect(() => {
    if (needMore) void fetchNextPage();
  }, [needMore, fetchNextPage]);
  const byId = (id: string | null) => (id === null ? null : (loaded?.find((r) => r.id === id) ?? null));
  const canWork = perms.can("fulfillment.callbacks.work");
  const canManage = perms.can("identity.users.manage");
  const current = byId(openId);
  const assignFor = byId(assignId);
  // Việc kế tiếp để "Lưu và sang đơn tiếp": dòng liền sau trong bảng đang xem, còn mở.
  const nextOf = (t: CallbackTask): CallbackTask | null => {
    const at = rows?.findIndex((r) => r.id === t.id) ?? -1;
    return rows?.slice(at + 1).find((r) => !isClosed(r)) ?? null;
  };
  const openCount = list.data?.pages[0]?.openCount;
  const open = counts?.callbacksOpen ?? openCount;
  const meta =
    open === undefined
      ? "Đơn giao thất bại cần gọi lại khách."
      : `${open.toLocaleString("vi-VN")} việc mở${
          counts === undefined ? "" : ` · ${counts.callbacksOverdue.toLocaleString("vi-VN")} quá hạn`
        }`;
  // Cột mã đơn đứng đầu: trên điện thoại là tiêu đề thẻ, chip hạn gọi nằm bên phải (ux-0312, mockup don.html 390).
  const columns: DataColumn<CallbackTask>[] = [
    {
      key: "order",
      header: "Đơn · khách",
      phone: "title",
      cell: (t) => (
        <span className="ops-who">
          <Link className="num bold" to={`/don/${t.orderId}`}>
            {t.orderCode}
          </Link>
          <span className="small ellip-2">{t.customerName ?? "Khách"}</span>
          {t.deliveryStats !== undefined && (
            <span className="ops-stats xs muted">
              {statsText(t.deliveryStats)}
              {/* Nhãn tính cách khách: chỉ để chú ý khi gọi, không phải việc gấp (DESIGN.md: không đỏ). */}
              {riskChip(t.deliveryStats.risk) !== null && (
                <StatusChip tone="attention">{riskChip(t.deliveryStats.risk) ?? ""}</StatusChip>
              )}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "due",
      header: "Hạn gọi",
      phone: "badge",
      cell: (t) => {
        const late = overdueLabel(t, now);
        // Chip chỉ ghi trạng thái ngắn; giờ hẹn gọi lại là dòng phụ (chip dài vỡ hai dòng trên điện thoại).
        const st = statusText({ status: t.status });
        return (
          <span className="ops-who ops-due">
            {late !== null && <StatusChip tone="danger">{late}</StatusChip>}
            {st !== "" && <StatusChip tone="current">{st}</StatusChip>}
            <span className="xs muted num">
              {[
                dueText(t.dueAt),
                t.status === "in_progress" && t.nextCallAt !== undefined ? `gọi lại ${clock(t.nextCallAt)}` : "",
              ]
                .filter((x) => x !== "")
                .join(" · ")}
            </span>
          </span>
        );
      },
    },
    {
      key: "why",
      header: "Giao thất bại",
      phone: "meta",
      cell: (t) => (
        <span className="ops-who small">
          <span className="xs muted">{`Lần ${String(t.attemptNo)}${t.carrierKey === undefined ? "" : ` · ${carrierName(t.carrierKey, t.carrierKey)}`}`}</span>
          <span>{t.failedReason ?? "Giao thất bại"}</span>
        </span>
      ),
    },
    {
      key: "who",
      header: "Người làm",
      phone: "hide",
      cell: (t) =>
        t.assignee === undefined ? (
          <span className="muted small">Chưa ai nhận</span>
        ) : (
          <span className="small">{t.assignee.id === perms.userId ? `${t.assignee.name} (bạn)` : t.assignee.name}</span>
        ),
    },
    {
      key: "act",
      header: <span className="sr-only">Thao tác</span>,
      cell: (t) =>
        !isClosed(t) &&
        canWork && (
          <span className="c-act">
            <Button
              size="sm"
              onClick={() => {
                setOpenId(t.id);
              }}
            >
              Gọi lại
            </Button>
          </span>
        ),
    },
  ];
  const stale = refreshError(list);
  return (
    <OpsFrame title="Cần gọi lại" meta={meta}>
      <div className="ops-filters">
        <Segmented
          label="Người làm"
          value={who}
          options={WHO_FILTERS}
          onChange={(v) => {
            setWho(v === "mine" || v === "none" ? v : "all");
          }}
        />
        <Select
          label="Trạng thái"
          value={status === "" ? "active" : status}
          options={STATUS_FILTERS}
          onChange={(v) => {
            setStatus(v === "open" || v === "in_progress" || v === "done" ? v : "");
          }}
        />
      </div>
      {stale !== null && <Notice tone="err">{stale}</Notice>}
      <DataTable
        caption="Việc cần gọi lại"
        columns={columns}
        rowKey={(t) => t.id}
        empty={{ title: "Không có đơn cần gọi lại", text: "Mỗi lần hãng báo giao thất bại, đơn tự vào đây." }}
        {...pagedTable(list, "việc", rows)}
      />
      {current !== null && (
        <CallbackDrawer
          key={current.id}
          task={current}
          next={nextOf(current)}
          canManage={canManage}
          onOpenNext={(t) => {
            setOpenId(t.id);
          }}
          onAssign={(t) => {
            setAssignId(t.id);
          }}
          onClose={() => {
            setOpenId(null);
          }}
        />
      )}
      {assignFor !== null && (
        <AssignDialog
          task={assignFor}
          onClose={() => {
            setAssignId(null);
          }}
        />
      )}
    </OpsFrame>
  );
}
