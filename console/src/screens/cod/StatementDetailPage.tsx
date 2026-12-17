// Chi tiết bảng kê /cod/statements/:id (kế hoạch M3 Task 137; mockup docs/mockups/m3/doi-soat-cod.html trạng thái C, D;
// HV31; TI02, TI05, TI06, TI07). Đầu bảng kê và tổng theo nhóm (một lần đọc limit 1), năm ô nhóm bấm để lọc bảng
// (?nhom=), dòng của nhóm đang xem theo trang (con trỏ là số dòng), thanh Chốt. Báo hiệu cod_statement.changed của
// bảng kê này đọc lại; sau 409 statement_changed màn giữ nguyên bản đang xem (số không đổi) tới khi bấm Tải lại.
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import {
  getCodStatement,
  type CodMatchStatus,
  type CodStatementConfirmed,
  type CodStatementDetail,
  type CodStatementLine,
} from "../../api";
import { unwrap } from "../../app/errors";
import {
  DataTable,
  DetailHead,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  Stack,
  Tabs,
  type DataColumn,
} from "../../ui";
import { detailKey, entityMeta, usePerms } from "./codData";
import {
  COD_TOPIC,
  GROUPS,
  PAGE,
  TEXT_CHANGED,
  accountTitle,
  defaultGroup,
  feeMoney,
  formatMoney,
  groupOf,
  isWorking,
  parseErrorHelp,
  parseErrorText,
  periodText,
  signedMoney,
  timeDay,
  totalOf,
  visibleGroups,
} from "./codRules";
import { ConfirmBar, ConfirmedBox } from "./ConfirmBar";
import { StatusCell } from "./StatementsPage";
import "./cod.css";

const isGroup = (v: string | null): v is CodMatchStatus => GROUPS.some((g) => g.status === v);

interface Frozen {
  head: CodStatementDetail;
  lines: InfiniteData<CodStatementDetail> | undefined;
  at: number;
}

const orderCell = (l: CodStatementLine) =>
  l.orderId === undefined ? (
    <span className="muted">—</span>
  ) : (
    <Link className="cell-a num" to={`/don/${l.orderId}`}>
      {l.orderCode ?? "Đơn"}
    </Link>
  );
const optionalMoney = (n: number | undefined) =>
  n === undefined ? <span className="muted">—</span> : <span className="money">{formatMoney(n)}</span>;

const LINE_COLUMNS: DataColumn<CodStatementLine>[] = [
  {
    key: "line",
    header: "Dòng · mã vận đơn",
    phone: "title",
    cell: (l) => (
      <span className="cod-who">
        <span className="num bold">{l.trackingCode}</span>
        <span className="xs muted">{`Dòng ${String(l.lineNo)}`}</span>
      </span>
    ),
  },
  { key: "order", header: "Đơn", phone: "meta", cell: orderCell },
  {
    key: "cod",
    header: "Hãng thu",
    kind: "money",
    phone: "value",
    cell: (l) => <span className="money">{formatMoney(l.codAmount)}</span>,
  },
  { key: "expected", header: "CRM chờ", kind: "money", cell: (l) => optionalMoney(l.expectedAmount) },
  {
    key: "diff",
    header: "Lệch",
    kind: "money",
    cell: (l) =>
      l.diffAmount === undefined ? (
        <span className="muted">—</span>
      ) : (
        <span className={l.diffAmount < 0 ? "money err-text" : "money"}>{signedMoney(l.diffAmount)}</span>
      ),
  },
  {
    key: "fee",
    header: "Phí hãng",
    kind: "money",
    cell: (l) => <span className="money">{feeMoney(l.feeAmount + l.otherFee)}</span>,
  },
];

const EXTERNAL_COLUMNS: DataColumn<CodStatementLine>[] = [
  {
    key: "tracking",
    header: "Ngoài hệ thống",
    phone: "title",
    cell: (l) => <span className="num bold">{l.trackingCode}</span>,
  },
  {
    key: "cod",
    header: "Hãng thu",
    kind: "money",
    phone: "value",
    cell: (l) => <span className="money">{formatMoney(l.codAmount)}</span>,
  },
  {
    key: "note",
    header: "Ghi chú",
    phone: "meta",
    cell: () => <span className="small">Không có vận đơn này trong CRM (đơn Nhanh cũ) · không tính vào số liệu</span>,
  },
];

/**
 * Một bảng kê: trang riêng /cod/statements/:id (link cũ, nhóm dòng ở ?nhom=) hoặc trong hộp chi tiết của danh sách
 * (`inPanel`, Task 714: nhóm dòng giữ trong màn để không đụng tham số ?bk= của danh sách).
 */
export function StatementDetailPage({ id: idProp, inPanel = false }: { id?: string; inPanel?: boolean } = {}) {
  const routeId = useParams().id ?? "";
  const id = idProp ?? routeId;
  const qc = useQueryClient();
  const perms = usePerms();
  const [params, setParams] = useSearchParams();
  const [frozen, setFrozen] = useState<Frozen | null>(null);
  const [confirmed, setConfirmed] = useState<CodStatementConfirmed | null>(null);
  // Bản đang xem lúc bấm Chốt: 409 thì màn giữ đúng bản này (báo hiệu có thể đã đọc lại trước khi 409 về).
  const atSubmit = useRef<Frozen | null>(null);

  const head = useQuery({
    queryKey: detailKey(id, "head"),
    meta: entityMeta(id),
    queryFn: () => unwrap(getCodStatement({ path: { id }, query: { limit: 1 } })),
  });
  const shownHead = frozen?.head ?? head.data;
  const totals = shownHead?.totals ?? [];
  const [panelGroup, setPanelGroup] = useState<string | null>(null);
  const picked = inPanel ? panelGroup : params.get("nhom");
  const group: CodMatchStatus = isGroup(picked) ? picked : defaultGroup(totals);
  const lines = useInfiniteQuery({
    queryKey: detailKey(id, group),
    meta: entityMeta(id),
    enabled: head.data !== undefined && !isWorking(head.data.statement),
    initialPageParam: "",
    getNextPageParam: (last: CodStatementDetail) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(
        getCodStatement({
          path: { id },
          query: { matchStatus: group, limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
  });

  if (shownHead === undefined) {
    return (
      <div className="cod">
        {head.isError ? (
          <ErrorState
            error={head.error}
            onRetry={() => {
              void head.refetch();
            }}
          />
        ) : (
          <LoadingState active label="Đang tải bảng kê" kind="lines" />
        )}
      </div>
    );
  }

  const st = shownHead.statement;
  const shownLines = (frozen === null ? lines.data : frozen.lines)?.pages.flatMap((p) => p.lines) ?? [];
  const period = periodText(st);
  const working = isWorking(st);
  const canConfirm = perms.can("cash.statements.confirm") && st.status === "matched" && confirmed === null;
  const reload = () => {
    setFrozen(null);
    void qc.invalidateQueries({ queryKey: [COD_TOPIC, "detail", id] });
  };

  const crumbs = [{ label: "Tiền COD" }, { label: "Đối soát COD", to: "/cod/statements" }, { label: "Bảng kê" }];
  const header = (
    <PageHeader
      title={period === "—" ? accountTitle(st) : `${accountTitle(st)} · ${period}`}
      {...(inPanel ? {} : { crumbs })}
      status={<StatusCell st={st} />}
      meta={
        <span>
          {`${String(st.lineCount)} dòng`}
          {st.declaredTotal !== undefined && (
            <>
              {" · tổng khai trên tệp "}
              <span className="money">{formatMoney(st.declaredTotal)}</span>
            </>
          )}
          {` · nhập ${timeDay(st.createdAt).replace(" · ", " ")}${
            st.importedBy === undefined ? "" : ` bởi ${st.importedBy.name}`
          }`}
        </span>
      }
    />
  );
  return (
    <div className="cod">
      <Stack gap="lg">
        {inPanel ? <DetailHead>{header}</DetailHead> : header}
        {working && <Notice tone="info">Các nhóm dòng và số tiền hiện ở đây khi phân tích xong.</Notice>}
        {st.status === "parse_failed" && (
          <Notice tone="err" title={`Tệp lỗi: ${parseErrorText(st.parseError)}.`}>
            {parseErrorHelp(st.parseError)}
          </Notice>
        )}
        {!working && st.status !== "parse_failed" && (
          <Stack gap="md">
            <Tabs
              label="Nhóm dòng"
              value={group}
              tabs={visibleGroups(totals).map((g) => {
                const t = totalOf(totals, g.status);
                return {
                  key: g.status,
                  label: `${g.label} · ${String(t.count)} dòng · ${formatMoney(t.codAmount)}`,
                  // Đang giữ bản cũ sau 409: chỉ có dòng của nhóm đang xem, không đổi nhóm tới khi Tải lại.
                  disabled: frozen !== null && g.status !== group,
                };
              })}
              onChange={(k) => {
                if (frozen !== null || !isGroup(k)) return;
                if (inPanel) setPanelGroup(k);
                else setParams({ nhom: k }, { replace: true });
              }}
            />
            {groupOf(group).note !== undefined && <p className="xs muted">{groupOf(group).note}</p>}
            <DataTable
              caption={`Dòng bảng kê nhóm ${groupOf(group).label}`}
              columns={group === "external" ? EXTERNAL_COLUMNS : LINE_COLUMNS}
              rows={frozen === null && !lines.isSuccess ? undefined : shownLines}
              rowKey={(l) => l.id}
              loading={lines.isPending && frozen === null}
              loadingLabel="Đang tải dòng bảng kê"
              error={lines.isError && frozen === null ? lines.error : undefined}
              onRetry={() => {
                void lines.refetch();
              }}
              empty={{ title: "Nhóm này không có dòng nào." }}
              more={
                frozen === null
                  ? {
                      shown: shownLines.length,
                      total: totalOf(totals, group).count,
                      hasMore: lines.hasNextPage,
                      noun: "dòng",
                      step: PAGE,
                      loading: lines.isFetchingNextPage,
                      onMore: () => {
                        void lines.fetchNextPage();
                      },
                    }
                  : undefined
              }
            />
            <p className="hint">Lệch tiền tính bằng hãng thu − CRM chờ</p>
          </Stack>
        )}
        {frozen !== null && (
          <Notice tone="err" title={TEXT_CHANGED} action={{ label: "Tải lại", onClick: reload }}>
            {`Chưa ghi gì từ lần bấm của bạn. Số trên màn là bản bạn đang xem lúc ${
              timeDay(new Date(frozen.at).toISOString()).split(" · ")[0] ?? ""
            }.`}
          </Notice>
        )}
        {canConfirm && (
          <ConfirmBar
            statement={st}
            totals={totals}
            frozen={frozen !== null}
            onSubmit={() => {
              atSubmit.current = { head: shownHead, lines: lines.data, at: head.dataUpdatedAt };
            }}
            onConflict={() => {
              setFrozen(atSubmit.current);
            }}
            onConfirmed={(c) => {
              setConfirmed(c);
              void qc.invalidateQueries({ queryKey: [COD_TOPIC] });
            }}
          />
        )}
        {confirmed !== null && <ConfirmedBox result={confirmed} />}
      </Stack>
    </div>
  );
}
