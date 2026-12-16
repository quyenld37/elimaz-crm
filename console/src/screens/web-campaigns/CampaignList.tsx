// Danh sách Chiến dịch giảm giá /khuyen-mai/chien-dich (kế hoạch M5 Task 458, M5-46; mockup
// docs/mockups/m5/web-campaigns.html trạng thái A, C, D; HV16). Máy chủ trả mới nhất trước, lọc một trạng thái hiển thị,
// q theo tên; tải thêm theo con trỏ, luôn 20 dòng mỗi lần (W4); bấm chỗ nào trên dòng cũng mở trang sửa (W1). Kích hoạt, tạm dừng, sửa khi đang chạy, xóa là hộp thoại
// trên danh sách. Báo hiệu promotion.web_campaign tải lại danh sách.
// Task 701 (mockup ux-1612 chien-dich): cột Kết quả "N đơn · X" lấy từ báo cáo Chiết khấu (dòng kind=campaign, ghép theo
// mã chiến dịch) của 365 ngày tới hôm nay; chỉ khi người xem có report.sales.read. "Còn …" về dưới thanh thời gian.
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router";
import {
  getSalesDiscountsReport,
  listWebCampaigns,
  type SalesDiscountRow,
  type WebCampaign,
  type WebCampaignPage,
  type WebCampaignStatus,
} from "../../api";
import { shortMoney } from "../reports/HourChart";
import { addDays, vnToday } from "../reports/period";
import { useReportAccess } from "../reports/reportAccess";
import { errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  Button,
  DataTable,
  FilterBar,
  Notice,
  PageHeader,
  Progress,
  Stack,
  StatusChip,
  Tabs,
  toast,
  RowActions,
  type ActionMenuItem,
  type RowIcon,
  type DataColumn,
  type TabItem,
} from "../../ui";
import { CAMPAIGN_TOPIC, reloadCampaigns, storeCampaign, usePerms } from "./campaignData";
import { DeleteDialog, StateDialog, type StateMode } from "./CampaignDialogs";
import {
  PAGE_SIZE,
  DEFAULT_TAB,
  LIST_TABS,
  TEXT_READ_ONLY,
  campaignLink,
  linkText,
  periodText,
  remainingText,
  rowActions,
  rowSub,
  statusChip,
  statusText,
  timeProgress,
  type RowAction,
} from "./campaignRules";
import "../don/don.css";
import "./web-campaigns.css";

type Open = { kind: StateMode | "delete"; campaign: WebCampaign } | null;

const ACTION_TEXT: Readonly<Record<RowAction, string>> = {
  edit: "Sửa",
  pauseEdit: "Sửa…",
  pause: "Tạm dừng…",
  enable: "Kích hoạt…",
  delete: "Xóa…",
  copy: "Chép liên kết",
};
// Thao tác hay dùng thành nút icon bấm thẳng trên laptop (RowActions); Tạm dừng, Kích hoạt còn trong ⋯.
const ACTION_ICON: Partial<Record<RowAction, RowIcon>> = {
  edit: "edit",
  pauseEdit: "edit",
  delete: "delete",
  copy: "copy",
};

const asStatus = (v: string): WebCampaignStatus | "" => LIST_TABS.find((s) => s === v) ?? "";

/**
 * Ô chọn của thanh lọc: options là [giá trị, chữ]. Còn dùng ở birthday-gifts (BatchList, CustomersTab). Giữ <select> gốc:
 * ui/Select đổi thành ô có tìm khi quá 7 lựa chọn (13 tháng) — đổi cách dùng của màn Quà sinh nhật, thuộc task chuyển màn đó.
 */
export function Pick(o: { label: string; value: string; options: [string, string][]; onPick: (v: string) => void }) {
  return (
    <div className="select-wrap">
      <select
        aria-label={o.label}
        value={o.value}
        onChange={(e) => {
          o.onPick(e.target.value);
        }}
      >
        {o.options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );
}

/** Số ngày của kỳ báo cáo Chiết khấu đọc kết quả chiến dịch (giới hạn kỳ của báo cáo là 366 ngày). */
export const RESULT_DAYS = 365;

/** Kết quả trong đợt (Task 701, ca 14–15): đơn chưa hủy có dòng thuộc chiến dịch, tiền hàng trước giảm. */
function resultCell(r: SalesDiscountRow | undefined) {
  if (r === undefined || r.orders === 0) return <span className="muted">—</span>;
  return (
    <span
      className="small num"
      title={`Tiền hàng trước giảm ${r.goods.toLocaleString("vi-VN")} ₫ (Báo cáo chiết khấu)`}
    >
      {`${r.orders.toLocaleString("vi-VN")} đơn · ${shortMoney(r.goods)}`}
    </span>
  );
}

function columns(
  now: number,
  menuOf: (c: WebCampaign) => ActionMenuItem[],
  results: ReadonlyMap<string, SalesDiscountRow> | null,
): DataColumn<WebCampaign>[] {
  return [
    {
      key: "name",
      header: "Chiến dịch",
      phone: "title",
      cell: (c) => (
        <div className="nm">
          <Link to={`/khuyen-mai/chien-dich/${c.id}`} className="nm-link">
            <b className="ellip" title={c.name}>
              {c.name}
            </b>
          </Link>
          <span className="small muted">{rowSub(c)}</span>
        </div>
      ),
    },
    {
      key: "percent",
      header: "Giảm",
      kind: "number",
      phone: "value",
      cell: (c) => <b className="wc-off">{`−${String(c.percent)}%`}</b>,
    },
    {
      key: "period",
      header: "Thời gian (giờ VN)",
      phone: "meta",
      cell: (c) => {
        const t = timeProgress(c, now);
        return (
          <div className="nm">
            <span className="small num">{periodText(c)}</span>
            <Progress value={t.value} max={t.max} unit={t.unit} tone={statusChip(c.status).tone} />
            <span className="small muted">{remainingText(c, now)}</span>
          </div>
        );
      },
    },
    ...(results === null
      ? []
      : [
          {
            key: "result",
            header: "Kết quả",
            phone: "meta" as const,
            cell: (c: WebCampaign) => resultCell(results.get(c.id)),
          },
        ]),
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      cell: (c) => {
        const chip = statusChip(c.status);
        return <StatusChip tone={chip.tone}>{chip.label}</StatusChip>;
      },
    },
    {
      key: "act",
      header: "",
      align: "right",
      cell: (c) => {
        const items = menuOf(c);
        return items.length === 0 ? null : <RowActions label={`Thao tác: ${c.name}`} items={items} />;
      },
    },
  ];
}

export function CampaignList() {
  const perms = usePerms();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<WebCampaignStatus | "">(DEFAULT_TAB);
  const [now] = useState(() => Date.now());
  // Đổi khóa để dựng lại ô tìm (ô giữ chữ riêng) khi "Bỏ mọi bộ lọc".
  const [filterKey, setFilterKey] = useState(0);
  const [open, setOpen] = useState<Open>(null);
  const canManage = perms.can("promotion.manage");

  const query = { ...(q === "" ? {} : { q }), ...(status === "" ? {} : { status }), limit: PAGE_SIZE };
  const list = useInfiniteQuery({
    queryKey: queryKey(CAMPAIGN_TOPIC, "list", query),
    initialPageParam: "",
    getNextPageParam: (last: WebCampaignPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listWebCampaigns({ query: { ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
  });
  const rows = list.data?.pages.flatMap((p) => p.items) ?? [];
  const filtered = q !== "" || status !== "";
  // Hộp thoại dùng bản mới nhất của dòng (sau 409 danh sách tải lại, revision đổi): không kẹt ở bản chụp lúc bấm.
  const openCampaign = open === null ? null : (rows.find((r) => r.id === open.campaign.id) ?? open.campaign);

  const copy = (c: WebCampaign) => {
    const fail = () => {
      toast(`Trình duyệt không cho chép; liên kết: ${linkText(c)}`, { tone: "err" });
    };
    // Trang không an toàn (http) không có navigator.clipboard.
    if (typeof navigator.clipboard === "undefined") {
      fail();
      return;
    }
    navigator.clipboard.writeText(campaignLink(c)).then(() => {
      toast(`Đã chép liên kết: ${linkText(c)}`);
    }, fail);
  };
  const onAction = (a: RowAction, c: WebCampaign) => {
    if (a === "copy") copy(c);
    else if (a === "delete") setOpen({ kind: "delete", campaign: c });
    else if (a === "pause" || a === "enable" || a === "pauseEdit") setOpen({ kind: a, campaign: c });
  };
  const close = () => {
    setOpen(null);
  };

  const create = canManage && (
    <Button variant="primary" to="/khuyen-mai/chien-dich/moi">
      + Tạo chiến dịch
    </Button>
  );
  const menuOf = (c: WebCampaign): ActionMenuItem[] =>
    rowActions(c, canManage).map((a) => ({
      label: ACTION_TEXT[a],
      danger: a === "delete",
      ...(ACTION_ICON[a] === undefined ? {} : { icon: ACTION_ICON[a] }),
      onSelect: () => {
        if (a === "edit") void navigate(`/khuyen-mai/chien-dich/${c.id}`);
        else onAction(a, c);
      },
    }));
  const access = useReportAccess();
  const canResults = access.known && access.can("report.sales.read");
  const today = vnToday(new Date(now));
  const report = useQuery({
    queryKey: queryKey(CAMPAIGN_TOPIC, "results", today),
    queryFn: () => unwrap(getSalesDiscountsReport({ query: { from: addDays(today, -RESULT_DAYS), to: today } })),
    enabled: canResults,
  });
  const ready = report.data?.status === "ready" ? report.data : null;
  const results =
    ready === null ? null : new Map(ready.rows.filter((r) => r.kind === "campaign").map((r) => [r.key, r] as const));
  const cols = columns(now, menuOf, results);
  const tabs: TabItem[] = LIST_TABS.map((s) =>
    s === "" ? { key: s, label: "Tất cả" } : { key: s, label: statusText(s), tone: statusChip(s).tone },
  );

  return (
    <div className="wc">
      <Stack gap="lg">
        <PageHeader
          title="Chiến dịch giảm giá"
          crumbs={[{ label: "Khuyến mãi" }, { label: "Chiến dịch giảm giá" }]}
          actions={create}
          meta="Giảm % trên website · giờ nhập theo giờ Việt Nam · nhiều chiến dịch cùng một món thì lấy giá thấp nhất"
        />
        {perms.loaded && !canManage && <Notice tone="info">{TEXT_READ_ONLY}</Notice>}

        <Stack gap="md">
          <Tabs
            label="Trạng thái chiến dịch"
            tabs={tabs}
            value={status}
            onChange={(k) => {
              setStatus(asStatus(k));
            }}
          />
          <FilterBar
            key={filterKey}
            search={{
              label: "Tìm chiến dịch",
              placeholder: "Tìm chiến dịch theo tên",
              onSearch: (v) => {
                setQ(v.trim());
              },
            }}
          />
          {/* W1: bấm chỗ nào trên dòng cũng mở trang sửa (DataTable chưa có onRowClick: bắt ở bảng, bỏ qua nút, liên kết, menu). */}
          <div
            className="wc-list"
            onClick={(e) => {
              const target = e.target instanceof Element ? e.target : null;
              if (target === null || target.closest("a,button,input,select,[role='menu'],[role='menuitem']")) return;
              const tr = target.closest("tbody tr");
              const idx = tr === null ? -1 : Array.from(tr.parentElement?.children ?? []).indexOf(tr);
              const c = rows[idx];
              if (c !== undefined) void navigate(`/khuyen-mai/chien-dich/${c.id}`);
            }}
          >
            <DataTable
              caption="Chiến dịch giảm giá"
              columns={cols}
              rows={list.data === undefined ? undefined : rows}
              rowKey={(c) => c.id}
              loading={list.isPending}
              loadingLabel="Đang tải chiến dịch"
              error={list.isError && list.data === undefined ? list.error : undefined}
              onRetry={() => void list.refetch()}
              empty={{
                title: "Chưa có chiến dịch",
                text: "Tạo chiến dịch để giảm giá theo phần trăm trên website.",
                action: canManage ? { label: "+ Tạo chiến dịch", to: "/khuyen-mai/chien-dich/moi" } : undefined,
              }}
              filtered={filtered}
              filteredText={status === "" ? "Không có chiến dịch nào khớp" : "Không có chiến dịch nào ở nhãn này"}
              onClearFilters={
                q === ""
                  ? undefined
                  : () => {
                      setQ("");
                      setFilterKey((k) => k + 1);
                    }
              }
              more={{
                shown: rows.length,
                hasMore: list.hasNextPage,
                noun: "chiến dịch",
                loading: list.isFetchingNextPage,
                onMore: () => {
                  void list.fetchNextPage().then((r) => {
                    if (r.isError) toast(errorMessage(r.error), { tone: "err" });
                  });
                },
              }}
            />
          </div>
        </Stack>
      </Stack>

      {open !== null && openCampaign !== null && open.kind !== "delete" && (
        <StateDialog
          campaign={openCampaign}
          mode={open.kind}
          onClose={close}
          onDone={(c) => {
            const edit = open.kind === "pauseEdit";
            setOpen(null);
            storeCampaign(qc, c);
            reloadCampaigns(qc);
            if (edit) void navigate(`/khuyen-mai/chien-dich/${c.id}`);
          }}
        />
      )}
      {open?.kind === "delete" && openCampaign !== null && (
        <DeleteDialog
          campaign={openCampaign}
          onClose={close}
          onDone={() => {
            setOpen(null);
            reloadCampaigns(qc);
          }}
        />
      )}
    </div>
  );
}
