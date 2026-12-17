// Chờ duyệt gửi /ops/dispatch-review (Task 583, tự gửi hãng D; đề xuất docs/superpowers/plans/
// 2026-11-29-crm-tu-gui-hang-de-xuat.md mục 1, 3, 6; ux-2911 G5 "Mở đơn", "Hủy đơn…" vào ⋯, G6 chip lọc bật/tắt; mockup docs/mockups/tu-gui-hang/can-duyet.html). Đơn Website bị bộ
// chấm luật chặn, cũ nhất trước, mỗi đơn kèm MỌI lý do. Màn không tự chấm luật. Mỗi đơn: Gửi… (chọn tài khoản hãng,
// createShipment), Mở đơn (sửa ở chi tiết đơn), Hủy đơn (cancelOrder). Không chọn nhiều đơn: đơn rủi ro xem từng đơn.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import { getAutoDispatchSettings, type DispatchReviewItem } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  ActionMenu,
  Button,
  DataTable,
  FilterBar,
  Notice,
  PageHeader,
  Stack,
  StatusChip,
  Tabs,
  formatMoney,
  Tip,
} from "../../ui";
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
          <Tip text={r.code}>
            <b className={r.status === "warn" ? "dr-code" : "dr-code dr-code-block"}>{r.code}</b>
          </Tip>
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
  const nav = useNavigate();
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
  const failed = list.isError && list.data === undefined ? list.error : undefined;

  return (
    <div className="dr">
      <Stack gap="lg">
        <PageHeader
          title="Chờ duyệt gửi"
          crumbs={[{ label: "Giao hàng" }, { label: "Chờ duyệt gửi" }]}
          meta={`${counts === undefined ? "Đơn" : `${counts.total.toLocaleString("vi-VN")} đơn`} Website bị luật tự gửi chặn · gửi, sửa hoặc hủy từng đơn, không gửi hàng loạt`}
        />
        {shadow.data?.shadow === true && (
          <Notice tone="info">Chạy thử bóng đang bật: hệ thống chưa tự gửi đơn nào, nhân viên vẫn gửi tay.</Notice>
        )}
        <Stack gap="md">
          <Tabs
            label="Nhóm lý do"
            tabs={tabs}
            value={filter.group}
            onChange={(k) => {
              set({ group: GROUPS.find((g) => g === k) ?? "" });
            }}
          />
          <div className="dr-bar">
            <FilterBar
              search={{
                label: "Tìm mã đơn",
                placeholder: "Tìm mã đơn…",
                defaultValue: filter.code,
                onSearch: (code) => {
                  set({ code });
                },
              }}
            />
            <Button
              variant={filter.changed ? "primary" : "secondary"}
              aria-pressed={filter.changed}
              onClick={() => {
                set({ changed: !filter.changed });
              }}
            >
              {`${CHANGED_LABEL}${counts === undefined ? "" : ` (${String(counts.changed)})`}`}
            </Button>
          </div>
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
                phone: "title",
                cell: (it) => (
                  <span className="dr-order">
                    <Link className="num bold" to={`/don/${it.orderId}`}>
                      {it.orderCode}
                    </Link>
                    <span className="xs muted">{channelLabel(it.channel)}</span>
                    {it.changed && <StatusChip tone="attention">Đơn đã đổi, chờ chấm lại</StatusChip>}
                  </span>
                ),
              },
              {
                key: "cod",
                header: "Tiền thu hộ",
                kind: "money",
                phone: "value",
                cell: (it) => formatMoney(it.codAmount),
              },
              { key: "why", header: "Lý do cần duyệt", phone: "meta", cell: (it) => <Reasons it={it} /> },
              {
                key: "carrier",
                header: "Hãng dự kiến",
                truncate: true,
                width: "140px",
                cell: (it) => (it.carrierKey === "" ? "—" : it.carrierKey),
              },
              { key: "wait", header: "Chờ", kind: "number", cell: (it) => waitText(it.decidedAt, now) },
              {
                key: "acts",
                header: <span className="sr-only">Thao tác</span>,
                cell: (it) => (
                  <span className="dr-acts">
                    {canShip && (
                      <Button
                        size="sm"
                        disabledReason={sendBlockedReason(it)}
                        onClick={() => {
                          setOpen({ kind: "send", item: it });
                        }}
                      >
                        Gửi
                      </Button>
                    )}
                    <ActionMenu
                      label={`Thêm thao tác cho đơn ${it.orderCode}`}
                      items={[
                        {
                          label: "Mở đơn",
                          onSelect: () => {
                            void nav(`/don/${it.orderId}`);
                          },
                        },
                        ...(canCancel
                          ? [
                              {
                                label: "Hủy đơn…",
                                danger: true,
                                onSelect: () => {
                                  setOpen({ kind: "cancel", item: it });
                                },
                              },
                            ]
                          : []),
                      ]}
                    />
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
        </Stack>
      </Stack>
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
