// Màn Xác nhận thanh toán (plan việc 4): mọi giao dịch tiền vào và lượt đang chờ khách chuyển. Tab, bộ lọc, đơn đang mở
// (?don=) nằm trên đường link; chữ tìm và số tài khoản người chuyển thì không, vì là dữ liệu cá nhân.
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { DownloadCloud, TriangleAlert } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { queryKey } from "../../app/queryClient";
import { useNow } from "../../app/useNow";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  ColumnMenu,
  EmptyBlock,
  ExportButton,
  ListBody,
  ListPager,
  ListTabs,
  PERM,
  PageHeader,
  SIZES,
  formatDateTime,
  orderSlots,
  patchParams,
  sizeParam,
  useColumns,
  useCursors,
  useDebounced,
  usePerms,
  vnToday,
  usePeekLink,
  keptState,
} from "../../shared/khung";
import {
  countBankTransactions,
  exportBankTransactions,
  getPaymentConnectionStatus,
  listBankTransactions,
  type BankTxn,
} from "./txnApi";
import { PullDialog } from "./PullDialog";
import { ReviewJob } from "./ReviewActions";
import type { ReviewAct } from "./reviewRules";
import { TxnFilters } from "./TxnFilters";
import { TXN_TABS, TXN_TOPIC, filterOf, lostText, periodOf, queryOf } from "./txnRules";
import { REVIEW_COLUMNS, TXN_COLUMNS, TXN_LATER, TxnRows } from "./TxnTable";

const NO_FILTER = { ky: "", tu: "", den: "", tien_tu: "", tien_den: "", ma: "" };

const useKeptText = keptState("");
const useKeptAccount = keptState("");

export function TxnList() {
  const [sp, setSearch] = useSearchParams();
  const setSp = (next: URLSearchParams) => {
    setSearch(next, { replace: true });
  };
  const change = (patch: Readonly<Record<string, string>>) => {
    setSearch((prev) => patchParams(prev, patch), { replace: true });
  };
  const { can } = usePerms();
  const phone = useIsMobile();
  const [, openPeek] = usePeekLink();
  const today = vnToday(new Date(useNow()));
  const [text, setText] = useKeptText();
  const [account, setAccount] = useKeptAccount();
  const [pulling, setPulling] = useState(false);
  const [job, setJob] = useState<{ t: BankTxn; act: ReviewAct } | null>(null);

  const q = useDebounced(text.trim());
  const accountQ = useDebounced(account.trim());
  // ID đơn nằm trên link nên đổi theo từng phím; chờ ngừng gõ mới hỏi máy chủ.
  const ma = useDebounced(sp.get("ma") ?? "");
  const filter = {
    ...queryOf(patchParams(sp, { ma }), today),
    ...(q === "" ? {} : { q }),
    ...(accountQ === "" ? {} : { account: accountQ }),
  };
  const { tab } = filter;
  const size = SIZES.find((s) => s === sp.get("dong")) ?? "50";
  const pages = useCursors({ ...filter, size });
  const query = { ...filter, size: Number(size), ...pages.page };
  const list = useQuery({
    queryKey: queryKey(TXN_TOPIC, "list", query),
    placeholderData: keepPreviousData,
    queryFn: () => listBankTransactions(query),
  });
  const counts = useQuery({
    queryKey: queryKey(TXN_TOPIC, "counts", filterOf(filter)),
    placeholderData: keepPreviousData,
    queryFn: () => countBankTransactions(filterOf(filter)),
  });
  const columns = useColumns("txn", tab === "review" ? REVIEW_COLUMNS : TXN_COLUMNS);

  const rows = list.data?.items ?? [];
  const filtered = text !== "" || account !== "" || Object.keys(NO_FILTER).some((k) => sp.has(k));
  const clear = () => {
    setText("");
    setAccount("");
    change(NO_FILTER);
  };
  const Peek = orderSlots()?.Peek;
  const openOrder =
    can(PERM.orderRead) && Peek !== undefined
      ? (id: string) => {
          openPeek({ don: id, tab: "" });
        }
      : undefined;

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader
        title="Xác nhận thanh toán"
        actions={
          <div className="flex gap-2 max-md:w-full">
            <Button
              variant="outline"
              size="lg"
              className="h-9 max-md:h-11 max-md:flex-1"
              onClick={() => {
                setPulling(true);
              }}
            >
              <DownloadCloud /> Tải giao dịch
            </Button>
            <ExportButton
              text="Xuất dữ liệu"
              name="giao-dich"
              ext="csv"
              done="Đã tải tệp giao dịch"
              load={() => exportBankTransactions(filter)}
            />
          </div>
        }
      />
      <LostNote />
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <ListTabs
          label="Tình trạng thanh toán"
          tabs={TXN_TABS}
          value={tab}
          counts={counts.data}
          onChange={(v) => {
            change({ nhom: TXN_TABS.find((t) => t.key === v)?.param ?? "" });
          }}
        />
        <TxnFilters
          sp={sp}
          setSp={setSp}
          period={periodOf(sp, today)}
          today={today}
          phone={phone}
          text={text}
          onText={setText}
          account={account}
          onAccount={setAccount}
          filtered={filtered}
          onClear={clear}
          columns={!phone && <ColumnMenu c={columns} later={TXN_LATER} />}
        />
        <ListBody
          list={list}
          what="giao dịch"
          at={`${pages.key} ${pages.cursor ?? ""}`}
          empty={
            rows.length > 0 ? null : (
              <EmptyBlock
                title={
                  filtered
                    ? "Không có giao dịch nào khớp"
                    : tab === "review"
                      ? "Không có giao dịch nào cần xử lý"
                      : "Chưa có giao dịch nào"
                }
                text={
                  filtered
                    ? "Bỏ bớt bộ lọc hoặc xem tab khác."
                    : "Đang xem 30 ngày qua. Khách chuyển khoản xong thì giao dịch tự hiện ở đây."
                }
                action={
                  filtered ? (
                    <Button variant="outline" onClick={clear}>
                      Xóa lọc
                    </Button>
                  ) : undefined
                }
              />
            )
          }
        >
          <TxnRows
            rows={rows}
            columns={columns}
            measure={columns.measure}
            phone={phone}
            row={{
              openOrder,
              onAct:
                tab === "review"
                  ? (t, act) => {
                      setJob({ t, act });
                    }
                  : undefined,
              open: (t) => {
                if (t.orderId !== undefined) openOrder?.(t.orderId);
              },
            }}
          />
        </ListBody>
        <ListPager
          list={list}
          pages={pages}
          size={size}
          onSize={(v) => {
            change(sizeParam(v));
          }}
        />
      </Card>
      {pulling && (
        <PullDialog
          period={periodOf(sp, today)}
          today={today}
          onClose={() => {
            setPulling(false);
          }}
        />
      )}
      {job !== null && (
        <ReviewJob
          t={job.t}
          act={job.act}
          openOrder={openOrder}
          onClose={() => {
            setJob(null);
          }}
        />
      )}
      {Peek !== undefined && <Peek ids={[...new Set(rows.flatMap((t) => t.orderId ?? []))]} />}
    </div>
  );
}

/** Nhịp hỏi lại tình trạng nối: băng tự hiện khi mất, tự mất khi nối lại (máy chủ tự kiểm 2 phút một lần). Tab ẩn thì nghỉ. */
const CONNECTION_REFRESH = 60_000;

/** Mất kết nối SePay. Đọc trạng thái lỗi thì không vẽ: không biết thì không báo là mất. */
function LostNote() {
  const { can } = usePerms();
  const now = new Date(useNow());
  const status = useQuery({
    queryKey: queryKey(TXN_TOPIC, "connection"),
    queryFn: getPaymentConnectionStatus,
    refetchInterval: CONNECTION_REFRESH,
  });
  if (status.isError || status.data?.connected !== false) return null;
  const { since, cause } = status.data;
  return (
    <p role="alert" className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-sm text-st-amber-fg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>
        {lostText(cause, since === undefined ? "" : ` từ ${formatDateTime(since, now)}`)}
        {can(PERM.paymentSettings) && (
          <>
            {" "}
            <Link to="/cai-dat/thanh-toan" className="font-semibold underline">
              Kiểm lại ở Cài đặt
            </Link>
          </>
        )}
      </span>
    </p>
  );
}
