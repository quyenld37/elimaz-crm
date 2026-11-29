// Danh sách Chiến dịch giảm giá /khuyen-mai/chien-dich (kế hoạch M5 Task 458, M5-46; mockup
// docs/mockups/m5/web-campaigns.html trạng thái A, C, D; HV16). Máy chủ trả mới nhất trước, lọc một trạng thái hiển thị,
// q theo tên; tải thêm theo con trỏ, giữ cỡ trang 10/20/50. Kích hoạt, tạm dừng, sửa khi đang chạy, xóa là hộp thoại
// trên danh sách. Báo hiệu promotion.web_campaign tải lại danh sách.
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { listWebCampaigns, type WebCampaign, type WebCampaignPage, type WebCampaignStatus } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import {
  ActionMenu,
  Button,
  DataTable,
  PageHeader,
  Progress,
  SearchField,
  Select,
  StatusChip,
  Tabs,
  toast,
  type ActionMenuItem,
  type DataColumn,
  type TabItem,
} from "../../ui";
import { CAMPAIGN_TOPIC, reloadCampaigns, storeCampaign, usePerms } from "./campaignData";
import { DeleteDialog, StateDialog, type StateMode } from "./CampaignDialogs";
import {
  DEFAULT_PAGE_SIZE,
  DEFAULT_TAB,
  LIST_TABS,
  PAGE_SIZES,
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
  pauseEdit: "Sửa",
  pause: "Tạm dừng",
  enable: "Kích hoạt",
  delete: "Xóa",
  copy: "Chép liên kết",
};

const asStatus = (v: string): WebCampaignStatus | "" => LIST_TABS.find((s) => s === v) ?? "";
const asSize = (v: string): number => PAGE_SIZES.find((n) => String(n) === v) ?? DEFAULT_PAGE_SIZE;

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

function columns(now: number, menuOf: (c: WebCampaign) => ActionMenuItem[]): DataColumn<WebCampaign>[] {
  return [
    {
      key: "name",
      header: "Chiến dịch",
      cell: (c) => (
        <div className="nm">
          <b className="clamp2" title={c.name}>
            {c.name}
          </b>
          <span className="small muted">{rowSub(c)}</span>
        </div>
      ),
    },
    { key: "percent", header: "Giảm", align: "right", cell: (c) => <b>{`${String(c.percent)}%`}</b> },
    {
      key: "period",
      header: "Thời gian (giờ VN)",
      cell: (c) => {
        const t = timeProgress(c, now);
        return (
          <div className="nm">
            <span className="small num">{periodText(c)}</span>
            <Progress value={t.value} max={t.max} unit={t.unit} />
          </div>
        );
      },
    },
    { key: "left", header: "Còn", cell: (c) => <span className="small">{remainingText(c, now)}</span> },
    {
      key: "status",
      header: "Trạng thái",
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
        return items.length === 0 ? null : <ActionMenu label={`Thao tác: ${c.name}`} items={items} />;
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
  const [size, setSize] = useState(DEFAULT_PAGE_SIZE);
  const [open, setOpen] = useState<Open>(null);
  const canManage = perms.can("promotion.manage");

  const query = { ...(q === "" ? {} : { q }), ...(status === "" ? {} : { status }), limit: size };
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
      onSelect: () => {
        if (a === "edit") void navigate(`/khuyen-mai/chien-dich/${c.id}`);
        else onAction(a, c);
      },
    }));
  const cols = columns(now, menuOf);
  const tabs: TabItem[] = LIST_TABS.map((s) => ({ key: s, label: s === "" ? "Tất cả" : statusText(s) }));

  return (
    <div className="wc">
      <PageHeader
        title="Chiến dịch giảm giá"
        crumbs={[{ label: "Khuyến mãi" }, { label: "Chiến dịch giảm giá" }]}
        actions={create}
      />
      <p className="sub">
        Giảm theo phần trăm trên website. Giờ nhập theo giờ Việt Nam. CRM tính giá khi khách xem và đặt hàng; nhiều
        chiến dịch cùng một món thì lấy giá thấp nhất.
      </p>
      {perms.loaded && !canManage && <p className="reason">{TEXT_READ_ONLY}</p>}

      <Tabs
        label="Trạng thái chiến dịch"
        tabs={tabs}
        value={status}
        onChange={(k) => {
          setStatus(asStatus(k));
        }}
      />
      <div className="toolbar">
        <SearchField
          key={filterKey}
          label="Tìm chiến dịch"
          placeholder="Tìm chiến dịch theo tên"
          onSearch={(v) => {
            setQ(v.trim());
          }}
        />
        <Select
          label="Số dòng mỗi trang"
          value={String(size)}
          options={PAGE_SIZES.map((n) => ({ value: String(n), label: `${String(n)} / trang` }))}
          onChange={(v) => {
            setSize(asSize(v));
          }}
        />
      </div>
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
        onClearFilters={() => {
          setQ("");
          setStatus("");
          setFilterKey((k) => k + 1);
        }}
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
