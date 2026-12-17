// Danh sách Đợt flash sale /khuyen-mai/flash-sale (kế hoạch M5 Task 206, M5-23; mockup docs/mockups/m5/flash-sales.html
// trạng thái A, B; HV26). Máy chủ trả mới nhất trước, lọc một trạng thái (?status=); tải thêm theo con trỏ; tự tải lại 20 s
// và khi nhận báo hiệu flash_sale.changed. Tạo đợt nháp là hộp thoại; sau đó mở trang của đợt.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { listFlashSales, type FlashSaleStatus, type FlashSaleSummary, type FlashSalePage } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../live/LivePage";
import {
  Button,
  DataTable,
  EmptyState,
  ForbiddenState,
  Notice,
  PageHeader,
  Progress,
  Stack,
  StatusChip,
  Tabs,
  statusTone,
  type ActionMenuItem,
  type DataColumn,
  type TabItem,
  Tip,
} from "../../ui";
import { FLASH_TOPIC, PERM_MANAGE, usePerms } from "./flashData";
import { SaleFormDialog } from "./FlashDialogs";
import { RetryBox } from "./RetryBox";
import {
  DEFAULT_FILTER,
  IDLE_MS,
  STATUS_FILTERS,
  filterText,
  leftText,
  periodText,
  saleSub,
  statusChip,
} from "./flashRules";
import "../don/don.css";
import "./flash-sales.css";

const PAGE = 20;
const tabs: TabItem[] = STATUS_FILTERS.map((s) => ({ key: s, label: filterText(s) }));
const asStatus = (k: string): FlashSaleStatus | "" => STATUS_FILTERS.find((s) => s === k) ?? "";

function columns(now: number): DataColumn<FlashSaleSummary>[] {
  return [
    {
      key: "name",
      header: "Đợt",
      phone: "title",
      cell: (s) => (
        <div className="nm">
          <Tip text={s.name}>
            <b className="ellip">{s.name}</b>
          </Tip>
          <span className="small muted">{saleSub(s, now)}</span>
        </div>
      ),
    },
    {
      key: "period",
      header: "Giờ mở → giờ đóng (giờ VN)",
      phone: "meta",
      cell: (s) => <span className="num small">{periodText(s)}</span>,
    },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      cell: (s) => <StatusChip tone={statusTone("flashSale", s.status)}>{statusChip(s.status).label}</StatusChip>,
    },
    {
      key: "sold",
      header: "Đã bán / suất",
      phone: "value",
      cell: (s) =>
        s.status === "draft" ? (
          <span className="num">{`— / ${String(s.quantity)}`}</span>
        ) : (
          <Progress value={s.sold} max={s.quantity} warnText="sắp hết" />
        ),
    },
    { key: "left", header: "Còn", phone: "hide", cell: (s) => <span className="small">{leftText(s, now)}</span> },
  ];
}

/** Menu "…" của một dòng: mở trang của đợt (Sửa khi nháp, Xem khi đã đóng). */
function rowMenu(s: FlashSaleSummary, go: (to: string) => void): readonly ActionMenuItem[] {
  return [
    {
      label: s.status === "draft" ? "Sửa" : s.status === "closed" ? "Xem" : "Mở",
      icon: s.status === "draft" ? "edit" : "view",
      onSelect: () => {
        go(`/khuyen-mai/flash-sale/${s.id}`);
      },
    },
  ];
}

export function FlashSaleList() {
  const perms = usePerms();
  const navigate = useNavigate();
  const [status, setStatus] = useState<FlashSaleStatus | "">(DEFAULT_FILTER);
  const [creating, setCreating] = useState(false);
  const canManage = perms.can(PERM_MANAGE);

  const query = { ...(status === "" ? {} : { status }), limit: PAGE };
  const list = useInfiniteQuery({
    queryKey: queryKey(FLASH_TOPIC, "list", query),
    initialPageParam: "",
    refetchInterval: IDLE_MS,
    getNextPageParam: (last: FlashSalePage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listFlashSales({ query: { ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const now = useNow(30_000);

  const create = canManage && (
    <Button
      variant="primary"
      onClick={() => {
        setCreating(true);
      }}
    >
      + Tạo đợt
    </Button>
  );
  const createAction = canManage
    ? {
        label: "+ Tạo đợt",
        onClick: () => {
          setCreating(true);
        },
      }
    : undefined;

  function body() {
    if (list.isError) {
      if (list.error instanceof ApiError && list.error.status === 403) {
        return <ForbiddenState what="xem flash sale" permissionName="promotion.flash.read" />;
      }
      return (
        <RetryBox
          title="Chưa tải được danh sách đợt."
          text="Kiểm tra mạng rồi thử lại. Danh sách cũ không hiện để tránh thao tác nhầm trên đợt đã đổi."
          onRetry={() => {
            void list.refetch();
          }}
        />
      );
    }
    if (list.isSuccess && rows.length === 0) {
      return status === "" ? (
        <EmptyState
          title="Chưa có đợt flash sale"
          text="Tạo đợt nháp, thêm món và số suất, rồi bấm Lên lịch để giữ suất."
          action={createAction}
        />
      ) : (
        <EmptyState title="Không có đợt nào ở trạng thái này" />
      );
    }
    return (
      <div className="fs-table">
        <Stack gap="sm">
          <DataTable
            caption="Đợt flash sale"
            columns={columns(now)}
            rowActions={(s) => rowMenu(s, (to) => void navigate(to))}
            actionsLabel={(s) => `Thao tác đợt ${s.name}`}
            rows={list.isSuccess ? rows : undefined}
            rowKey={(s) => s.id}
            loading={list.isPending}
            loadingLabel="Đang tải danh sách đợt"
            more={{
              shown: rows.length,
              hasMore: list.hasNextPage,
              noun: "đợt",
              step: PAGE,
              onMore: () => {
                void list.fetchNextPage();
              },
              loading: list.isFetchingNextPage,
            }}
          />
        </Stack>
      </div>
    );
  }

  return (
    <Stack gap="lg">
      <PageHeader
        crumbs={[{ label: "Khuyến mãi" }, { label: "Flash sale" }]}
        title="Flash sale"
        actions={create}
        meta="Giá rất thấp, số suất có hạn, mở đúng giờ trên website · giờ nhập theo giờ Việt Nam · tự cập nhật mỗi 20 giây"
      />
      <Notice tone="info">
        Bấm Lên lịch là số suất được giữ riêng khỏi bán thường ngay (lên đơn, chat, website), không đợi tới giờ mở.
      </Notice>
      {perms.loaded && !canManage && (
        <Notice tone="info">Bạn chỉ có quyền xem flash sale (thiếu quyền "Quản lý flash sale").</Notice>
      )}
      <Stack gap="md">
        <Tabs
          label="Lọc theo trạng thái"
          tabs={tabs}
          value={status}
          onChange={(k) => {
            setStatus(asStatus(k));
          }}
        />
        {body()}
      </Stack>
      {creating && (
        <SaleFormDialog
          onClose={() => {
            setCreating(false);
          }}
          onDone={(s) => {
            setCreating(false);
            void navigate(`/khuyen-mai/flash-sale/${s.sale.id}`);
          }}
        />
      )}
    </Stack>
  );
}
