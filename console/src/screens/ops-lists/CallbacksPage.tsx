// Cần gọi lại /ops/callbacks (kế hoạch M3 Task 135; VC07, KH09; dựng lại bằng src/ui, Task 571, HV20). Quá hạn đứng đầu
// (máy chủ sắp), nhãn "Quá hạn 3 giờ"; bảng tải thêm theo con trỏ ("Tải thêm" khi còn nextCursor). Bấm "Gọi lại" ở một
// dòng mở khung bên phải (CallbackDrawer): nút Gọi, kết quả, "Lưu và sang đơn tiếp". SĐT không có trong danh sách: chỉ
// đọc (getOrder) khi bấm "Hiện số để gọi".
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { listCallbackTasks, type CallbackTask } from "../../api";
import { unwrap } from "../../app/errors";
import { useNow } from "../../app/useNow";
import { Button, DataTable, Notice, Segmented, StatusChip, type DataColumn } from "../../ui";
import { carrierName } from "../shipping/QuoteTable";
import { AssignDialog } from "./AssignDialog";
import { CallbackDrawer } from "./CallbackDrawer";
import { callbacksKey, reloadOps, useClaimCallback, usePerms, useOpsCounts, useOpsPaged } from "./opsData";
import { OpsFrame, pagedTable, refreshError } from "./OpsTabs";
import { dueText, overdueLabel, riskChip, statsText, statusText } from "./opsRules";
import "./ops.css";

type StatusFilter = "" | "open" | "in_progress" | "done";
const STATUS_FILTERS = [
  { value: "", label: "Đang mở" },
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
  const qc = useQueryClient();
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
  const claim = useClaimCallback(perms.userId);
  const columns: DataColumn<CallbackTask>[] = [
    {
      key: "due",
      header: "Hạn gọi",
      cell: (t) => {
        const late = overdueLabel(t, now);
        const st = statusText(t);
        return (
          <span className="who-c">
            {late !== null && <StatusChip tone="danger">{late}</StatusChip>}
            {st !== "" && <StatusChip tone="current">{st}</StatusChip>}
            <span className="xs muted num">{dueText(t.dueAt)}</span>
          </span>
        );
      },
    },
    {
      key: "order",
      header: "Đơn · khách",
      truncate: true,
      cell: (t) => (
        <span className="who-c">
          <Link className="num bold" to={`/don/${t.orderId}`}>
            {t.orderCode}
          </Link>
          <span className="small ellip-2">{t.customerName ?? "Khách"}</span>
          {t.deliveryStats !== undefined && (
            <span className="xs muted">
              {statsText(t.deliveryStats)}
              {riskChip(t.deliveryStats.risk) !== null && (
                <StatusChip tone="danger">{riskChip(t.deliveryStats.risk) ?? ""}</StatusChip>
              )}
            </span>
          )}
        </span>
      ),
    },
    {
      key: "why",
      header: "Giao thất bại",
      cell: (t) => (
        <span className="who-c small">
          <span className="xs muted">{`Lần ${String(t.attemptNo)}${t.carrierKey === undefined ? "" : ` · ${carrierName(t.carrierKey, t.carrierKey)}`}`}</span>
          <span>{t.failedReason ?? "Giao thất bại"}</span>
        </span>
      ),
    },
    {
      key: "who",
      header: "Người làm",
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
            {t.assignee === undefined && (
              <Button
                size="sm"
                loading={claim.pending}
                onClick={() => {
                  void claim.run(t).then(() => {
                    reloadOps(qc);
                  });
                }}
              >
                Nhận việc
              </Button>
            )}
            <Button
              size="sm"
              variant="primary"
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
    <OpsFrame
      title="Cần gọi lại"
      sub="Đơn giao thất bại cần gọi lại khách: quá hạn đứng đầu; tự tải lại khi có báo hiệu và mỗi 20 giây."
    >
      <Segmented
        label="Người làm"
        value={who}
        options={WHO_FILTERS}
        onChange={(v) => {
          setWho(v === "mine" || v === "none" ? v : "all");
        }}
      />
      <Segmented
        label="Trạng thái"
        value={status}
        options={STATUS_FILTERS}
        onChange={(v) => {
          setStatus(v === "open" || v === "in_progress" || v === "done" ? v : "");
        }}
      />
      {claim.message !== null && <Notice tone="err">{claim.message}</Notice>}
      {stale !== null && <Notice tone="err">{stale}</Notice>}
      <DataTable
        caption="Việc cần gọi lại"
        columns={columns}
        rowKey={(t) => t.id}
        empty={{ title: "Không có đơn cần gọi lại", text: "Mỗi lần hãng báo giao thất bại, đơn tự vào đây." }}
        refreshing={claim.pending}
        {...pagedTable(list, "việc", rows)}
      />
      {rows !== undefined && rows.length > 0 && (
        <p className="ops-foot small muted">
          {`${(openCount ?? rows.length).toLocaleString("vi-VN")} việc mở${
            counts === undefined ? "" : ` · ${String(counts.callbacksOverdue)} quá hạn`
          }. Sắp theo hạn gọi, quá hạn trước.`}
        </p>
      )}
      <p className="hint">
        Số điện thoại chỉ hiện khi bấm "Hiện số để gọi" (giảm lộ trên màn chia sẻ); nút "Gọi" mở ứng dụng điện thoại và
        nhận việc cho bạn. Mỗi lần giao thất bại sinh một việc, hạn 24 giờ.
      </p>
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
