// /ctv/cai-dat: cài đặt chương trình CTV: chế độ, luật ghi nhận, chi trả, thuế, điều khoản, đối soát.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  confirmAffiliateTaxPolicy,
  createAffiliateTerms,
  getAffiliateSettings,
  listAffiliateCommissionRules,
  listAffiliatePayoutRuns,
  listAffiliateReconcileRuns,
  listAffiliateTerms,
  publishAffiliateTerms,
  runAffiliateReconcile,
  unlockAffiliatePayouts,
  updateAffiliateSettings,
  type AffiliateReconcileRun,
  type AffiliateSettings,
  type AffiliateTerms,
  type AffiliateTier,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { shortTime } from "../../app/time";
import {
  Button,
  Checkbox,
  DataTable,
  Dialog,
  MoneyField,
  Notice,
  PageHeader,
  PageState,
  RadioGroup,
  SaveBar,
  Segmented,
  Stack,
  StatusChip,
  TextField,
  isVersionConflict,
  toast,
  type DataColumn,
} from "../../ui";
import { ActionDialog, needText } from "./ActionDialog";
import { Card } from "./Card";
import { CtvNav } from "./CtvNav";
import {
  TIER_LABEL,
  bpToPercent,
  ctvKey,
  day,
  headers,
  percentToBp,
  pick,
  usePerms,
  useReloadCtv,
  vnd,
} from "./ctvData";
import "./ctv.css";

const MODES = ["off", "pilot", "on"] as const;
const MODE_OPTIONS = [
  { value: "off", label: "Tắt: không nhận CTV mới, không ghi nhận đơn" },
  { value: "pilot", label: "Thử: chỉ một số CTV đầu tiên" },
  { value: "on", label: "Mở: nhận CTV theo các nhóm được mở" },
];
const ALL_TIERS: readonly AffiliateTier[] = ["referrer", "ctv", "koc", "strategic"];

/** Điều kiện để mở chương trình (khớp lỗi policy_incomplete: quy tắc mặc định, điều khoản, kỳ thử, thuế). */
function useReadiness(s: AffiliateSettings) {
  const rules = useQuery({ queryKey: ctvKey("rules"), queryFn: () => unwrap(listAffiliateCommissionRules()) });
  const terms = useQuery({ queryKey: ctvKey("terms"), queryFn: () => unwrap(listAffiliateTerms()) });
  const runs = useQuery({ queryKey: ctvKey("runs"), queryFn: () => unwrap(listAffiliatePayoutRuns()) });
  const loaded = rules.isSuccess && terms.isSuccess && runs.isSuccess;
  const items = [
    {
      label: "Có quy tắc hoa hồng mặc định đã duyệt",
      ok: rules.data?.items.some((r) => r.scope === "default" && r.status === "approved") === true,
    },
    { label: "Có điều khoản đã phát hành", ok: terms.data?.currentId !== undefined },
    {
      label: "Đã xong một kỳ đối soát thử",
      ok: runs.data?.items.some((r) => r.kind === "trial" && r.status === "closed") === true,
    },
    { label: "Đã xác nhận chính sách thuế", ok: s.tax.confirmedAt !== undefined },
  ];
  return { loaded, items, missing: items.filter((i) => !i.ok).map((i) => i.label) };
}

function TaxConfirmDialog({ s, onClose }: { s: AffiliateSettings; onClose: () => void }) {
  const [note, setNote] = useState("");
  const act = useWriteAction((key, body: Parameters<typeof confirmAffiliateTaxPolicy>[0]["body"]) =>
    unwrap(confirmAffiliateTaxPolicy({ body, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title="Xác nhận chính sách thuế"
      submitLabel="Xác nhận"
      reason={needText(note, 10, "Ghi chú đã hỏi ai, ngày nào")}
      done="Đã xác nhận chính sách thuế"
      onClose={onClose}
      run={() => act.run({ version: s.version, note: note.trim() })}
    >
      <p>{`Thuế ${bpToPercent(s.tax.rateBp)}% khi tổng hoa hồng đạt từ ${vnd(s.tax.threshold)}. Chỉ xác nhận sau khi kế toán đã đồng ý.`}</p>
      <TextField label="Ghi chú" required multiline rows={2} value={note} onChange={setNote} />
    </ActionDialog>
  );
}

function SettingsForm({ saved }: { saved: AffiliateSettings }) {
  const perms = usePerms();
  const reload = useReloadCtv();
  const [s, setS] = useState(saved);
  const [rate, setRate] = useState(bpToPercent(saved.tax.rateBp));
  const [error, setError] = useState<unknown>(null);
  const [taxDlg, setTaxDlg] = useState(false);
  const ready = useReadiness(saved);
  const canEdit = perms.can("affiliate.settings.manage");
  const save = useWriteAction((key, body: AffiliateSettings) =>
    unwrap(updateAffiliateSettings({ body, headers: headers(key) })),
  );
  const set = <K extends keyof AffiliateSettings>(k: K, v: AffiliateSettings[K]) => {
    setS((o) => ({ ...o, [k]: v }));
  };
  const bp = percentToBp(rate);
  const taxChanged = bp !== saved.tax.rateBp || s.tax.threshold !== saved.tax.threshold;
  const dirty = JSON.stringify(s) !== JSON.stringify(saved) || taxChanged;
  const blocked = !canEdit ? "Cần quyền cài đặt chương trình" : bp === null ? "Tỷ lệ thuế chưa đúng" : undefined;
  const policyMissing = error instanceof ApiError && error.code === "policy_incomplete";

  const onSave = async () => {
    if (bp === null) return;
    setError(null);
    const r = await save.run({ ...s, tax: { ...s.tax, rateBp: bp } });
    if (r.ok) {
      toast("Đã lưu cài đặt");
      reload();
    } else setError(r.error);
  };
  const tiers = new Set(s.openTiers);

  return (
    <Stack gap="lg">
      <Card title="Chế độ chương trình">
        <RadioGroup
          legend="Chế độ"
          value={s.mode}
          onChange={(v) => {
            set("mode", pick(MODES, v, "off"));
          }}
          options={MODE_OPTIONS}
          disabled={!canEdit}
        />
        {s.mode !== "off" && ready.loaded && ready.missing.length > 0 && (
          <Notice tone="warn" title="Chưa đủ điều kiện để mở chương trình">
            <ul>
              {ready.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          </Notice>
        )}
        {policyMissing && (
          <Notice tone="err" title="Chưa mở được chương trình">
            {ready.missing.length === 0 ? errorMessage(error) : `Còn thiếu: ${ready.missing.join("; ")}.`}
          </Notice>
        )}
        <ul className="ctv-bars">
          {ready.items.map((i) => (
            <li key={i.label}>
              <StatusChip tone={ready.loaded && i.ok ? "success" : "off"}>
                {ready.loaded && i.ok ? "Đã có" : "Chưa có"}
              </StatusChip>{" "}
              {i.label}
            </li>
          ))}
        </ul>
        <MoneyField
          label="Số CTV tối đa giai đoạn thử"
          unit="CTV"
          value={s.pilotMaxActive}
          onChange={(v) => {
            set("pilotMaxActive", v ?? 0);
          }}
          disabled={!canEdit}
          hint={
            saved.activeCount === undefined ? undefined : `Hiện có ${String(saved.activeCount)} CTV đang hoạt động.`
          }
        />
        <div className="ctv-stack">
          <p className="bold">Nhóm được mở</p>
          <div className="ctv-row">
            {ALL_TIERS.map((t) => (
              <Checkbox
                key={t}
                label={TIER_LABEL[t]}
                checked={tiers.has(t)}
                disabled={!canEdit}
                onChange={(on) => {
                  set(
                    "openTiers",
                    ALL_TIERS.filter((x) => (x === t ? on : tiers.has(x))),
                  );
                }}
              />
            ))}
          </div>
        </div>
      </Card>

      <Card title="Ghi nhận đơn">
        <MoneyField
          label="Nhớ link bao nhiêu ngày"
          unit="ngày"
          min={1}
          max={365}
          value={s.windowDays}
          onChange={(v) => {
            set("windowDays", v ?? 1);
          }}
          disabled={!canEdit}
        />
        <Segmented
          label="Mô hình ghi nhận link"
          value={s.model}
          onChange={(v) => {
            set("model", v === "first_click" ? "first_click" : "last_click");
          }}
          options={[
            { value: "last_click", label: "Link cuối cùng" },
            { value: "first_click", label: "Link đầu tiên" },
          ]}
        />
        <Checkbox
          label="Mã nhập khi mua thắng link"
          checked={s.codeBeatsLink}
          disabled={!canEdit}
          onChange={(v) => {
            set("codeBeatsLink", v);
          }}
        />
        <Checkbox
          label="Cho nhân viên lên đơn hộ CTV"
          checked={s.proxyOrders}
          disabled={!canEdit}
          onChange={(v) => {
            set("proxyOrders", v);
          }}
        />
        <MoneyField
          label="Ngưỡng đơn dồn dập"
          unit="đơn"
          value={s.burstThreshold}
          onChange={(v) => {
            set("burstThreshold", v ?? 0);
          }}
          disabled={!canEdit}
          hint="Số đơn của một CTV trong thời gian ngắn thì giữ lại để xem."
        />
      </Card>

      <Card title="Duyệt và chi hoa hồng">
        <MoneyField
          label="Số ngày chờ duyệt sau khi giao"
          unit="ngày"
          value={s.approveWaitDays}
          onChange={(v) => {
            set("approveWaitDays", v ?? 0);
          }}
          disabled={!canEdit}
        />
        <Checkbox
          label="Cần COD đã về mới duyệt"
          checked={s.requireCodSettled}
          disabled={!canEdit}
          onChange={(v) => {
            set("requireCodSettled", v);
          }}
        />
        <MoneyField
          label="Ngưỡng chi"
          value={s.payoutThreshold}
          onChange={(v) => {
            set("payoutThreshold", v ?? 0);
          }}
          disabled={!canEdit}
          hint="Dưới ngưỡng thì dồn sang kỳ sau."
        />
        <Checkbox
          label="Duyệt hai người cho kỳ chi"
          checked={s.twoPersonPayout}
          disabled={!canEdit}
          onChange={(v) => {
            set("twoPersonPayout", v);
          }}
        />
        <Checkbox
          label="Duyệt hai người cho quy tắc hoa hồng"
          checked={s.twoPersonRules}
          disabled={!canEdit}
          onChange={(v) => {
            set("twoPersonRules", v);
          }}
        />
      </Card>

      <Card
        title="Thuế"
        actions={
          <Button
            size="sm"
            {...(!canEdit
              ? { disabledReason: "Cần quyền cài đặt chương trình" }
              : dirty
                ? { disabledReason: "Lưu cài đặt trước" }
                : {})}
            onClick={() => {
              setTaxDlg(true);
            }}
          >
            Xác nhận sau khi hỏi kế toán
          </Button>
        }
      >
        <div className="ctv-row">
          {saved.tax.confirmedAt === undefined ? (
            <StatusChip tone="attention">Chưa xác nhận</StatusChip>
          ) : (
            <StatusChip tone="success">{`Đã xác nhận ${day(saved.tax.confirmedAt)}`}</StatusChip>
          )}
        </div>
        {saved.taxNote !== undefined && saved.taxNote !== "" && (
          <p className="small muted">{`Ghi chú: ${saved.taxNote}`}</p>
        )}
        <TextField label="Tỷ lệ thuế" suffix="%" value={rate} onChange={setRate} disabled={!canEdit} hint="Ví dụ 10" />
        <MoneyField
          label="Ngưỡng tính thuế (tổng hoa hồng trong kỳ)"
          value={s.tax.threshold}
          onChange={(v) => {
            setS((o) => ({ ...o, tax: { ...o.tax, threshold: v ?? 0 } }));
          }}
          disabled={!canEdit}
        />
        {taxChanged && saved.tax.confirmedAt !== undefined && (
          <Notice tone="warn">Sửa thuế sẽ mất xác nhận. Cần hỏi kế toán và xác nhận lại.</Notice>
        )}
      </Card>

      {error !== null &&
        !policyMissing &&
        (isVersionConflict(error) ? (
          <Notice tone="warn" action={{ label: "Tải lại", onClick: reload }}>
            Dữ liệu đã thay đổi, tải lại
          </Notice>
        ) : (
          <Notice tone="err">{errorMessage(error)}</Notice>
        ))}
      {canEdit && (
        <SaveBar
          dirty={dirty}
          saving={save.pending}
          onSave={() => void onSave()}
          onDiscard={() => {
            setS(saved);
            setRate(bpToPercent(saved.tax.rateBp));
            setError(null);
          }}
          {...(blocked === undefined ? {} : { blockedReason: blocked })}
        />
      )}
      {taxDlg && (
        <TaxConfirmDialog
          s={saved}
          onClose={() => {
            setTaxDlg(false);
          }}
        />
      )}
    </Stack>
  );
}

// ---- Điều khoản ----

function TermsDialog({ onClose }: { onClose: () => void }) {
  const [version, setVersion] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const act = useWriteAction((key, b: Parameters<typeof createAffiliateTerms>[0]["body"]) =>
    unwrap(createAffiliateTerms({ body: b, headers: headers(key) })),
  );
  const reason = !/^\d{4}-\d{2}-\d{2}$/u.test(version.trim())
    ? "Phiên bản theo dạng ngày, ví dụ 2027-01-01"
    : title.trim() === ""
      ? "Nhập tiêu đề"
      : body.trim() === ""
        ? "Nhập nội dung"
        : undefined;
  return (
    <ActionDialog
      title="Soạn điều khoản (bản nháp)"
      submitLabel="Lưu nháp"
      reason={reason}
      done="Đã lưu bản nháp"
      onClose={onClose}
      run={() => act.run({ version: version.trim(), title: title.trim(), body })}
    >
      <TextField label="Phiên bản" required hint="Dạng ngày, ví dụ 2027-01-01" value={version} onChange={setVersion} />
      <TextField label="Tiêu đề" required value={title} onChange={setTitle} />
      <TextField label="Nội dung" required multiline rows={8} value={body} onChange={setBody} />
    </ActionDialog>
  );
}

function PublishDialog({ t, onClose }: { t: AffiliateTerms; onClose: () => void }) {
  const act = useWriteAction((key, b: { id: string }) =>
    unwrap(publishAffiliateTerms({ path: { id: b.id }, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title={`Phát hành điều khoản ${t.version}?`}
      submitLabel="Phát hành"
      done="Đã phát hành điều khoản"
      onClose={onClose}
      run={() => act.run({ id: t.id })}
    >
      <p>Bản đã phát hành không sửa được. CTV sẽ được hỏi chấp nhận lại bản mới.</p>
    </ActionDialog>
  );
}

function Terms({ canEdit }: { canEdit: boolean }) {
  const q = useQuery({ queryKey: ctvKey("terms"), queryFn: () => unwrap(listAffiliateTerms()) });
  const [dlg, setDlg] = useState<{ kind: "new" } | { kind: "publish" | "view"; t: AffiliateTerms } | null>(null);
  const cols: readonly DataColumn<AffiliateTerms>[] = [
    { key: "v", header: "Phiên bản", phone: "title", cell: (t) => <span className="num bold">{t.version}</span> },
    { key: "title", header: "Tiêu đề", grow: true, phone: "meta", cell: (t) => t.title },
    {
      key: "st",
      header: "Trạng thái",
      phone: "badge",
      cell: (t) =>
        !t.published ? (
          <StatusChip tone="new">Nháp</StatusChip>
        ) : t.id === q.data?.currentId ? (
          <StatusChip tone="success">Đang dùng</StatusChip>
        ) : (
          <StatusChip tone="off">Bản cũ</StatusChip>
        ),
    },
    { key: "d", header: "Phát hành", kind: "date", phone: "hide", cell: (t) => day(t.publishedAt) },
    {
      key: "act",
      header: "",
      phone: "hide",
      cell: (t) => (
        <div className="ctv-row">
          <Button
            size="sm"
            onClick={() => {
              setDlg({ kind: "view", t });
            }}
          >
            Xem
          </Button>
          {!t.published && canEdit && (
            <Button
              size="sm"
              variant="primary"
              onClick={() => {
                setDlg({ kind: "publish", t });
              }}
            >
              Phát hành
            </Button>
          )}
        </div>
      ),
    },
  ];
  return (
    <Card
      title="Điều khoản"
      actions={
        <Button
          size="sm"
          {...(canEdit ? {} : { disabledReason: "Cần quyền cài đặt chương trình" })}
          onClick={() => {
            setDlg({ kind: "new" });
          }}
        >
          Soạn bản mới
        </Button>
      }
    >
      <DataTable
        caption="Các phiên bản điều khoản"
        columns={cols}
        rows={q.data?.items}
        rowKey={(t) => t.id}
        loading={q.isPending}
        error={q.isError ? q.error : undefined}
        onRetry={() => void q.refetch()}
        empty={{ title: "Chưa có điều khoản nào" }}
      />
      {dlg?.kind === "new" && (
        <TermsDialog
          onClose={() => {
            setDlg(null);
          }}
        />
      )}
      {dlg?.kind === "publish" && (
        <PublishDialog
          t={dlg.t}
          onClose={() => {
            setDlg(null);
          }}
        />
      )}
      {dlg?.kind === "view" && (
        <Dialog
          open
          title={`${dlg.t.title} (${dlg.t.version})`}
          onClose={() => {
            setDlg(null);
          }}
          footer={
            <Button
              variant="primary"
              onClick={() => {
                setDlg(null);
              }}
            >
              Đóng
            </Button>
          }
        >
          <p className="ctv-pre">{dlg.t.body}</p>
        </Dialog>
      )}
    </Card>
  );
}

// ---- Đối soát ----

function UnlockDialog({ s, onClose }: { s: AffiliateSettings; onClose: () => void }) {
  const act = useWriteAction((key, body: Parameters<typeof unlockAffiliatePayouts>[0]["body"]) =>
    unwrap(unlockAffiliatePayouts({ body, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title="Mở khóa kỳ chi?"
      submitLabel="Mở khóa"
      danger
      done="Đã mở khóa kỳ chi"
      onClose={onClose}
      run={() => act.run({ version: s.version })}
    >
      <p>Chỉ mở khóa sau khi đã tìm ra và sửa nguyên nhân sổ lệch. Mở sớm thì tiền có thể chi sai.</p>
    </ActionDialog>
  );
}

const FINDING_COLUMNS: readonly DataColumn<AffiliateReconcileRun["findings"][number]>[] = [
  { key: "check", header: "Kiểm tra", phone: "title", cell: (f) => f.check },
  { key: "ref", header: "Đối tượng", phone: "meta", cell: (f) => <span className="num">{f.refId}</span> },
  { key: "got", header: "Sổ ghi", kind: "money", phone: "value", cell: (f) => vnd(f.got) },
  { key: "want", header: "Tính lại", kind: "money", phone: "hide", cell: (f) => vnd(f.want) },
];

function Reconcile({ s, canEdit }: { s: AffiliateSettings; canEdit: boolean }) {
  const q = useQuery({ queryKey: ctvKey("reconcile"), queryFn: () => unwrap(listAffiliateReconcileRuns()) });
  const reload = useReloadCtv();
  const [unlock, setUnlock] = useState(false);
  const act = useWriteAction((key) => unwrap(runAffiliateReconcile({ headers: headers(key) })));
  const [busy, setBusy] = useState(false);
  const last = q.data?.items[0];
  const bad = q.data?.items.find((r) => !r.ok);
  const run = async () => {
    setBusy(true);
    const r = await act.run({});
    setBusy(false);
    if (r.ok) {
      toast(r.data.ok ? "Sổ khớp" : "Sổ lệch, kỳ chi bị khóa", { tone: r.data.ok ? "ok" : "err" });
      reload();
    } else toast(errorMessage(r.error), { tone: "err" });
  };
  return (
    <Card
      title="Đối soát sổ"
      actions={
        <Button
          size="sm"
          loading={busy}
          loadingLabel="Đang đối soát…"
          {...(canEdit ? {} : { disabledReason: "Cần quyền cài đặt chương trình" })}
          onClick={() => void run()}
        >
          Đối soát ngay
        </Button>
      }
    >
      {q.data?.payoutsLocked === true && (
        <Notice
          tone="err"
          title="Kỳ chi đang khóa vì sổ lệch"
          action={
            canEdit
              ? {
                  label: "Mở khóa",
                  onClick: () => {
                    setUnlock(true);
                  },
                }
              : undefined
          }
        >
          Sửa nguyên nhân rồi đối soát lại, sau đó mới mở khóa.
        </Notice>
      )}
      <p>
        {q.isPending
          ? "Đang tải…"
          : last === undefined
            ? "Chưa đối soát lần nào."
            : `Lần gần nhất: ${shortTime(last.ranAt)} · ${last.ok ? "khớp" : `lệch ${String(last.findings.length)} chỗ`}`}
      </p>
      {bad !== undefined && bad.findings.length > 0 && (
        <DataTable
          caption="Chỗ lệch của lần đối soát gần nhất bị lệch"
          columns={FINDING_COLUMNS}
          rows={bad.findings}
          rowKey={(f) => `${f.check}-${f.refId}`}
        />
      )}
      {unlock && (
        <UnlockDialog
          s={s}
          onClose={() => {
            setUnlock(false);
          }}
        />
      )}
    </Card>
  );
}

export function SettingsPage() {
  const perms = usePerms();
  const q = useQuery({ queryKey: ctvKey("settings"), queryFn: () => unwrap(getAffiliateSettings()) });
  return (
    <Stack gap="lg">
      <PageHeader title="Cài đặt CTV" meta="Chế độ, quy tắc ghi nhận, chi trả, thuế và điều khoản của chương trình." />
      <CtvNav />
      <PageState query={q} label="Đang tải cài đặt" what="xem cài đặt CTV" skeleton={{ kind: "lines" }}>
        {(s) => (
          <Stack gap="lg">
            <SettingsForm key={s.version} saved={s} />
            <Terms canEdit={perms.can("affiliate.settings.manage")} />
            <Reconcile s={s} canEdit={perms.can("affiliate.settings.manage")} />
          </Stack>
        )}
      </PageState>
    </Stack>
  );
}
