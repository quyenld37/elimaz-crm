// /ctv/:id: hồ sơ một CTV: đầu trang với nút theo trạng thái, thông tin, số dư, hồ sơ nhận tiền, link, sổ bút toán.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import {
  getAffiliate,
  getAffiliateLedger,
  type AffiliateDetail,
  type AffiliateLedger,
  type LedgerEntry,
} from "../../api";
import { unwrap } from "../../app/errors";
import { shortTime } from "../../app/time";
import {
  Button,
  DataTable,
  InfoList,
  DetailHead,
  PageHeader,
  PageState,
  Stack,
  StatTile,
  StatTiles,
  StatusChip,
  type DataColumn,
} from "../../ui";
import { Card } from "./Card";
import { PayoutProfileCard } from "./PayoutProfileCard";
import {
  AdjustDialog,
  ApproveDialog,
  CodeDialog,
  EditDialog,
  EraseDialog,
  StatusDialog,
  VerifyDialog,
  type StatusKind,
} from "./ProfileDialogs";
import { PAGE, STATUS_LABEL, STATUS_TONE_OF, TIER_LABEL, ctvKey, day, num, usePerms, vnd } from "./ctvData";
import "./ctv.css";

const KIND_LABEL: Record<LedgerEntry["kind"], string> = {
  accrual: "Ghi nhận",
  approve: "Duyệt",
  reversal: "Hoàn hàng",
  clawback: "Thu hồi",
  adjustment: "Điều chỉnh",
  payout: "Chi trả",
};

/** Cột tiền của sổ: số dương/âm hiện đúng dấu, bằng 0 hiện "—". */
const moneyCol = (
  key: keyof Pick<LedgerEntry, "pending" | "approved" | "paid" | "taxWithheld">,
  header: string,
): DataColumn<LedgerEntry> => ({
  key,
  header,
  kind: "money",
  phone: "hide",
  cell: (e) => (e[key] === 0 ? "—" : vnd(e[key])),
});

export const LEDGER_COLUMNS: readonly DataColumn<LedgerEntry>[] = [
  { key: "date", header: "Ngày", kind: "date", phone: "meta", cell: (e) => shortTime(e.createdAt) },
  { key: "kind", header: "Loại", phone: "title", cell: (e) => KIND_LABEL[e.kind] },
  {
    key: "order",
    header: "Mã đơn",
    phone: "meta",
    cell: (e) => <span className="num">{e.orderCode === "" ? "—" : e.orderCode}</span>,
  },
  moneyCol("pending", "Chờ duyệt"),
  moneyCol("approved", "Được duyệt"),
  moneyCol("paid", "Đã trả"),
  moneyCol("taxWithheld", "Thuế"),
  {
    key: "actor",
    header: "Người làm",
    phone: "value",
    cell: (e) => (e.actorType === "system" || e.actorName === undefined ? "Hệ thống" : e.actorName),
  },
];

function Ledger({ id }: { id: string }) {
  const q = useInfiniteQuery({
    queryKey: ctvKey("ledger", id),
    initialPageParam: "",
    getNextPageParam: (last: AffiliateLedger) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(
        getAffiliateLedger({
          path: { id },
          query: { limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
  });
  const rows = q.data?.pages.flatMap((p) => p.items);
  return (
    <DataTable
      caption="Sổ bút toán của CTV"
      columns={LEDGER_COLUMNS}
      rows={rows}
      rowKey={(e) => e.id}
      loading={q.isPending}
      error={q.isError ? q.error : undefined}
      onRetry={() => void q.refetch()}
      empty={{ title: "Chưa có bút toán nào" }}
      more={
        rows === undefined || rows.length === 0
          ? undefined
          : {
              shown: rows.length,
              hasMore: q.hasNextPage,
              noun: "bút toán",
              onMore: () => void q.fetchNextPage(),
              loading: q.isFetchingNextPage,
            }
      }
    />
  );
}

type Dlg = "verify" | "approve" | "code" | "erase" | "edit" | "adjust" | StatusKind | null;

function Body({ d, inPanel }: { d: AffiliateDetail; inPanel: boolean }) {
  const perms = usePerms();
  const [dlg, setDlg] = useState<Dlg>(null);
  const a = d.affiliate;
  const close = () => {
    setDlg(null);
  };
  const open = (k: Dlg) => () => {
    setDlg(k);
  };
  const manage = perms.can("affiliate.manage");
  const noManage = manage ? {} : { disabledReason: "Cần quyền quản lý CTV" };
  const erased = a.erasedAt !== undefined;

  const actions = (
    <>
      {a.status === "pending" && (
        <>
          {!a.identityVerified && (
            <Button {...noManage} onClick={open("verify")}>
              Xác thực danh tính
            </Button>
          )}
          <Button variant="danger-line" {...noManage} onClick={open("rejected")}>
            Từ chối
          </Button>
          <Button
            variant="primary"
            {...(!manage ? noManage : !a.identityVerified ? { disabledReason: "Cần xác thực danh tính trước" } : {})}
            onClick={open("approve")}
          >
            Duyệt
          </Button>
        </>
      )}
      {a.status === "active" && (
        <>
          <Button {...noManage} onClick={open("code")}>
            Đổi mã
          </Button>
          <Button {...noManage} onClick={open("suspended")}>
            Tạm dừng
          </Button>
          <Button variant="danger-line" {...noManage} onClick={open("closed")}>
            Đóng
          </Button>
        </>
      )}
      {a.status === "suspended" && (
        <>
          <Button variant="primary" {...noManage} onClick={open("active")}>
            Kích hoạt lại
          </Button>
          <Button variant="danger-line" {...noManage} onClick={open("closed")}>
            Đóng
          </Button>
        </>
      )}
      {(a.status === "closed" || a.status === "rejected") && !erased && (
        <Button
          variant="danger-line"
          {...(perms.can("affiliate.settings.manage") ? {} : { disabledReason: "Cần quyền cài đặt chương trình" })}
          onClick={open("erase")}
        >
          Xóa dữ liệu cá nhân
        </Button>
      )}
    </>
  );

  const header = (
    <PageHeader
      title={a.code ?? a.fullName}
      {...(inPanel
        ? {}
        : { crumbs: [{ label: "CTV" }, { label: "Danh sách", to: "/ctv" }, { label: a.code ?? a.fullName }] })}
      status={<StatusChip tone={STATUS_TONE_OF[a.status]}>{STATUS_LABEL[a.status]}</StatusChip>}
      meta={`${a.fullName} · ${TIER_LABEL[a.tier]}${a.statusReason === "" ? "" : ` · ${a.statusReason}`}`}
      actions={actions}
    />
  );
  return (
    <Stack gap="lg">
      {inPanel ? <DetailHead>{header}</DetailHead> : header}
      <StatTiles label="Số dư hoa hồng">
        <StatTile label="Dự kiến" value={vnd(d.balances.estimated)} />
        <StatTile label="Chờ duyệt" value={vnd(d.balances.pending)} />
        <StatTile
          label="Được duyệt"
          value={vnd(d.balances.approved)}
          {...(d.balances.approved < 0 ? { alert: true } : {})}
        />
        <StatTile label="Đã trả" value={vnd(d.balances.paid)} />
        <StatTile label="Thuế đã khấu trừ" value={vnd(d.balances.taxWithheld)} />
      </StatTiles>
      <div className="ctv-split">
        <Stack gap="lg">
          <Card
            title="Thông tin"
            actions={
              a.phone !== undefined && !erased ? (
                <Button size="sm" {...noManage} onClick={open("edit")}>
                  Sửa
                </Button>
              ) : undefined
            }
          >
            <InfoList
              items={[
                { label: "Họ tên", value: a.fullName },
                ...(a.phone === undefined ? [] : [{ label: "Số điện thoại", value: a.phone }]),
                ...(a.email === undefined ? [] : [{ label: "Email", value: a.email }]),
                { label: "Nhóm", value: TIER_LABEL[a.tier] },
                { label: "Kênh", value: a.channels },
                {
                  label: "Đăng ký",
                  value: `${day(a.createdAt)} · ${a.appliedVia === "web" ? "trên web" : "nhân viên nhập"}`,
                },
                {
                  label: "Danh tính",
                  value: a.identityVerified ? `Đã xác thực ${day(a.identityVerifiedAt)}` : "Chưa xác thực",
                },
                {
                  label: "Điều khoản",
                  value: a.termsAccepted ? "Đã chấp nhận bản hiện hành" : "Chưa chấp nhận bản hiện hành",
                },
                ...(erased ? [{ label: "Dữ liệu cá nhân", value: `Đã xóa ${day(a.erasedAt)}` }] : []),
              ]}
            />
          </Card>
          <Card title="Link giới thiệu">
            {d.links.length === 0 ? (
              <p className="muted">Chưa có link nào.</p>
            ) : (
              <ul className="ctv-bars">
                {d.links.map((l) => (
                  <li key={l.id} className="row-between">
                    <span>
                      <span className="bold">{l.label === "" ? "Link" : l.label}</span>
                      <br />
                      <span className="small muted ctv-secret">{l.landingPath}</span>
                    </span>
                    <span className="num">{`${num(l.clicks30d)} lượt bấm / 30 ngày`}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </Stack>
        <PayoutProfileCard a={a} p={d.profile} can={perms.can} />
      </div>
      <Card
        title="Sổ bút toán"
        actions={
          <Button
            size="sm"
            {...(perms.can("affiliate.adjust") ? {} : { disabledReason: "Cần quyền điều chỉnh" })}
            onClick={open("adjust")}
          >
            Điều chỉnh
          </Button>
        }
      >
        <Ledger id={a.id} />
      </Card>
      {dlg === "verify" && <VerifyDialog a={a} onClose={close} />}
      {dlg === "approve" && <ApproveDialog a={a} onClose={close} />}
      {dlg === "code" && <CodeDialog a={a} onClose={close} />}
      {dlg === "erase" && <EraseDialog a={a} onClose={close} />}
      {dlg === "edit" && <EditDialog a={a} onClose={close} />}
      {dlg === "adjust" && <AdjustDialog a={a} onClose={close} />}
      {(dlg === "rejected" || dlg === "suspended" || dlg === "active" || dlg === "closed") && (
        <StatusDialog a={a} status={dlg} onClose={close} />
      )}
    </Stack>
  );
}

/** Hồ sơ CTV: trang riêng /ctv/:id (link cũ) hoặc trong hộp chi tiết của danh sách (`inPanel`, Task 714). */
export function CtvProfile({ id: idProp, inPanel = false }: { id?: string; inPanel?: boolean } = {}) {
  const routeId = useParams().id ?? "";
  const id = idProp ?? routeId;
  const q = useQuery({ queryKey: ctvKey("detail", id), queryFn: () => unwrap(getAffiliate({ path: { id } })) });
  return (
    <PageState
      query={q}
      label="Đang tải hồ sơ CTV"
      what="xem CTV"
      skeleton={{ kind: "lines" }}
      notFound={{ title: "Không tìm thấy CTV", back: { label: "Về danh sách CTV", to: "/ctv" } }}
    >
      {(d) => <Body d={d} inPanel={inPanel} />}
    </PageState>
  );
}
