// /ctv/so: sổ hoa hồng. Thẻ "Hoa hồng" (từng dòng hoa hồng, bấm mở truy vết) và "Cần xem" (việc chờ người xử lý).
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import {
  getAffiliateCommission,
  listAffiliateAttributions,
  listAffiliateCommissions,
  listAffiliateReconcileRuns,
  reviewAffiliateAttribution,
  type Attribution,
  type AttributionList,
  type Commission,
  type CommissionList,
  type CommissionStatus,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { shortTime } from "../../app/time";
import {
  Button,
  DataTable,
  Drawer,
  FilterBar,
  InfoList,
  Notice,
  PageHeader,
  PageState,
  Select,
  Stack,
  StatusChip,
  Tabs,
  TextField,
  formatPercentBp,
  type DataColumn,
  type DataTableMore,
  Tip,
} from "../../ui";
import { ActionDialog, needText } from "./ActionDialog";
import { Card } from "./Card";
import { CtvNav } from "./CtvNav";
import { LEDGER_COLUMNS } from "./CtvProfile";
import {
  COMMISSION_LABEL,
  COMMISSION_TONE,
  PAGE,
  Refusal,
  affiliateIdByCode,
  ctvKey,
  day,
  headers,
  orderIdByCode,
  pick,
  usePerms,
  vnd,
} from "./ctvData";
import "./ctv.css";

const STATUSES = ["estimated", "pending", "approved", "paid", "cancelled"] as const;

const SOURCE_LABEL: Record<Attribution["sourceType"], string> = {
  link: "Link",
  code: "Mã nhập",
  proxy_order: "Lên đơn hộ",
  exchange: "Đơn đổi",
  staff: "Nhân viên gắn",
};
const HELD_REASON: Record<string, string> = {
  burst: "Đơn dồn dập",
  self_purchase: "Nghi CTV tự mua",
  same_phone: "Trùng SĐT với CTV",
  same_address: "Trùng địa chỉ với CTV",
};
export const heldReason = (r: string): string => HELD_REASON[r] ?? (r === "" ? "Cần xem" : r);

/** Chữ gõ ở ô tìm → bộ lọc API: mã đơn DH… hoặc mã CTV. */
async function filterOf(text: string): Promise<{ affiliateId?: string; orderId?: string }> {
  if (text === "") return {};
  return /^DH/iu.test(text) ? { orderId: await orderIdByCode(text) } : { affiliateId: await affiliateIdByCode(text) };
}

function CommissionDrawer({ id, onClose }: { id: string; onClose: () => void }) {
  const q = useQuery({
    queryKey: ctvKey("commission", id),
    queryFn: () => unwrap(getAffiliateCommission({ path: { id } })),
  });
  return (
    <Drawer open title="Chi tiết hoa hồng" onClose={onClose}>
      <PageState query={q} label="Đang tải hoa hồng" what="xem hoa hồng" skeleton={{ kind: "lines" }}>
        {(d) => (
          <Stack gap="lg">
            <InfoList
              items={[
                { label: "Đơn", value: <Link to={`/don/${d.commission.orderId}`}>{d.commission.orderCode}</Link> },
                { label: "CTV", value: `${d.commission.affiliateCode} · ${d.commission.affiliateName}` },
                {
                  label: "Sản phẩm",
                  value: `${d.commission.productName} (${d.commission.sku}) × ${String(d.commission.quantity)}`,
                },
                { label: "Tiền tính hoa hồng", value: vnd(d.commission.eligibleAmount) },
                {
                  label: "Tỷ lệ",
                  value: d.commission.rateBp === undefined ? "Chưa có quy tắc" : formatPercentBp(d.commission.rateBp),
                },
                { label: "Hoa hồng", value: d.commission.amount === undefined ? "—" : vnd(d.commission.amount) },
                {
                  label: "Đã hoàn",
                  value: d.commission.reversedAmount === 0 ? undefined : vnd(d.commission.reversedAmount),
                },
                { label: "Trạng thái", value: COMMISSION_LABEL[d.commission.status] },
                {
                  label: "Ghi nhận",
                  value: `${SOURCE_LABEL[d.attribution.sourceType]} · ${String(d.attribution.windowDays)} ngày`,
                },
              ]}
            />
            <h3>Truy vết bút toán</h3>
            <DataTable
              caption="Bút toán của khoản hoa hồng"
              columns={LEDGER_COLUMNS}
              rows={d.ledger}
              rowKey={(e) => e.id}
              empty={{ title: "Chưa có bút toán" }}
            />
            <h3>Khoản chi</h3>
            {d.payouts.length === 0 ? (
              <p className="muted">Chưa vào kỳ chi nào.</p>
            ) : (
              <ul className="ctv-bars">
                {d.payouts.map((p) => (
                  <li key={p.payoutId}>
                    <Link to={`/ctv/ky-chi`}>{`Kỳ ${p.period}`}</Link>
                    {` · ${p.status === "paid" ? `đã trả ${day(p.paidAt)}${p.referenceLast4 === "" ? "" : ` · mã GD …${p.referenceLast4}`}` : p.status}`}
                  </li>
                ))}
              </ul>
            )}
          </Stack>
        )}
      </PageState>
    </Drawer>
  );
}

const COMMISSION_COLUMNS: readonly DataColumn<Commission>[] = [
  { key: "order", header: "Đơn", phone: "title", cell: (c) => <span className="num bold">{c.orderCode}</span> },
  {
    key: "aff",
    header: "CTV",
    phone: "meta",
    cell: (c) => (
      <Tip text={c.affiliateName}>
        <span>{c.affiliateCode}</span>
      </Tip>
    ),
  },
  {
    key: "prod",
    header: "Sản phẩm",
    grow: true,
    phone: "hide",
    cell: (c) => `${c.productName} × ${String(c.quantity)}`,
  },
  {
    key: "rate",
    header: "Tỷ lệ",
    kind: "number",
    phone: "hide",
    cell: (c) => (c.rateBp === undefined ? "—" : formatPercentBp(c.rateBp)),
  },
  {
    key: "amount",
    header: "Hoa hồng",
    kind: "money",
    phone: "value",
    cell: (c) => (c.amount === undefined ? "Chưa có quy tắc" : vnd(c.amount)),
  },
  {
    key: "st",
    header: "Trạng thái",
    phone: "badge",
    cell: (c) => <StatusChip tone={COMMISSION_TONE[c.status]}>{COMMISSION_LABEL[c.status]}</StatusChip>,
  },
  { key: "when", header: "Ngày", kind: "date", phone: "hide", cell: (c) => day(c.createdAt) },
];

/** Chân bảng "Xem thêm" của danh sách tải từng trang; chưa có dòng thì không hiện. */
function moreOf(
  q: { hasNextPage: boolean; fetchNextPage: () => unknown; isFetchingNextPage: boolean },
  rows: readonly unknown[] | undefined,
  noun: string,
): DataTableMore | undefined {
  if (rows === undefined || rows.length === 0) return undefined;
  return {
    shown: rows.length,
    hasMore: q.hasNextPage,
    noun,
    onMore: () => void q.fetchNextPage(),
    loading: q.isFetchingNextPage,
  };
}

function useCommissions(query: {
  status?: CommissionStatus;
  missingRule?: boolean;
  affiliateId?: string;
  orderId?: string;
}) {
  return useInfiniteQuery({
    queryKey: ctvKey("commissions", query),
    initialPageParam: "",
    getNextPageParam: (last: CommissionList) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(
        listAffiliateCommissions({
          query: { ...query, limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
  });
}

function CommissionsTab() {
  const [status, setStatus] = useState<CommissionStatus | "">("");
  const [text, setText] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const resolved = useQuery({ queryKey: ctvKey("filter", text), queryFn: () => filterOf(text), retry: false });
  const filterOk = text === "" || resolved.isSuccess;
  const q = useCommissions({ ...(status === "" ? {} : { status }), ...(resolved.data ?? {}) });
  const rows = filterOk ? q.data?.pages.flatMap((p) => p.items) : undefined;
  return (
    <Stack gap="md">
      <FilterBar
        search={{
          label: "Tìm mã CTV hoặc mã đơn",
          placeholder: "Mã CTV hoặc mã đơn (DH…)",
          onSearch: (v) => {
            setText(v.trim());
          },
        }}
        extra={
          <Select
            label="Trạng thái"
            hideLabel
            placeholder="Mọi trạng thái"
            value={status}
            onChange={(v) => {
              setStatus(v === "" ? "" : pick(STATUSES, v, "pending"));
            }}
            options={STATUSES.map((s) => ({ value: s, label: COMMISSION_LABEL[s] }))}
          />
        }
      />
      {resolved.isError && (
        <Notice tone="err">
          {resolved.error instanceof Refusal ? resolved.error.message : errorMessage(resolved.error)}
        </Notice>
      )}
      <DataTable
        caption="Hoa hồng"
        columns={COMMISSION_COLUMNS}
        rows={rows}
        rowKey={(c) => c.id}
        onRowClick={(c) => {
          setOpen(c.id);
        }}
        loading={q.isPending || (text !== "" && resolved.isPending)}
        error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        empty={{ title: "Chưa có hoa hồng nào", text: "Hoa hồng xuất hiện khi đơn của CTV được ghi nhận." }}
        filtered={status !== "" || text !== ""}
        filteredText="Không có hoa hồng nào khớp"
        onClearFilters={() => {
          setStatus("");
          setText("");
        }}
        more={moreOf(q, rows, "khoản")}
      />
      {open !== null && (
        <CommissionDrawer
          id={open}
          onClose={() => {
            setOpen(null);
          }}
        />
      )}
    </Stack>
  );
}

// ---- Cần xem ----

function ReviewDialog({ a, release, onClose }: { a: Attribution; release: boolean; onClose: () => void }) {
  const [why, setWhy] = useState("");
  const act = useWriteAction((key, body: Parameters<typeof reviewAffiliateAttribution>[0]["body"] & { id: string }) =>
    unwrap(
      reviewAffiliateAttribution({
        path: { id: body.id },
        body: {
          version: body.version,
          release: body.release,
          ...(body.reason === undefined ? {} : { reason: body.reason }),
        },
        headers: headers(key),
      }),
    ),
  );
  return (
    <ActionDialog
      title={release ? `Cho tính đơn ${a.orderCode}?` : `Không tính đơn ${a.orderCode}`}
      submitLabel={release ? "Cho tính" : "Không tính"}
      danger={!release}
      reason={release ? undefined : needText(why, 5, "Nhập lý do")}
      done={release ? "Đã cho tính hoa hồng" : "Đã đánh dấu không tính"}
      onClose={onClose}
      run={() =>
        act.run({ id: a.id, version: a.version, release, ...(why.trim() === "" ? {} : { reason: why.trim() }) })
      }
    >
      <p>{`${a.affiliateCode} · ${a.affiliateName}. ${heldReason(a.reviewReason)}.`}</p>
      {!release && <TextField label="Lý do" required multiline rows={2} value={why} onChange={setWhy} />}
    </ActionDialog>
  );
}

function Held() {
  const perms = usePerms();
  const [dlg, setDlg] = useState<{ a: Attribution; release: boolean } | null>(null);
  const q = useInfiniteQuery({
    queryKey: ctvKey("held"),
    initialPageParam: "",
    getNextPageParam: (last: AttributionList) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(
        listAffiliateAttributions({
          query: { reviewStatus: "held", limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
  });
  const rows = q.data?.pages.flatMap((p) => p.items);
  const can = perms.can("affiliate.attribution.manage");
  const cols: readonly DataColumn<Attribution>[] = [
    {
      key: "order",
      header: "Đơn",
      phone: "title",
      cell: (a) => (
        <Link className="num bold" to={`/don/${a.orderId}`}>
          {a.orderCode}
        </Link>
      ),
    },
    {
      key: "aff",
      header: "CTV",
      phone: "meta",
      cell: (a) => (
        <Tip text={a.affiliateName}>
          <span>{a.affiliateCode}</span>
        </Tip>
      ),
    },
    { key: "src", header: "Nguồn", phone: "hide", cell: (a) => SOURCE_LABEL[a.sourceType] },
    { key: "why", header: "Vì sao giữ", grow: true, phone: "hide", cell: (a) => heldReason(a.reviewReason) },
    {
      key: "total",
      header: "Giá trị đơn",
      kind: "money",
      phone: "value",
      cell: (a) => (a.grandTotal === undefined ? "—" : vnd(a.grandTotal)),
    },
    { key: "at", header: "Lúc", kind: "date", phone: "hide", cell: (a) => shortTime(a.attributedAt) },
    {
      key: "act",
      header: "",
      phone: "hide",
      cell: (a) => (
        <div className="ctv-row">
          <Button
            size="sm"
            variant="primary"
            {...(can ? {} : { disabledReason: "Cần quyền xử lý ghi nhận" })}
            onClick={() => {
              setDlg({ a, release: true });
            }}
          >
            Cho tính
          </Button>
          <Button
            size="sm"
            variant="danger-line"
            {...(can ? {} : { disabledReason: "Cần quyền xử lý ghi nhận" })}
            onClick={() => {
              setDlg({ a, release: false });
            }}
          >
            Không tính
          </Button>
        </div>
      ),
    },
  ];
  return (
    <Card title="Ghi nhận đang giữ lại">
      <DataTable
        caption="Ghi nhận tạm giữ"
        columns={cols}
        rows={rows}
        rowKey={(a) => a.id}
        loading={q.isPending}
        error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        empty={{ title: "Không có ghi nhận nào đang giữ" }}
        more={moreOf(q, rows, "ghi nhận")}
      />
      {dlg !== null && (
        <ReviewDialog
          a={dlg.a}
          release={dlg.release}
          onClose={() => {
            setDlg(null);
          }}
        />
      )}
    </Card>
  );
}

function MissingRule() {
  const q = useCommissions({ missingRule: true });
  const rows = q.data?.pages.flatMap((p) => p.items);
  return (
    <Card
      title="Hoa hồng chưa có quy tắc"
      actions={
        <Button size="sm" to="/ctv/quy-tac">
          Mở quy tắc
        </Button>
      }
    >
      <DataTable
        caption="Hoa hồng chưa có quy tắc"
        columns={COMMISSION_COLUMNS.filter((c) => c.key !== "rate" && c.key !== "st")}
        rows={rows}
        rowKey={(c) => c.id}
        loading={q.isPending}
        error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        empty={{ title: "Mọi hoa hồng đều đã có quy tắc" }}
        more={moreOf(q, rows, "khoản")}
      />
    </Card>
  );
}

function ReconcileIssues() {
  const q = useQuery({ queryKey: ctvKey("reconcile"), queryFn: () => unwrap(listAffiliateReconcileRuns()) });
  const last = q.data?.items[0];
  return (
    <Card
      title="Đối soát lệch"
      actions={
        <Button size="sm" to="/ctv/cai-dat">
          Mở cài đặt
        </Button>
      }
    >
      <PageState query={q} label="Đang tải đối soát" what="xem đối soát" skeleton={{ kind: "lines" }}>
        {(d) =>
          d.payoutsLocked || (last !== undefined && !last.ok) ? (
            <Notice
              tone="err"
              title={d.payoutsLocked ? "Kỳ chi đang khóa vì sổ lệch" : "Lần đối soát gần nhất bị lệch"}
            >
              {`${String(last?.findings.length ?? 0)} chỗ lệch. Mở Cài đặt để xem chi tiết và đối soát lại.`}
            </Notice>
          ) : (
            <p className="muted">Sổ khớp, không có gì cần xem.</p>
          )
        }
      </PageState>
    </Card>
  );
}

export function LedgerPage() {
  const [tab, setTab] = useState("commissions");
  const held = useQuery({
    queryKey: ctvKey("held-count"),
    queryFn: () => unwrap(listAffiliateAttributions({ query: { reviewStatus: "held", limit: 100 } })),
  });
  const missing = useQuery({
    queryKey: ctvKey("missing-count"),
    queryFn: () => unwrap(listAffiliateCommissions({ query: { missingRule: true, limit: 100 } })),
  });
  const need = (held.data?.items.length ?? 0) + (missing.data?.items.length ?? 0);
  return (
    <Stack gap="lg">
      <PageHeader title="Sổ hoa hồng" meta="Từng khoản hoa hồng theo đơn, và những việc đang chờ người xem." />
      <CtvNav />
      <Tabs
        label="Sổ hoa hồng"
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "commissions", label: "Hoa hồng" },
          { key: "review", label: "Cần xem", ...(need > 0 ? { count: need } : {}) },
        ]}
      />
      {tab === "commissions" ? (
        <CommissionsTab />
      ) : (
        <Stack gap="lg">
          <Held />
          <MissingRule />
          <ReconcileIssues />
        </Stack>
      )}
    </Stack>
  );
}
