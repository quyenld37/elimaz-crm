// Danh sách bảng kê COD /cod/statements (kế hoạch M3 Task 137; mockup docs/mockups/m3/doi-soat-cod.html trạng thái A;
// HV30). Mới nhất trước, tải thêm theo con trỏ. Máy chủ đọc tệp, khớp dòng chạy nền: dòng "Đang phân tích" đổi theo báo
// hiệu cod_statement.changed (khóa truy vấn theo chủ đề). Lỗi tệp hiện câu tiếng Việt và "Nhập lại".
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { listCarrierAccounts, listCodStatements, type CodStatement, type CodStatementStatus } from "../../api";
import { queryKey } from "../../app/queryClient";
import { unwrap } from "../../app/errors";
import { Button, DetailDialog, PageHeader, Segmented, Select, Stack, StatusChip, useDetailParam } from "../../ui";
import { StatementDetailPage } from "./StatementDetailPage";
import { listKey, usePerms } from "./codData";
import {
  accountTitle,
  formatMoney,
  importedText,
  isWorking,
  parseErrorHelp,
  parseErrorText,
  periodText,
  statusView,
} from "./codRules";
import { ImportDialog, type PutFile } from "./ImportDialog";
import { PagedTable, usePaged } from "./Paged";
import "./cod.css";
import { COD_GUIDE } from "./guide";

/** Ô trạng thái: nhãn theo bảng tông của src/ui; lỗi tệp thêm câu lỗi dưới nhãn. */
export function StatusCell({ st }: { st: CodStatement }) {
  const v = statusView(st);
  if (st.status === "parse_failed") {
    return (
      <span className="st-err">
        <StatusChip tone={v.tone}>{v.text}</StatusChip>
        <span className="xs err-text">{parseErrorText(st.parseError)}</span>
      </span>
    );
  }
  return <StatusChip tone={v.tone}>{v.text}</StatusChip>;
}

interface Reimport {
  accountId: string;
  problem?: string;
}

function Action({
  st,
  canImport,
  onReimport,
  href,
}: {
  st: CodStatement;
  canImport: boolean;
  onReimport: () => void;
  /** Địa chỉ mở bảng kê trong hộp trên danh sách (Task 714). */
  href: string;
}) {
  if (isWorking(st)) {
    return (
      <Button size="sm" disabled>
        Xem
      </Button>
    );
  }
  if (st.status === "parse_failed") {
    return canImport ? (
      <Button size="sm" onClick={onReimport}>
        Nhập lại
      </Button>
    ) : null;
  }
  return st.status === "matched" ? (
    <Button size="sm" to={href}>
      Xem và chốt
    </Button>
  ) : (
    <Button size="sm" to={href}>
      Xem
    </Button>
  );
}

/** Thẻ lọc trạng thái (B7). Máy chủ lọc được một trạng thái; "Đang xử lý" gồm ba trạng thái nên lọc ở màn trên các dòng đã tải. */
const FILTERS = [
  { value: "all", label: "Tất cả" },
  { value: "matched", label: "Chờ chốt" },
  { value: "working", label: "Đang xử lý" },
  { value: "parse_failed", label: "Lỗi tệp" },
  { value: "confirmed", label: "Đã chốt" },
] as const;
type Filter = (typeof FILTERS)[number]["value"];

export function StatementsPage({ put }: { put?: PutFile }) {
  const perms = usePerms();
  // Task 714: bảng kê mở trong hộp ngay trên danh sách (?bk=<id>).
  const detail = useDetailParam("bk");
  const canImport = perms.can("cash.statements.import") && perms.can("files.upload");
  const [dialog, setDialog] = useState<Reimport | "new" | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [account, setAccount] = useState("");
  const accounts = useQuery({
    queryKey: queryKey("fulfillment.carrier_accounts", "list"),
    queryFn: () => unwrap(listCarrierAccounts({ query: { limit: 100 } })),
  });
  const accountItems = accounts.data?.items ?? [];
  const serverStatus: CodStatementStatus | undefined = filter === "all" || filter === "working" ? undefined : filter;
  const paged = usePaged([...listKey(), filter, account], (query) =>
    unwrap(
      listCodStatements({
        query: {
          ...query,
          ...(serverStatus === undefined ? {} : { status: serverStatus }),
          ...(account === "" ? {} : { carrierAccountId: account }),
        },
      }),
    ),
  );
  const shown = filter === "working" ? { ...paged, rows: paged.rows.filter(isWorking) } : paged;
  // Lọc "Đang xử lý" chạy ở màn: còn trang sau mà trang đã tải chưa có dòng nào thì tải tiếp, không báo "không có".
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = paged.list;
  const needMore =
    filter === "working" && shown.rows.length === 0 && hasNextPage && !isFetchingNextPage && !isFetchNextPageError;
  useEffect(() => {
    if (needMore) void fetchNextPage();
  }, [needMore, fetchNextPage]);
  const filtering = filter !== "all" || account !== "";
  const clear = () => {
    setFilter("all");
    setAccount("");
  };
  const filterLabel = FILTERS.find((f) => f.value === filter)?.label ?? "";
  const accountName = accountItems.find((a) => a.id === account)?.name;

  return (
    <div className="cod cod-statements">
      <Stack gap="lg">
        <PageHeader
          guide={COD_GUIDE}
          title="Đối soát COD"
          crumbs={[{ label: "Tiền COD" }, { label: "Đối soát COD" }]}
          meta="Nhập bảng kê tiền thu hộ của hãng; CRM tự khớp từng dòng theo mã vận đơn, kế toán chốt."
          actions={
            canImport ? (
              <Button
                variant="primary"
                onClick={() => {
                  setDialog("new");
                }}
              >
                Nhập bảng kê
              </Button>
            ) : undefined
          }
        />
        <Stack gap="md">
          <div className="cod-filters">
            <Segmented
              label="Lọc theo trạng thái"
              value={filter}
              onChange={(v) => {
                const next = FILTERS.find((f) => f.value === v);
                if (next !== undefined) setFilter(next.value);
              }}
              options={[...FILTERS]}
            />
            {accountItems.length > 0 && (
              <Select
                label="Tài khoản hãng"
                value={account}
                placeholder="Mọi tài khoản"
                options={[
                  { value: "", label: "Mọi tài khoản" },
                  ...accountItems.map((a) => ({ value: a.id, label: a.name })),
                ]}
                onChange={setAccount}
              />
            )}
          </div>
          <PagedTable<CodStatement>
            paged={shown}
            {...(filtering
              ? {
                  filtered: {
                    text: [
                      filter === "all" ? null : `Không có bảng kê "${filterLabel}".`,
                      accountName === undefined ? null : `Tài khoản: ${accountName}.`,
                    ]
                      .filter((t) => t !== null)
                      .join(" "),
                    onClear: clear,
                  },
                }
              : {})}
            caption="Bảng kê COD"
            rowKey={(st) => st.id}
            emptyTitle="Chưa có bảng kê nào"
            emptyText="Nhập tệp bảng kê tiền thu hộ của hãng để CRM tự khớp theo mã vận đơn."
            noun="bảng kê mới nhất"
            columns={[
              {
                key: "statement",
                header: "Bảng kê",
                phone: "title",
                cell: (st) => (
                  <span className="cod-who">
                    <b>{accountTitle(st)}</b>
                    <span className="xs muted">{importedText(st)}</span>
                  </span>
                ),
              },
              {
                key: "period",
                header: "Kỳ",
                kind: "date",
                phone: "meta",
                cell: (st) => <span className="small num">{periodText(st)}</span>,
              },
              {
                key: "lines",
                header: "Dòng",
                kind: "number",
                phone: "hide",
                cell: (st) => (!isWorking(st) && st.status !== "parse_failed" ? String(st.lineCount) : "—"),
              },
              {
                key: "declared",
                header: "Tổng khai trên tệp",
                kind: "money",
                phone: "value",
                cell: (st) =>
                  st.declaredTotal === undefined ? (
                    <span className="small muted">—</span>
                  ) : (
                    <span className="money">{formatMoney(st.declaredTotal)}</span>
                  ),
              },
              { key: "status", header: "Trạng thái", phone: "badge", cell: (st) => <StatusCell st={st} /> },
              {
                key: "act",
                header: <span className="sr-only">Thao tác</span>,
                align: "right",
                cell: (st) => (
                  <Action
                    st={st}
                    href={detail.href(st.id)}
                    canImport={canImport}
                    onReimport={() => {
                      setDialog({
                        accountId: st.carrierAccountId,
                        problem: `Tệp lỗi: ${lowerFirst(parseErrorText(st.parseError))}. ${parseErrorHelp(st.parseError)}`,
                      });
                    }}
                  />
                ),
              },
            ]}
          />
        </Stack>
      </Stack>
      {dialog !== null && (
        <ImportDialog
          {...(dialog === "new" ? {} : dialog)}
          {...(put === undefined ? {} : { put })}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
      <DetailDialog open={detail.id !== null} title="Bảng kê COD" onClose={detail.close}>
        {detail.id !== null && <StatementDetailPage id={detail.id} inPanel />}
      </DetailDialog>
    </div>
  );
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}
