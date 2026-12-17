// /ctv/ky-chi/:id: một kỳ chi: các khoản, duyệt, hủy, xuất bảng chuyển khoản, ghi đã trả hay lỗi.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useParams } from "react-router";
import {
  approveAffiliatePayoutRun,
  cancelAffiliatePayoutRun,
  completeAffiliatePayoutTrial,
  exportAffiliatePayoutRun,
  getAffiliatePayoutRun,
  markAffiliatePayoutFailed,
  recordAffiliatePayoutPaid,
  refreshAffiliatePayoutRun,
  type Payout,
  type PayoutRunDetail,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import {
  Button,
  DataTable,
  DateField,
  InfoList,
  Notice,
  DetailHead,
  PageHeader,
  PageState,
  Stack,
  StatTile,
  StatTiles,
  StatusChip,
  TextField,
  type DataColumn,
  Tip,
} from "../../ui";
import { ActionDialog, needText } from "./ActionDialog";
import { KindChip } from "./PayoutRunsPage";
import {
  PAYOUT_LABEL,
  PAYOUT_TONE,
  RUN_LABEL,
  RUN_TONE,
  carryText,
  ctvKey,
  day,
  headers,
  num,
  usePerms,
  vnd,
  ymdToday,
} from "./ctvData";
import "./ctv.css";

type RunAction = "refresh" | "cancel" | "approve" | "trial";

function RunDialog({ d, kind, onClose }: { d: PayoutRunDetail; kind: RunAction; onClose: () => void }) {
  const [note, setNote] = useState("");
  const run = d.run;
  const call = useWriteAction((key, b: { kind: RunAction; version: number; note: string }) => {
    const path = { id: run.id };
    const h = headers(key);
    if (b.kind === "refresh")
      return unwrap(refreshAffiliatePayoutRun({ path, body: { version: b.version }, headers: h }));
    if (b.kind === "cancel")
      return unwrap(cancelAffiliatePayoutRun({ path, body: { version: b.version }, headers: h }));
    if (b.kind === "approve")
      return unwrap(approveAffiliatePayoutRun({ path, body: { version: b.version }, headers: h }));
    return unwrap(completeAffiliatePayoutTrial({ path, body: { version: b.version, note: b.note }, headers: h }));
  });
  const copy: Record<RunAction, { title: string; submit: string; done: string; body: string }> = {
    refresh: {
      title: "Làm mới kỳ chi?",
      submit: "Làm mới",
      done: "Đã làm mới kỳ chi",
      body: "Tính lại các khoản theo số liệu mới nhất, gồm cả hàng hoàn mới.",
    },
    cancel: {
      title: "Hủy kỳ chi?",
      submit: "Hủy kỳ",
      done: "Đã hủy kỳ chi",
      body: "Các khoản trả về số dư của từng CTV. Có thể lập kỳ mới cho tháng này.",
    },
    approve: {
      title: "Duyệt kỳ chi?",
      submit: "Duyệt",
      done: "Đã duyệt kỳ chi",
      body: `Chốt ${num(run.payable)} khoản, tổng thực nhận ${vnd(run.netTotal)}. Sau khi duyệt không làm mới được nữa.`,
    },
    trial: {
      title: "Đối soát thử xong",
      submit: "Xong kỳ thử",
      done: "Đã ghi xong kỳ thử",
      body: "Ghi lại bạn đã so số của kỳ thử với tay chưa, và kết quả.",
    },
  };
  const c = copy[kind];
  return (
    <ActionDialog
      title={c.title}
      submitLabel={c.submit}
      danger={kind === "cancel"}
      reason={kind === "trial" ? needText(note, 10, "Nhập ghi chú đối soát") : undefined}
      done={c.done}
      onClose={onClose}
      run={() => call.run({ kind, version: run.version, note: note.trim() })}
    >
      <p>{c.body}</p>
      {kind === "trial" && (
        <TextField label="Ghi chú đối soát" required multiline rows={3} value={note} onChange={setNote} />
      )}
    </ActionDialog>
  );
}

function PaidDialog({ p, onClose }: { p: Payout; onClose: () => void }) {
  const [ref, setRef] = useState("");
  const [date, setDate] = useState(ymdToday());
  const act = useWriteAction((key, b: Parameters<typeof recordAffiliatePayoutPaid>[0]["body"] & { id: string }) =>
    unwrap(
      recordAffiliatePayoutPaid({
        path: { id: b.id },
        body: { version: b.version, bankReference: b.bankReference, paidAt: b.paidAt },
        headers: headers(key),
      }),
    ),
  );
  return (
    <ActionDialog
      title="Ghi đã trả"
      submitLabel="Đã chuyển"
      reason={ref.trim() === "" ? "Nhập mã giao dịch" : date === "" ? "Chọn ngày chuyển" : undefined}
      done="Đã ghi khoản đã trả"
      onClose={onClose}
      run={() => act.run({ id: p.id, version: p.version, bankReference: ref.trim(), paidAt: `${date}T12:00:00+07:00` })}
    >
      <p className="bold">{`Bạn đã chuyển ${vnd(p.net)} cho ${p.affiliateCode}?`}</p>
      <TextField label="Mã giao dịch" required value={ref} onChange={setRef} />
      <DateField label="Ngày chuyển" max={ymdToday()} value={date} onChange={setDate} />
    </ActionDialog>
  );
}

function FailedDialog({ p, onClose }: { p: Payout; onClose: () => void }) {
  const [why, setWhy] = useState("");
  const act = useWriteAction((key, b: Parameters<typeof markAffiliatePayoutFailed>[0]["body"] & { id: string }) =>
    unwrap(
      markAffiliatePayoutFailed({
        path: { id: b.id },
        body: { version: b.version, reason: b.reason },
        headers: headers(key),
      }),
    ),
  );
  return (
    <ActionDialog
      title={`Chuyển lỗi: ${p.affiliateCode}`}
      submitLabel="Ghi lỗi"
      danger
      reason={needText(why, 5, "Nhập lý do lỗi")}
      done="Đã ghi lỗi chuyển khoản"
      onClose={onClose}
      run={() => act.run({ id: p.id, version: p.version, reason: why.trim() })}
    >
      <TextField
        label="Lý do"
        required
        hint="Ví dụ: sai số tài khoản, ngân hàng trả lại."
        multiline
        rows={2}
        value={why}
        onChange={setWhy}
      />
    </ActionDialog>
  );
}

function Body({ d, inPanel }: { d: PayoutRunDetail; inPanel: boolean }) {
  const perms = usePerms();
  const [dlg, setDlg] = useState<RunAction | null>(null);
  const [row, setRow] = useState<{ p: Payout; kind: "paid" | "failed" } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const { run, payouts } = d;
  const trial = run.kind === "trial";
  const prepare = perms.can("affiliate.payout.prepare");
  const approve = perms.can("affiliate.payout.approve");
  const need = (ok: boolean, why: string) => (ok ? {} : { disabledReason: why });

  const download = async () => {
    setExporting(true);
    setExportError(null);
    try {
      const blob = await unwrap(exportAffiliatePayoutRun({ path: { id: run.id }, parseAs: "blob" }));
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `chi-hoa-hong-${run.period}.xlsx`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => {
        URL.revokeObjectURL(url);
      }, 0);
    } catch (e) {
      setExportError(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };

  const cols: readonly DataColumn<Payout>[] = [
    {
      key: "aff",
      header: "CTV",
      grow: true,
      phone: "title",
      cell: (p) => (
        <Tip text={p.affiliateName}>
          <span>{`${p.affiliateCode} · ${p.affiliateName}`}</span>
        </Tip>
      ),
    },
    { key: "gross", header: "Tổng", kind: "money", phone: "hide", cell: (p) => vnd(p.gross) },
    {
      key: "tax",
      header: "Thuế",
      kind: "money",
      phone: "hide",
      cell: (p) => (p.taxWithheld === 0 ? "—" : vnd(p.taxWithheld)),
    },
    {
      key: "net",
      header: "Thực nhận",
      kind: "money",
      phone: "value",
      cell: (p) => <span className="bold">{vnd(p.net)}</span>,
    },
    {
      key: "st",
      header: "Trạng thái",
      phone: "badge",
      cell: (p) => (
        <div className="ctv-stack">
          <StatusChip tone={PAYOUT_TONE[p.status]}>{PAYOUT_LABEL[p.status]}</StatusChip>
          {p.status === "blocked" && p.blockedLabels.length > 0 && (
            <span className="small">{p.blockedLabels.join("; ")}</span>
          )}
          {p.status === "carried" && <span className="small muted">{carryText(p)}</span>}
          {p.status === "failed" && p.failedReason !== "" && <span className="small">{p.failedReason}</span>}
          {p.status === "paid" && <span className="small muted">{day(p.paidAt)}</span>}
        </div>
      ),
    },
    {
      key: "act",
      header: "",
      phone: "hide",
      cell: (p) =>
        p.status === "approved" && !trial && !p.trial ? (
          <div className="ctv-row">
            <Button
              size="sm"
              variant="primary"
              {...need(approve, "Cần quyền duyệt chi")}
              onClick={() => {
                setRow({ p, kind: "paid" });
              }}
            >
              Ghi đã trả
            </Button>
            <Button
              size="sm"
              variant="danger-line"
              {...need(approve, "Cần quyền duyệt chi")}
              onClick={() => {
                setRow({ p, kind: "failed" });
              }}
            >
              Lỗi
            </Button>
          </div>
        ) : null,
    },
  ];

  const header = (
    <PageHeader
      title={`Kỳ chi ${run.period}`}
      {...(inPanel
        ? {}
        : { crumbs: [{ label: "CTV" }, { label: "Kỳ chi", to: "/ctv/ky-chi" }, { label: run.period }] })}
      status={
        <>
          <KindChip kind={run.kind} /> <StatusChip tone={RUN_TONE[run.status]}>{RUN_LABEL[run.status]}</StatusChip>
        </>
      }
      meta={`Lập ${day(run.preparedAt)}${run.approvedAt === undefined ? "" : ` · duyệt ${day(run.approvedAt)}`}`}
      actions={
        <>
          {run.status === "draft" && (
            <Button
              {...need(prepare, "Cần quyền lập kỳ chi")}
              onClick={() => {
                setDlg("refresh");
              }}
            >
              Làm mới
            </Button>
          )}
          {(run.status === "draft" || run.status === "approved") && (
            <Button
              variant="danger-line"
              {...(run.paidCount > 0
                ? { disabledReason: "Kỳ đã có khoản đã trả, không hủy được" }
                : need(prepare, "Cần quyền lập kỳ chi"))}
              onClick={() => {
                setDlg("cancel");
              }}
            >
              Hủy kỳ
            </Button>
          )}
          {!trial && run.status === "approved" && (
            <Button
              loading={exporting}
              loadingLabel="Đang xuất…"
              {...need(perms.can("affiliate.payout_profile.read"), "Cần quyền xem hồ sơ nhận tiền")}
              onClick={() => void download()}
            >
              Xuất bảng chuyển khoản
            </Button>
          )}
          {!trial && run.status === "draft" && (
            <Button
              variant="primary"
              {...need(approve, "Cần quyền duyệt chi")}
              onClick={() => {
                setDlg("approve");
              }}
            >
              Duyệt
            </Button>
          )}
          {trial && run.status === "draft" && (
            <Button
              variant="primary"
              {...need(approve, "Cần quyền duyệt chi")}
              onClick={() => {
                setDlg("trial");
              }}
            >
              Đối soát thử xong
            </Button>
          )}
        </>
      }
    />
  );
  return (
    <Stack gap="lg">
      {inPanel ? <DetailHead>{header}</DetailHead> : header}
      {trial && (
        <Notice tone="warn">
          <span className="ctv-trial">KỲ THỬ</span> Chỉ để kiểm số liệu. Không chuyển tiền, không ghi đã trả.
        </Notice>
      )}
      {exportError !== null && <Notice tone="err">{exportError}</Notice>}
      <StatTiles label="Tóm tắt kỳ chi">
        <StatTile label="Số khoản" value={num(run.payable)} />
        <StatTile label="Tổng thực nhận" value={vnd(run.netTotal)} />
        <StatTile label="Đã trả" value={`${num(run.paidCount)} / ${num(run.payable)}`} />
        <StatTile label="Ngưỡng chi" value={vnd(run.threshold)} />
      </StatTiles>
      {run.note !== undefined && run.note !== "" && <InfoList items={[{ label: "Ghi chú", value: run.note }]} />}
      <DataTable
        caption="Các khoản của kỳ chi"
        columns={cols}
        rows={payouts}
        rowKey={(p) => p.id}
        empty={{ title: "Kỳ này chưa có khoản nào" }}
      />
      {dlg !== null && (
        <RunDialog
          d={d}
          kind={dlg}
          onClose={() => {
            setDlg(null);
          }}
        />
      )}
      {row?.kind === "paid" && (
        <PaidDialog
          p={row.p}
          onClose={() => {
            setRow(null);
          }}
        />
      )}
      {row?.kind === "failed" && (
        <FailedDialog
          p={row.p}
          onClose={() => {
            setRow(null);
          }}
        />
      )}
    </Stack>
  );
}

/** Một kỳ chi: trang riêng /ctv/ky-chi/:id (link cũ) hoặc trong hộp chi tiết của danh sách kỳ (`inPanel`, Task 714). */
export function PayoutRunPage({ id: idProp, inPanel = false }: { id?: string; inPanel?: boolean } = {}) {
  const routeId = useParams().id ?? "";
  const id = idProp ?? routeId;
  const q = useQuery({ queryKey: ctvKey("run", id), queryFn: () => unwrap(getAffiliatePayoutRun({ path: { id } })) });
  return (
    <PageState
      query={q}
      label="Đang tải kỳ chi"
      what="xem kỳ chi"
      notFound={{ title: "Không tìm thấy kỳ chi", back: { label: "Về danh sách kỳ chi", to: "/ctv/ky-chi" } }}
    >
      {(d) => <Body d={d} inPanel={inPanel} />}
    </PageState>
  );
}
