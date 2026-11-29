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
import { Button, DataTable, SearchField, Select, StatusChip, toast, type DataColumn } from "../../ui";
import { CAMPAIGN_TOPIC, reloadCampaigns, storeCampaign, usePerms } from "./campaignData";
import { DeleteDialog, StateDialog, type StateMode } from "./CampaignDialogs";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  STATUSES,
  TEXT_READ_ONLY,
  campaignLink,
  linkText,
  periodText,
  rowActions,
  rowSub,
  statusChip,
  statusText,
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

const asStatus = (v: string): WebCampaignStatus | "" => STATUSES.find((s) => s === v) ?? "";
const asSize = (v: string): number => PAGE_SIZES.find((n) => String(n) === v) ?? DEFAULT_PAGE_SIZE;

/** Ô chọn của thanh lọc: options là [giá trị, chữ]. Còn dùng ở birthday-gifts (BatchList, CustomersTab). */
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

function columns(canManage: boolean, onAction: (a: RowAction, c: WebCampaign) => void): DataColumn<WebCampaign>[] {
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
    { key: "period", header: "Thời gian (giờ VN)", cell: (c) => <span className="small num">{periodText(c)}</span> },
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
      header: "Thao tác",
      cell: (c) => (
        <div className="row">
          {rowActions(c, canManage).map((a) =>
            a === "edit" ? (
              <Button key={a} variant="text" size="sm" to={`/khuyen-mai/chien-dich/${c.id}`}>
                {ACTION_TEXT[a]}
              </Button>
            ) : (
              <Button
                key={a}
                variant="text"
                size="sm"
                onClick={() => {
                  onAction(a, c);
                }}
              >
                {ACTION_TEXT[a]}
              </Button>
            ),
          )}
        </div>
      ),
    },
  ];
}

export function CampaignList() {
  const perms = usePerms();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<WebCampaignStatus | "">("");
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
    navigator.clipboard.writeText(campaignLink(c)).then(
      () => {
        toast(`Đã chép liên kết: ${linkText(c)}`);
      },
      () => {
        toast(`Trình duyệt không cho chép; liên kết: ${linkText(c)}`, { tone: "err" });
      },
    );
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
  const cols = columns(canManage, onAction);

  return (
    <div className="wc">
      <div className="page-h">
        <div className="grow">
          <p className="crumb">Khuyến mãi / Chiến dịch giảm giá</p>
          <h1>Chiến dịch giảm giá</h1>
          <p className="sub">
            Giảm theo phần trăm trên website. Giờ nhập theo giờ Việt Nam. CRM tính giá khi khách xem và đặt hàng; nhiều
            chiến dịch cùng một món thì lấy giá thấp nhất.
          </p>
        </div>
        <div className="row">{create}</div>
      </div>
      {perms.loaded && !canManage && <p className="reason">{TEXT_READ_ONLY}</p>}

      <div className="toolbar">
        <SearchField
          label="Tìm chiến dịch"
          placeholder="Tìm chiến dịch theo tên"
          onSearch={(v) => {
            setQ(v.trim());
          }}
        />
        <Select
          label="Trạng thái"
          value={status}
          options={[
            { value: "", label: "Mọi trạng thái" },
            ...STATUSES.map((v) => ({ value: v, label: statusText(v) })),
          ]}
          onChange={(v) => {
            setStatus(asStatus(v));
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
