// Cần duyệt trước khi gửi /ops/dispatch-review (Task 583, tự gửi hãng D; đề xuất docs/superpowers/plans/
// 2026-11-29-crm-tu-gui-hang-de-xuat.md mục 1, 3, 6; mockup docs/mockups/tu-gui-hang/can-duyet.html). Đơn Website bị bộ
// chấm luật chặn, cũ nhất trước, mỗi đơn kèm MỌI lý do. Màn không tự chấm luật. Mỗi đơn: Gửi… (chọn tài khoản hãng,
// createShipment), Mở đơn (sửa ở chi tiết đơn), Hủy đơn (cancelOrder). Không chọn nhiều đơn: đơn rủi ro xem từng đơn.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { getAutoDispatchSettings, type DispatchReviewItem } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Banner, Button, Checkbox, DataTable, FilterBar, PageHeader, StatusChip, Tabs, formatMoney } from "../../ui";
import { usePerms } from "../don/orderData";
import { useNow } from "../live/LivePage";
import {
  GROUPS,
  GROUP_LABEL,
  channelLabel,
  sendBlockedReason,
  useDispatchReviews,
  waitText,
  type GroupFilter,
  type ReviewFilter,
} from "./dispatchReviewData";
import { CancelDialog, SendDialog } from "./ReviewDialogs";
import "./dispatchReview.css";

type Open = { kind: "send" | "cancel"; item: DispatchReviewItem } | null;

const CHANGED_LABEL = "Đơn đã đổi sau khi chấm";

function Reasons({ it }: { it: DispatchReviewItem }) {
  return (
    <ul className="dr-why" aria-label={`Lý do của đơn ${it.orderCode}`}>
      {it.reasons.map((r) => (
        <li key={r.code}>
          <b className={r.status === "warn" ? "dr-code" : "dr-code dr-code-block"}>{r.code}</b>
          <span>
            {r.reason}
            {r.status === "warn" && <span className="muted"> (cảnh báo)</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

export function DispatchReviewPage() {
  const perms = usePerms();
  const now = useNow(60_000);
  const [filter, setFilter] = useState<ReviewFilter>({ group: "", changed: false, code: "" });
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [open, setOpen] = useState<Open>(null);
  const { list, rows, counts } = useDispatchReviews(filter);
  const shadow = useQuery({
    queryKey: queryKey("fulfillment.auto_dispatch", "settings"),
    enabled: perms.can("fulfillment.auto_dispatch.manage"),
    retry: false,
    queryFn: () => unwrap(getAutoDispatchSettings()),
  });
  const canShip = perms.can("fulfillment.ship");
  const canCancel = perms.can("order.cancel");
  const set = (p: Partial<ReviewFilter>) => {
    setFilter((f) => ({ ...f, ...p }));
  };
  const filtered = filter.group !== "" || filter.changed || filter.code.trim() !== "";
  const tabCount = (g: GroupFilter) => (g === "" ? counts?.total : counts?.[g]);
  const tabs = [
    { key: "", label: "Tất cả", count: tabCount("") },
    ...GROUPS.map((g) => ({ key: g, label: GROUP_LABEL[g], count: tabCount(g) })),
  ];
  const chips = filter.changed ? [{ key: "changed", label: CHANGED_LABEL }] : [];
  const failed = list.isError && list.data === undefined ? list.error : undefined;

  return (
    <div className="dr">
      <PageHeader
        title="Cần duyệt trước khi gửi"
        crumbs={[{ label: "Vận chuyển" }, { label: "Cần duyệt trước khi gửi" }]}
        actions={
          shadow.data?.shadow === true ? <StatusChip tone="off">Chạy bóng: chưa gửi thật</StatusChip> : undefined
        }
      />
      <p className="small muted">
        Đơn Website bị luật tự gửi chặn. Gửi, sửa hoặc hủy từng đơn; không có nút gửi hàng loạt.
      </p>
      {shadow.data?.shadow === true && (
        <Banner>
          Chạy thử bóng đang bật: danh sách này là kết quả chấm thử, hệ thống chưa tự gửi đơn nào. Nhân viên vẫn gửi tay
          như cũ.
        </Banner>
      )}
      <Tabs
        label="Nhóm lý do"
        tabs={tabs}
        value={filter.group}
        onChange={(k) => {
          set({ group: GROUPS.find((g) => g === k) ?? "" });
        }}
      />
      <FilterBar
        search={{
          label: "Tìm mã đơn",
          placeholder: "Tìm mã đơn…",
          defaultValue: filter.code,
          onSearch: (code) => {
            set({ code });
          },
        }}
        filterCount={filter.changed ? 1 : 0}
        filtersOpen={filtersOpen}
        onToggleFilters={() => {
          setFiltersOpen((v) => !v);
        }}
        chips={chips}
        onRemoveChip={() => {
          set({ changed: false });
        }}
        panel={
          <Checkbox
            label={`${CHANGED_LABEL}${counts === undefined ? "" : ` (${String(counts.changed)})`}`}
            checked={filter.changed}
            onChange={(v) => {
              set({ changed: v });
            }}
          />
        }
      />
      <DataTable
        caption="Đơn cần duyệt trước khi gửi"
        rows={failed !== undefined ? undefined : list.isPending ? undefined : rows}
        rowKey={(it) => it.orderId}
        loading={list.isPending}
        loadingLabel="Đang tải đơn cần duyệt"
        refreshing={list.isFetching && !list.isPending && !list.isFetchingNextPage}
        error={failed}
        onRetry={() => void list.refetch()}
        empty={{
          title: "Không có đơn nào cần duyệt",
          text: "Mọi đơn đủ điều kiện đã đi lô gửi, hoặc chưa có đơn bị chặn.",
        }}
        filtered={filtered}
        onClearFilters={() => {
          setFilter({ group: "", changed: false, code: "" });
        }}
        columns={[
          {
            key: "order",
            header: "Đơn",
            cell: (it) => (
              <span className="dr-order">
                <Link className="num bold" to={`/don/${it.orderId}`}>
                  {it.orderCode}
                </Link>
                <span className="xs muted">{channelLabel(it.channel)}</span>
                {it.changed && <StatusChip tone="danger">Đơn đã đổi, chờ chấm lại</StatusChip>}
              </span>
            ),
          },
          { key: "cod", header: "Tiền thu hộ", align: "right", cell: (it) => formatMoney(it.codAmount) },
          { key: "why", header: "Lý do cần duyệt", cell: (it) => <Reasons it={it} /> },
          { key: "carrier", header: "Hãng dự kiến", cell: (it) => (it.carrierKey === "" ? "—" : it.carrierKey) },
          { key: "wait", header: "Chờ", cell: (it) => waitText(it.decidedAt, now) },
          {
            key: "acts",
            header: "Thao tác",
            cell: (it) => (
              <span className="dr-acts">
                {canShip && (
                  <Button
                    size="sm"
                    variant="primary"
                    disabledReason={sendBlockedReason(it)}
                    onClick={() => {
                      setOpen({ kind: "send", item: it });
                    }}
                  >
                    Gửi…
                  </Button>
                )}
                <Button size="sm" to={`/don/${it.orderId}`}>
                  Mở đơn
                </Button>
                {canCancel && (
                  <Button
                    size="sm"
                    variant="danger-line"
                    onClick={() => {
                      setOpen({ kind: "cancel", item: it });
                    }}
                  >
                    Hủy đơn
                  </Button>
                )}
              </span>
            ),
          },
        ]}
        more={{
          shown: rows.length,
          total: filter.group === "" && !filter.changed && filter.code.trim() === "" ? counts?.total : undefined,
          hasMore: list.hasNextPage,
          noun: "đơn",
          onMore: () => void list.fetchNextPage(),
          loading: list.isFetchingNextPage,
        }}
      />
      {open?.kind === "send" && (
        <SendDialog
          item={open.item}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
      {open?.kind === "cancel" && (
        <CancelDialog
          item={open.item}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </div>
  );
}
