// /ctv: danh sách CTV. Thẻ đếm theo trạng thái (bấm để lọc), ô tìm mã/họ tên, bảng, nút "Thêm CTV".
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  createAffiliate,
  listAffiliates,
  type AffiliateList,
  type AffiliateListItem,
  type AffiliateStatus,
  type AffiliateTier,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import {
  Button,
  DataTable,
  FilterBar,
  PageHeader,
  Select,
  Stack,
  StatTile,
  StatTiles,
  StatusChip,
  TextField,
  normalizePhone,
  phoneError,
  type DataColumn,
  Tip,
  DetailDialog,
  useDetailParam,
} from "../../ui";
import { CtvProfile } from "./CtvProfile";
import { useContactFields } from "./ctvFields";
import { ActionDialog } from "./ActionDialog";
import { CtvNav } from "./CtvNav";
import {
  CTV_TOPIC,
  PAGE,
  STATUS_LABEL,
  STATUS_TONE_OF,
  TIER_LABEL,
  TIER_OPTIONS,
  ctvKey,
  pick,
  day,
  headers,
  usePerms,
  vnd,
} from "./ctvData";
import "./ctv.css";

const TIERS = TIER_OPTIONS.map((o) => o.value);
export const STATUSES: readonly AffiliateStatus[] = ["pending", "active", "suspended", "closed", "rejected"];

function profileChip(a: AffiliateListItem) {
  if (!a.hasProfile) return <StatusChip tone="off">Chưa có</StatusChip>;
  return a.profileVerified ? (
    <StatusChip tone="success">Đã duyệt</StatusChip>
  ) : (
    <StatusChip tone="attention">Chờ duyệt</StatusChip>
  );
}

function columns(): readonly DataColumn<AffiliateListItem>[] {
  return [
    {
      key: "code",
      header: "Mã",
      phone: "meta",
      cell: (a) => <span className="bold num">{a.code ?? "—"}</span>,
    },
    {
      key: "name",
      header: "Họ tên",
      grow: true,
      phone: "title",
      cell: (a) => (
        <Tip text={a.fullName}>
          <span className="ellip">{a.fullName}</span>
        </Tip>
      ),
    },
    { key: "tier", header: "Nhóm", phone: "hide", cell: (a) => TIER_LABEL[a.tier] },
    { key: "created", header: "Ngày đăng ký", kind: "date", phone: "hide", cell: (a) => day(a.createdAt) },
    {
      key: "verified",
      header: "Đã xác thực",
      phone: "hide",
      cell: (a) =>
        a.identityVerified ? (
          <StatusChip tone="success">Đã xác thực</StatusChip>
        ) : (
          <StatusChip tone="attention">Chưa</StatusChip>
        ),
    },
    { key: "profile", header: "Hồ sơ nhận tiền", phone: "hide", cell: profileChip },
    { key: "pending", header: "Chờ duyệt", kind: "money", phone: "hide", cell: (a) => vnd(a.pending) },
    { key: "approved", header: "Được duyệt", kind: "money", phone: "value", cell: (a) => vnd(a.approved) },
    {
      key: "status",
      header: "Trạng thái",
      phone: "badge",
      cell: (a) => <StatusChip tone={STATUS_TONE_OF[a.status]}>{STATUS_LABEL[a.status]}</StatusChip>,
    },
  ];
}

function CreateDialog({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const { fullName, phone, email, fields } = useContactFields({ fullName: "", phone: "", email: "" });
  const [tier, setTier] = useState<AffiliateTier>("ctv");
  const [channels, setChannels] = useState("");
  const act = useWriteAction((key, body: Parameters<typeof createAffiliate>[0]["body"]) =>
    unwrap(createAffiliate({ body, headers: headers(key) })),
  );
  const pe = phoneError(normalizePhone(phone));
  const reason = fullName.trim() === "" ? "Nhập họ tên" : phone.trim() === "" ? "Nhập số điện thoại" : pe;
  return (
    <ActionDialog
      title="Thêm CTV"
      submitLabel="Thêm CTV"
      reason={reason}
      done="Đã thêm CTV"
      onClose={onClose}
      run={async () => {
        const r = await act.run({
          fullName: fullName.trim(),
          phone,
          tier,
          ...(email.trim() === "" ? {} : { email: email.trim() }),
          ...(channels.trim() === "" ? {} : { channels: channels.trim() }),
        });
        if (r.ok) onCreated(r.data.id);
        return r;
      }}
    >
      {fields}
      <Select
        label="Nhóm"
        value={tier}
        onChange={(v) => {
          setTier(pick(TIERS, v, "ctv"));
        }}
        options={TIER_OPTIONS}
      />
      <TextField label="Kênh (mỗi dòng một link)" multiline rows={3} value={channels} onChange={setChannels} />
    </ActionDialog>
  );
}

export function CtvList() {
  const perms = usePerms();
  // Task 714: hồ sơ CTV mở trong hộp ngay trên danh sách (?ctv=<id>, mockup ux-ctv 2-ho-so).
  const detail = useDetailParam("ctv");
  const [status, setStatus] = useState<AffiliateStatus | "">("");
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const query = { ...(q === "" ? {} : { q }), ...(status === "" ? {} : { status }), limit: PAGE };
  const list = useInfiniteQuery({
    queryKey: ctvKey("list", query),
    initialPageParam: "",
    getNextPageParam: (last: AffiliateList) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listAffiliates({ query: { ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
  });
  const rows = list.data?.pages.flatMap((p) => p.items);
  const counts = list.data?.pages[0]?.counts;
  const canManage = perms.can("affiliate.manage");
  const filtered = q !== "" || status !== "";
  return (
    <Stack gap="lg">
      <PageHeader
        title="Cộng tác viên"
        meta="Người giới thiệu khách cho ELIMAZ và nhận hoa hồng theo đơn đã giao."
        actions={
          <Button
            variant="primary"
            {...(canManage ? {} : { disabledReason: "Cần quyền quản lý CTV" })}
            onClick={() => {
              setAdding(true);
            }}
          >
            Thêm CTV
          </Button>
        }
      />
      <CtvNav />
      <StatTiles label="Số CTV theo trạng thái">
        {STATUSES.map((s) => (
          <StatTile
            key={s}
            label={STATUS_LABEL[s]}
            value={String(counts?.[s] ?? 0)}
            {...(s === "pending" && (counts?.[s] ?? 0) > 0 ? { attention: true } : {})}
            pressed={status === s}
            onClick={() => {
              setStatus(status === s ? "" : s);
            }}
          />
        ))}
      </StatTiles>
      <FilterBar
        search={{
          label: "Tìm CTV",
          placeholder: "Tìm theo mã hoặc họ tên",
          onSearch: (v) => {
            setQ(v.trim());
          },
        }}
      />
      <DataTable
        caption="Danh sách CTV"
        columns={columns()}
        rows={rows}
        rowKey={(a) => a.id}
        onRowClick={(a) => {
          detail.open(a.id);
        }}
        loading={list.isPending}
        error={list.isError ? list.error : undefined}
        onRetry={() => void list.refetch()}
        empty={{ title: "Chưa có CTV nào", text: "Thêm CTV hoặc chờ khách tự đăng ký trên web." }}
        filtered={filtered}
        filteredText="Không có CTV nào khớp"
        onClearFilters={() => {
          setQ("");
          setStatus("");
        }}
        more={
          rows === undefined || rows.length === 0
            ? undefined
            : {
                shown: rows.length,
                hasMore: list.hasNextPage,
                noun: "CTV",
                onMore: () => void list.fetchNextPage(),
                loading: list.isFetchingNextPage,
              }
        }
      />
      {adding && (
        <CreateDialog
          onClose={() => {
            setAdding(false);
          }}
          onCreated={(id) => {
            detail.open(id);
          }}
        />
      )}
      <DetailDialog open={detail.id !== null} title="Hồ sơ CTV" onClose={detail.close}>
        {detail.id !== null && <CtvProfile id={detail.id} inPanel />}
      </DetailDialog>
    </Stack>
  );
}

export { CTV_TOPIC };
