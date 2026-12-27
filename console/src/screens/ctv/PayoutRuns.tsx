// Kỳ chi /ctv/ky-chi (plan docs/plan/ctv.md việc 5): danh sách các kỳ, popup Lập kỳ. Bấm một kỳ mở PayoutRunDialog (?ky=…).
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { CalendarPlus, Landmark, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  createAffiliatePayoutRun,
  listAffiliatePayoutRuns,
  type CreatePayoutRunRequest,
  type PayoutRun,
  type PayoutRunDetail,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { TableBody, TableCell, TableRow } from "@/components/ui/table";
import { cn } from "cn";
import {
  ColumnHead,
  ColumnMenu,
  ColumnTable,
  EmptyBlock,
  INPUT,
  ListPending,
  Money,
  PageHeader,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  StatusBadge,
  failToast,
  formatCount,
  patchParams,
  useColumns,
  usePerms,
  type ColumnSpec,
} from "../../shared/khung";
import { Tiles } from "./AffiliateActions";
import { periodText } from "./commissionRules";
import { detailKey } from "./PayoutRunActions";
import { LedgerLocked, PayoutRunDialog, SettingsFailed, usePayoutSettings } from "./PayoutRunDialog";
import { KIND_TEXT, RUN_HUE, RUN_TEXT, createProblem, endedMonths, payoutLock, runName } from "./payoutRules";

type ColumnId = "period" | "kind" | "status" | "count" | "net" | "paid";
const COLUMNS: readonly ColumnSpec<ColumnId>[] = [
  { id: "period", label: "Tháng", width: 160, flex: true, locked: true, pin: "start" },
  { id: "kind", label: "Loại", width: 120 },
  { id: "status", label: "Trạng thái", width: 180 },
  { id: "count", label: "Số khoản", width: 130 },
  { id: "net", label: "Tổng thực nhận", width: 190 },
  { id: "paid", label: "Đã trả", width: 140 },
];
const ALIGN: Partial<Record<ColumnId, string>> = {
  period: "pl-4",
  count: "text-right",
  net: "text-right",
  paid: "pr-4 text-right",
};
/** Máy chủ trả nhiều nhất chừng này kỳ, không có trang sau. */
const MOST = 200;

/** Kỳ thử không trả tiền, kỳ hủy không còn khoản: không có số đã trả. */
const paidText = (r: PayoutRun) =>
  r.kind === "trial" || r.status === "cancelled" ? "—" : `${formatCount(r.paidCount)}/${formatCount(r.payable)}`;

export function PayoutRuns() {
  const [sp, setSp] = useSearchParams();
  const { can } = usePerms();
  const phone = useIsMobile();
  const columns = useColumns("crm.ctv.ky-chi.cot", COLUMNS);
  const [adding, setAdding] = useState(false);
  const list = useQuery({
    queryKey: queryKey("affiliate", "payout-runs"),
    queryFn: () => unwrap(listAffiliatePayoutRuns()),
  });
  const settings = usePayoutSettings();
  const rows = list.data?.items ?? [];
  const opened = sp.get("ky");
  const prepare = can("affiliate.payout.prepare");
  const locked = payoutLock(settings.data) !== undefined;
  const open = (id: string) => {
    setSp((prev) => patchParams(prev, { ky: id }), { replace: true });
  };

  const add = (
    <Button
      size="lg"
      className="h-10 max-md:h-11"
      // Chưa đọc xong danh sách thì chưa biết đã có kỳ thử hay chưa.
      disabled={locked || list.data === undefined || list.isError}
      onClick={() => {
        setAdding(true);
      }}
    >
      <Plus /> Lập kỳ
    </Button>
  );

  return (
    <div className="flex flex-col gap-3 p-4 md:h-0 md:grow md:gap-4 md:px-6 md:pt-5 md:pb-4">
      <PageHeader title="Kỳ chi" actions={prepare ? add : undefined} />
      {settings.data?.payoutsLocked === true && <LedgerLocked />}
      {prepare && settings.data === undefined && settings.isError && (
        <SettingsFailed onRetry={() => void settings.refetch()} />
      )}
      <Card className="min-h-0 flex-1 gap-0 py-0">
        <div className="flex shrink-0 items-center gap-2 border-b p-3">
          <p className="min-w-0 flex-1 text-foreground-mid">
            CRM không tự chuyển tiền: chuyển ở ngân hàng rồi ghi lại từng khoản.
          </p>
          {!phone && <ColumnMenu c={columns} />}
        </div>
        <div className="min-h-0 flex-1 md:overflow-y-auto [&_[data-slot=table-container]]:overflow-visible">
          {list.data === undefined ? (
            <ListPending list={list} what="danh sách kỳ chi" />
          ) : rows.length === 0 ? (
            <EmptyBlock
              icon={Landmark}
              title="Chưa có kỳ chi nào"
              text="Kỳ đầu tiên là kỳ thử: tính số để đối soát, không chuyển tiền."
              {...(prepare ? { action: add } : {})}
            />
          ) : phone ? (
            <ul className="divide-y divide-input">
              {rows.map((r) => (
                <li key={r.id}>
                  <Button
                    variant="ghost"
                    className="h-auto w-full items-start justify-between gap-3 rounded-none p-3 text-left font-normal"
                    onClick={() => {
                      open(r.id);
                    }}
                  >
                    <span className="flex flex-col items-start gap-1.5">
                      <span className="font-semibold text-primary-strong tabular-nums">{runName(r)}</span>
                      <StatusBadge hue={RUN_HUE[r.status]}>{RUN_TEXT[r.status]}</StatusBadge>
                    </span>
                    <span className="flex flex-col items-end gap-1 text-foreground-mid tabular-nums">
                      <Money value={r.netTotal} className="text-base font-semibold text-foreground" />
                      <span className="text-xs">
                        {formatCount(r.payable)} khoản
                        {paidText(r) !== "—" && ` · đã trả ${paidText(r)}`}
                      </span>
                    </span>
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <ColumnTable
              measure={columns.measure}
              width={columns.total}
              head={columns.shown.map((col) => (
                <ColumnHead key={col.id} col={col} align={ALIGN[col.id]}>
                  {col.label}
                </ColumnHead>
              ))}
            >
              <TableBody>
                {rows.map((r) => (
                  <TableRow
                    key={r.id}
                    className="cursor-pointer border-0 bg-card transition-none hover:bg-muted"
                    onClick={() => {
                      open(r.id);
                    }}
                  >
                    {columns.shown.map((col) => (
                      <TableCell
                        key={col.id}
                        style={col.style}
                        className={cn("h-14 border-b align-middle", ALIGN[col.id], col.className)}
                      >
                        <Cell id={col.id} r={r} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </ColumnTable>
          )}
          {rows.length >= MOST && (
            <p className="p-3 text-center text-foreground-mid">Chỉ hiện {formatCount(MOST)} kỳ mới nhất.</p>
          )}
        </div>
      </Card>
      {adding && (
        <CreatePopup
          runs={rows}
          onClose={() => {
            setAdding(false);
          }}
          onCreated={(id) => {
            setAdding(false);
            open(id);
          }}
        />
      )}
      {opened !== null && (
        <PayoutRunDialog
          key={opened}
          id={opened}
          listed={rows.find((r) => r.id === opened)}
          onClose={() => {
            setSp((prev) => patchParams(prev, { ky: "" }), { replace: true });
          }}
        />
      )}
    </div>
  );
}

function Cell({ id, r }: { id: ColumnId; r: PayoutRun }) {
  switch (id) {
    case "period":
      // Nút để bàn phím mở được; bấm chỗ khác trong dòng cũng mở.
      return (
        <Button
          variant="link"
          className="h-auto p-0 font-semibold text-primary-strong tabular-nums"
          aria-label={runName(r)}
        >
          {periodText(r.period)}
        </Button>
      );
    case "kind":
      return KIND_TEXT[r.kind];
    case "status":
      return <StatusBadge hue={RUN_HUE[r.status]}>{RUN_TEXT[r.status]}</StatusBadge>;
    case "count":
      return <span className="tabular-nums">{formatCount(r.payable)}</span>;
    case "net":
      return <Money value={r.netTotal} className="font-semibold" />;
    case "paid":
      return <span className="tabular-nums">{paidText(r)}</span>;
  }
}

function CreatePopup({
  runs,
  onClose,
  onCreated,
}: {
  runs: readonly PayoutRun[];
  onClose: () => void;
  onCreated: (id: string) => void;
}) {
  const [months] = useState(() => endedMonths(Date.now()));
  const [period, setPeriod] = useState(months[0] ?? "");
  const [kind, setKind] = useState<PayoutRun["kind"]>(() =>
    runs.some((r) => r.kind === "trial" && r.status === "closed") ? "real" : "trial",
  );
  const qc = useQueryClient();
  const write = useWriteAction((key, body: CreatePayoutRunRequest) =>
    unwrap(createAffiliatePayoutRun({ body, headers: { "Idempotency-Key": key } })),
  );
  // Lập xong thì không nhận thêm: cú bấm thứ hai còn trúng nút sẽ gửi lại bằng khóa mới.
  const done = useRef(false);
  const problem = createProblem(period, kind, runs);
  const save = async () => {
    if (done.current || problem !== undefined) return;
    const r = await write.run({ period, kind });
    void qc.invalidateQueries({ queryKey: queryKey("affiliate") });
    if (!r.ok) {
      failToast("Chưa lập được kỳ", r.error);
      return;
    }
    done.current = true;
    qc.setQueryData<PayoutRunDetail>(detailKey(r.data.run.id), r.data);
    toast.success(`Đã lập ${runName(r.data.run).toLowerCase()}`);
    onCreated(r.data.run.id);
  };
  const error = write.pending ? null : (problem ?? write.message);
  return (
    <Popup
      icon={CalendarPlus}
      title="Lập kỳ chi"
      text="Gom hoa hồng đã duyệt của tháng"
      busy={write.pending}
      onClose={onClose}
    >
      <PopupBody className="gap-4">
        <Field className="gap-1.5">
          <FieldLabel htmlFor="ky-thang">Tháng *</FieldLabel>
          <Select value={period} disabled={write.pending} onValueChange={setPeriod}>
            <SelectTrigger
              id="ky-thang"
              className={`w-full tabular-nums data-[size=default]:h-9 max-md:data-[size=default]:h-11 ${INPUT}`}
            >
              <SelectValue placeholder="Chọn tháng" />
            </SelectTrigger>
            <SelectContent>
              {months.map((m) => (
                <SelectItem key={m} value={m} className="tabular-nums">
                  Tháng {periodText(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Tiles
          label="Loại *"
          options={[
            { key: "trial", text: "Thử" },
            { key: "real", text: "Thật" },
          ]}
          value={kind}
          disabled={write.pending}
          onChange={setKind}
        />
        <p className="text-foreground-mid">
          {kind === "trial"
            ? "Kỳ thử chỉ tính số để đối soát, không chuyển tiền."
            : "Lập xong, duyệt rồi mới chuyển khoản."}
        </p>
        {error !== null && <PopupError>{error}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Lập kỳ"
        icon={CalendarPlus}
        busy={write.pending}
        disabled={problem !== undefined}
        onCancel={onClose}
        onConfirm={() => void save()}
      />
    </Popup>
  );
}
