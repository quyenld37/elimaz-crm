// Khối "Hồ sơ nhận tiền" của một CTV: dạng che, nhập hồ sơ, duyệt hồ sơ, xem đầy đủ (ghi nhật ký, chỉ hiện trong hộp).
import { useState } from "react";
import {
  putAffiliatePayoutProfile,
  revealAffiliatePayoutProfile,
  verifyAffiliatePayoutProfile,
  type Affiliate,
  type FullPayoutProfile,
  type MaskedPayoutProfile,
} from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button, Checkbox, Dialog, InfoList, Notice, StatusChip, TextField } from "../../ui";
import { ActionDialog } from "./ActionDialog";
import { Card } from "./Card";
import { day, headers } from "./ctvData";

const last4 = (v: string) => (v === "" ? "—" : `•••• ${v}`);

function PutDialog({ a, onClose }: { a: Affiliate; onClose: () => void }) {
  const [f, setF] = useState({
    idNumber: "",
    taxCode: "",
    bankBin: "",
    bankName: "",
    bankAccount: "",
    accountHolder: "",
  });
  const [commit, setCommit] = useState(false);
  const set = (k: keyof typeof f) => (v: string) => {
    setF((o) => ({ ...o, [k]: v }));
  };
  const act = useWriteAction((key, body: Parameters<typeof putAffiliatePayoutProfile>[0]["body"]) =>
    unwrap(putAffiliatePayoutProfile({ path: { id: a.id }, body, headers: headers(key) })),
  );
  const missing =
    f.idNumber.trim() === ""
      ? "Nhập số CCCD"
      : f.bankBin.trim() === "" || f.bankName.trim() === ""
        ? "Nhập ngân hàng"
        : f.bankAccount.trim() === ""
          ? "Nhập số tài khoản"
          : f.accountHolder.trim() === ""
            ? "Nhập tên chủ tài khoản"
            : undefined;
  return (
    <ActionDialog
      title="Hồ sơ nhận tiền"
      submitLabel="Lưu hồ sơ"
      reason={missing}
      done="Đã lưu hồ sơ nhận tiền"
      onClose={onClose}
      run={() =>
        act.run({
          idNumber: f.idNumber.trim(),
          bankBin: f.bankBin.trim(),
          bankName: f.bankName.trim(),
          bankAccount: f.bankAccount.trim(),
          accountHolder: f.accountHolder.trim(),
          ...(f.taxCode.trim() === "" ? {} : { taxCode: f.taxCode.trim() }),
          taxCommitment: commit,
        })
      }
    >
      <TextField label="Số CCCD" required value={f.idNumber} onChange={set("idNumber")} autoComplete="off" />
      <TextField label="Mã số thuế cá nhân" value={f.taxCode} onChange={set("taxCode")} autoComplete="off" />
      <TextField label="Mã ngân hàng (BIN)" required hint="Ví dụ 970436" value={f.bankBin} onChange={set("bankBin")} />
      <TextField label="Tên ngân hàng" required value={f.bankName} onChange={set("bankName")} />
      <TextField label="Số tài khoản" required value={f.bankAccount} onChange={set("bankAccount")} autoComplete="off" />
      <TextField
        label="Tên chủ tài khoản"
        required
        hint="Nên trùng tên CTV."
        value={f.accountHolder}
        onChange={set("accountHolder")}
      />
      <Checkbox label="CTV đã cam kết thuế (mẫu 08/CK-TNCN)" checked={commit} onChange={setCommit} />
    </ActionDialog>
  );
}

function VerifyDialog({ a, p, onClose }: { a: Affiliate; p: MaskedPayoutProfile; onClose: () => void }) {
  const [why, setWhy] = useState("");
  const act = useWriteAction((key, body: Parameters<typeof verifyAffiliatePayoutProfile>[0]["body"]) =>
    unwrap(verifyAffiliatePayoutProfile({ path: { id: a.id }, body, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title="Duyệt hồ sơ nhận tiền"
      submitLabel="Duyệt hồ sơ"
      reason={!p.holderMatches && why.trim().length < 3 ? "Tên chủ tài khoản khác tên CTV, cần lý do" : undefined}
      done="Đã duyệt hồ sơ nhận tiền"
      onClose={onClose}
      run={() => act.run({ version: p.version, ...(why.trim() === "" ? {} : { reason: why.trim() }) })}
    >
      {!p.holderMatches && (
        <Notice tone="warn">{`Chủ tài khoản "${p.accountHolder}" khác tên CTV. Ghi lý do nếu vẫn duyệt.`}</Notice>
      )}
      <TextField label="Lý do" required={!p.holderMatches} multiline rows={2} value={why} onChange={setWhy} />
    </ActionDialog>
  );
}

/** Hộp xác nhận rồi hiện số đầy đủ; đóng hộp là mất (không giữ trong bộ nhớ truy vấn). */
function RevealDialog({ a, onClose }: { a: Affiliate; onClose: () => void }) {
  const [full, setFull] = useState<FullPayoutProfile | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    try {
      // Khóa mới mỗi lần xem: mỗi lần xem là một dòng nhật ký riêng.
      setFull(
        await unwrap(revealAffiliatePayoutProfile({ path: { id: a.id }, headers: headers(crypto.randomUUID()) })),
      );
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      title="Hồ sơ nhận tiền đầy đủ"
      onClose={onClose}
      busy={busy}
      footer={
        full === null ? (
          <>
            <Button onClick={onClose}>Hủy</Button>
            <Button variant="primary" loading={busy} loadingLabel="Đang mở…" onClick={() => void go()}>
              Xem đầy đủ
            </Button>
          </>
        ) : (
          <Button variant="primary" onClick={onClose}>
            Đóng
          </Button>
        )
      }
    >
      {full === null ? (
        <p>Thao tác được ghi nhật ký: ai xem, lúc nào. Chỉ xem khi cần chuyển tiền hay đối chiếu.</p>
      ) : (
        <InfoList
          items={[
            { label: "Số CCCD", value: <span className="ctv-secret">{full.idNumber}</span> },
            {
              label: "Mã số thuế",
              value: <span className="ctv-secret">{full.taxCode === "" ? "—" : full.taxCode}</span>,
            },
            { label: "Ngân hàng", value: full.bankName },
            { label: "Số tài khoản", value: <span className="ctv-secret">{full.bankAccount}</span> },
            { label: "Chủ tài khoản", value: full.accountHolder },
          ]}
        />
      )}
      {error !== null && <Notice tone="err">{errorMessage(error)}</Notice>}
    </Dialog>
  );
}

export function PayoutProfileCard({
  a,
  p,
  can,
}: {
  a: Affiliate;
  p: MaskedPayoutProfile;
  can: (perm: string) => boolean;
}) {
  const [dlg, setDlg] = useState<"put" | "verify" | "reveal" | null>(null);
  const close = () => {
    setDlg(null);
  };
  const manage = can("affiliate.manage");
  const approve = can("affiliate.payout.approve");
  const reveal = can("affiliate.payout_profile.read");
  return (
    <Card
      title="Hồ sơ nhận tiền"
      actions={
        <>
          {p.exists && (
            <Button
              size="sm"
              {...(reveal ? {} : { disabledReason: "Cần quyền xem hồ sơ nhận tiền" })}
              onClick={() => {
                setDlg("reveal");
              }}
            >
              Xem đầy đủ
            </Button>
          )}
          {p.exists && !p.verified && (
            <Button
              size="sm"
              {...(approve ? {} : { disabledReason: "Cần quyền duyệt chi" })}
              onClick={() => {
                setDlg("verify");
              }}
            >
              Duyệt hồ sơ
            </Button>
          )}
          <Button
            size="sm"
            {...(manage ? {} : { disabledReason: "Cần quyền quản lý CTV" })}
            onClick={() => {
              setDlg("put");
            }}
          >
            {p.exists ? "Nhập lại hồ sơ" : "Nhập hồ sơ"}
          </Button>
        </>
      }
    >
      {!p.exists ? (
        <p className="muted">Chưa có hồ sơ nhận tiền. Cần có hồ sơ đã duyệt mới chi được hoa hồng.</p>
      ) : (
        <>
          <div className="ctv-row">
            {p.verified ? (
              <StatusChip tone="success">{`Đã duyệt ${day(p.verifiedAt)}`}</StatusChip>
            ) : (
              <StatusChip tone="attention">Chờ duyệt</StatusChip>
            )}
            {!p.holderMatches && <StatusChip tone="danger">Tên chủ tài khoản khác tên CTV</StatusChip>}
            {p.taxCommitment && <StatusChip tone="current">Có cam kết thuế</StatusChip>}
          </div>
          <InfoList
            items={[
              { label: "Số CCCD", value: last4(p.idLast4) },
              { label: "Mã số thuế", value: last4(p.taxCodeLast4) },
              { label: "Ngân hàng", value: p.bankName },
              { label: "Số tài khoản", value: last4(p.bankLast4) },
              { label: "Chủ tài khoản", value: p.accountHolder },
            ]}
          />
        </>
      )}
      {dlg === "put" && <PutDialog a={a} onClose={close} />}
      {dlg === "verify" && <VerifyDialog a={a} p={p} onClose={close} />}
      {dlg === "reveal" && <RevealDialog a={a} onClose={close} />}
    </Card>
  );
}
