// /ctv/ky-chi: danh sách kỳ chi và hộp "Lập kỳ".
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { createAffiliatePayoutRun, listAffiliatePayoutRuns, type PayoutRun } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import {
  Button,
  DataTable,
  DetailDialog,
  PageHeader,
  Segmented,
  Select,
  Stack,
  StatusChip,
  useDetailParam,
  type DataColumn,
} from "../../ui";
import { PayoutRunPage } from "./PayoutRunPage";
import { ActionDialog } from "./ActionDialog";
import { CtvNav } from "./CtvNav";
import { RUN_LABEL, RUN_TONE, ctvKey, headers, num, pick, usePerms, vnd, ymdToday } from "./ctvData";

/** Sáu tháng gần nhất, mới nhất trước, dạng YYYY-MM. */
export function recentMonths(today: string, n = 6): string[] {
  const [y = 0, m = 1] = today.split("-").map(Number);
  return Array.from({ length: n }, (_, i) => {
    const t = new Date(Date.UTC(y, m - 1 - i, 1));
    return `${String(t.getUTCFullYear())}-${String(t.getUTCMonth() + 1).padStart(2, "0")}`;
  });
}

export const KindChip = ({ kind }: { kind: PayoutRun["kind"] }) =>
  kind === "trial" ? <StatusChip tone="attention">Thử</StatusChip> : <StatusChip tone="current">Thật</StatusChip>;

function CreateRun({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const months = recentMonths(ymdToday());
  const [period, setPeriod] = useState(months[1] ?? months[0] ?? "");
  const [kind, setKind] = useState<PayoutRun["kind"]>("trial");
  const act = useWriteAction((key, body: Parameters<typeof createAffiliatePayoutRun>[0]["body"]) =>
    unwrap(createAffiliatePayoutRun({ body, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title="Lập kỳ chi"
      submitLabel="Lập kỳ"
      done="Đã lập kỳ chi"
      onClose={onClose}
      run={async () => {
        const r = await act.run({ period, kind });
        if (r.ok) onCreated(r.data.run.id);
        return r;
      }}
    >
      <Select label="Tháng" value={period} onChange={setPeriod} options={months.map((m) => ({ value: m, label: m }))} />
      <Segmented
        label="Loại kỳ"
        value={kind}
        onChange={(v) => {
          setKind(pick(["trial", "real"] as const, v, "trial"));
        }}
        options={[
          { value: "trial", label: "Kỳ thử (không trả tiền)" },
          { value: "real", label: "Kỳ thật" },
        ]}
      />
      <p className="small muted">
        Kỳ thử chạy đủ các bước nhưng không ghi trả. Cần xong một kỳ thử trước khi mở chương trình và chi kỳ thật.
      </p>
    </ActionDialog>
  );
}

const COLUMNS: readonly DataColumn<PayoutRun>[] = [
  { key: "period", header: "Tháng", phone: "title", cell: (r) => <span className="num bold">{r.period}</span> },
  { key: "kind", header: "Loại", phone: "meta", cell: (r) => <KindChip kind={r.kind} /> },
  {
    key: "st",
    header: "Trạng thái",
    phone: "badge",
    cell: (r) => <StatusChip tone={RUN_TONE[r.status]}>{RUN_LABEL[r.status]}</StatusChip>,
  },
  { key: "n", header: "Số khoản", kind: "number", phone: "hide", cell: (r) => num(r.payable) },
  { key: "net", header: "Tổng thực nhận", kind: "money", phone: "value", cell: (r) => vnd(r.netTotal) },
  {
    key: "paid",
    header: "Đã trả",
    kind: "number",
    phone: "hide",
    cell: (r) => `${num(r.paidCount)} / ${num(r.payable)}`,
  },
];

export function PayoutRunsPage() {
  const perms = usePerms();
  // Task 714: một kỳ chi mở trong hộp ngay trên danh sách kỳ (?ky=<id>).
  const detail = useDetailParam("ky");
  const [adding, setAdding] = useState(false);
  const q = useQuery({ queryKey: ctvKey("runs"), queryFn: () => unwrap(listAffiliatePayoutRuns()) });
  return (
    <Stack gap="lg">
      <PageHeader
        title="Kỳ chi hoa hồng"
        meta="Mỗi tháng một kỳ: chốt số, duyệt, chuyển khoản rồi ghi đã trả."
        actions={
          <Button
            variant="primary"
            {...(perms.can("affiliate.payout.prepare") ? {} : { disabledReason: "Cần quyền lập kỳ chi" })}
            onClick={() => {
              setAdding(true);
            }}
          >
            Lập kỳ
          </Button>
        }
      />
      <CtvNav />
      <DataTable
        caption="Các kỳ chi"
        columns={COLUMNS}
        rows={q.data?.items}
        rowKey={(r) => r.id}
        onRowClick={(r) => {
          detail.open(r.id);
        }}
        loading={q.isPending}
        error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        empty={{ title: "Chưa có kỳ chi nào", text: "Lập một kỳ thử trước để kiểm tra số liệu." }}
      />
      {adding && (
        <CreateRun
          onClose={() => {
            setAdding(false);
          }}
          onCreated={detail.open}
        />
      )}
      <DetailDialog open={detail.id !== null} title="Kỳ chi" onClose={detail.close}>
        {detail.id !== null && <PayoutRunPage id={detail.id} inPanel />}
      </DetailDialog>
    </Stack>
  );
}
