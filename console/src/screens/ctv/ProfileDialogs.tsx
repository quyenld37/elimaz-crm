// Các hộp thao tác trên một CTV: xác thực, duyệt, đổi trạng thái, đổi mã, xóa dữ liệu cá nhân, sửa thông tin, điều chỉnh.
import { useState } from "react";
import {
  approveAffiliate,
  changeAffiliateCode,
  createAffiliateAdjustment,
  eraseAffiliatePersonalData,
  setAffiliateStatus,
  updateAffiliate,
  verifyAffiliateIdentity,
  type Affiliate,
  type AffiliateStatusRequest,
  type AffiliateTier,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { MoneyField, Segmented, Select, TextField, normalizePhone, phoneError } from "../../ui";
import { useContactFields } from "./ctvFields";
import { ActionDialog, needText } from "./ActionDialog";
import { TIER_OPTIONS, headers, pick, vnd } from "./ctvData";

const METHODS = ["in_person", "video_call", "vneid", "other"] as const;
const METHOD_OPTIONS = [
  { value: "in_person", label: "Gặp trực tiếp" },
  { value: "video_call", label: "Gọi video" },
  { value: "vneid", label: "Qua VNeID" },
  { value: "other", label: "Cách khác" },
];
const TIERS = TIER_OPTIONS.map((o) => o.value);

export function VerifyDialog({ a, onClose }: { a: Affiliate; onClose: () => void }) {
  const [method, setMethod] = useState<(typeof METHODS)[number]>("in_person");
  const [note, setNote] = useState("");
  const act = useWriteAction((key, body: Parameters<typeof verifyAffiliateIdentity>[0]["body"]) =>
    unwrap(verifyAffiliateIdentity({ path: { id: a.id }, body, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title="Xác thực danh tính"
      submitLabel="Đã xác thực"
      done="Đã ghi xác thực danh tính"
      onClose={onClose}
      run={() => act.run({ version: a.version, method, ...(note.trim() === "" ? {} : { note: note.trim() }) })}
    >
      <Select
        label="Cách xác thực"
        value={method}
        onChange={(v) => {
          setMethod(pick(METHODS, v, "other"));
        }}
        options={METHOD_OPTIONS}
      />
      <TextField label="Ghi chú" hint="Không ghi số giấy tờ." multiline rows={2} value={note} onChange={setNote} />
    </ActionDialog>
  );
}

export function ApproveDialog({ a, onClose }: { a: Affiliate; onClose: () => void }) {
  const [tier, setTier] = useState<AffiliateTier>(a.tier);
  const [code, setCode] = useState("");
  const act = useWriteAction((key, body: Parameters<typeof approveAffiliate>[0]["body"]) =>
    unwrap(approveAffiliate({ path: { id: a.id }, body, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title={`Duyệt ${a.fullName}`}
      submitLabel="Duyệt"
      done="Đã duyệt CTV"
      onClose={onClose}
      run={() =>
        act.run({ version: a.version, tier, ...(code.trim() === "" ? {} : { code: code.trim().toUpperCase() }) })
      }
    >
      <Select
        label="Nhóm"
        value={tier}
        onChange={(v) => {
          setTier(pick(TIERS, v, tier));
        }}
        options={TIER_OPTIONS}
      />
      <TextField
        label="Mã CTV (không bắt buộc)"
        hint="Để trống: hệ thống tự cấp mã."
        value={code}
        onChange={setCode}
        maxLength={20}
      />
    </ActionDialog>
  );
}

export type StatusKind = AffiliateStatusRequest["status"];
const STATUS_COPY: Record<
  StatusKind,
  { title: string; submit: string; done: string; needReason: boolean; danger: boolean }
> = {
  rejected: { title: "Từ chối đăng ký", submit: "Từ chối", done: "Đã từ chối", needReason: true, danger: true },
  suspended: { title: "Tạm dừng CTV", submit: "Tạm dừng", done: "Đã tạm dừng", needReason: true, danger: false },
  active: {
    title: "Kích hoạt lại CTV",
    submit: "Kích hoạt lại",
    done: "Đã kích hoạt lại",
    needReason: false,
    danger: false,
  },
  closed: { title: "Đóng CTV", submit: "Đóng CTV", done: "Đã đóng CTV", needReason: true, danger: true },
};

export function StatusDialog({ a, status, onClose }: { a: Affiliate; status: StatusKind; onClose: () => void }) {
  const copy = STATUS_COPY[status];
  const [reason, setReason] = useState("");
  const act = useWriteAction((key, body: AffiliateStatusRequest) =>
    unwrap(setAffiliateStatus({ path: { id: a.id }, body, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title={copy.title}
      submitLabel={copy.submit}
      danger={copy.danger}
      reason={copy.needReason ? needText(reason, 3, "Nhập lý do") : undefined}
      done={copy.done}
      onClose={onClose}
      run={() => act.run({ version: a.version, status, ...(reason.trim() === "" ? {} : { reason: reason.trim() }) })}
    >
      <TextField label="Lý do" required={copy.needReason} multiline rows={2} value={reason} onChange={setReason} />
    </ActionDialog>
  );
}

export function CodeDialog({ a, onClose }: { a: Affiliate; onClose: () => void }) {
  const [code, setCode] = useState("");
  const act = useWriteAction((key, body: Parameters<typeof changeAffiliateCode>[0]["body"]) =>
    unwrap(changeAffiliateCode({ path: { id: a.id }, body, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title="Đổi mã CTV"
      submitLabel="Đổi mã"
      done="Đã đổi mã"
      onClose={onClose}
      run={() => act.run({ version: a.version, ...(code.trim() === "" ? {} : { code: code.trim().toUpperCase() }) })}
    >
      <TextField
        label="Mã mới"
        hint={`Mã hiện tại: ${a.code ?? "chưa có"}. Để trống: hệ thống tự cấp. Link cũ theo mã cũ sẽ không còn tác dụng.`}
        value={code}
        onChange={setCode}
        maxLength={20}
      />
    </ActionDialog>
  );
}

export function EraseDialog({ a, onClose }: { a: Affiliate; onClose: () => void }) {
  const [typed, setTyped] = useState("");
  const want = a.code ?? a.fullName;
  const act = useWriteAction((key, body: Parameters<typeof eraseAffiliatePersonalData>[0]["body"]) =>
    unwrap(eraseAffiliatePersonalData({ path: { id: a.id }, body, headers: headers(key) })),
  );
  return (
    <ActionDialog
      title="Xóa dữ liệu cá nhân"
      submitLabel="Xóa dữ liệu"
      danger
      reason={typed.trim().toLowerCase() === want.toLowerCase() ? undefined : `Gõ "${want}" để xác nhận`}
      done="Đã xóa dữ liệu cá nhân"
      onClose={onClose}
      run={() => act.run({ version: a.version })}
    >
      <p>Xóa họ tên, SĐT, email và hồ sơ nhận tiền của CTV này. Sổ tiền giữ nguyên. Không khôi phục được.</p>
      <TextField label="Xác nhận" value={typed} onChange={setTyped} />
    </ActionDialog>
  );
}

export function EditDialog({ a, onClose }: { a: Affiliate; onClose: () => void }) {
  const { fullName, phone, email, fields } = useContactFields({
    fullName: a.fullName,
    phone: a.phone ?? "",
    email: a.email ?? "",
  });
  const [channels, setChannels] = useState(a.channels ?? "");
  const act = useWriteAction((key, body: Parameters<typeof updateAffiliate>[0]["body"]) =>
    unwrap(updateAffiliate({ path: { id: a.id }, body, headers: headers(key) })),
  );
  const pe = phoneError(normalizePhone(phone));
  return (
    <ActionDialog
      title="Sửa thông tin CTV"
      submitLabel="Lưu"
      reason={fullName.trim() === "" ? "Nhập họ tên" : phone.trim() === "" ? "Nhập số điện thoại" : pe}
      done="Đã lưu"
      onClose={onClose}
      run={() =>
        act.run({
          version: a.version,
          fullName: fullName.trim(),
          phone,
          tier: a.tier,
          ...(email.trim() === "" ? {} : { email: email.trim() }),
          ...(channels.trim() === "" ? {} : { channels: channels.trim() }),
        })
      }
    >
      {fields}
      <TextField label="Kênh (mỗi dòng một link)" multiline rows={3} value={channels} onChange={setChannels} />
    </ActionDialog>
  );
}

export function AdjustDialog({ a, onClose }: { a: Affiliate; onClose: () => void }) {
  const [sign, setSign] = useState<"plus" | "minus">("plus");
  const [amount, setAmount] = useState<number | null>(null);
  const [why, setWhy] = useState("");
  const act = useWriteAction((key, body: Parameters<typeof createAffiliateAdjustment>[0]["body"]) =>
    unwrap(createAffiliateAdjustment({ path: { id: a.id }, body, headers: headers(key) })),
  );
  const signed = amount === null ? 0 : sign === "minus" ? -amount : amount;
  return (
    <ActionDialog
      title="Điều chỉnh số dư được duyệt"
      submitLabel="Ghi điều chỉnh"
      reason={amount === null || amount === 0 ? "Nhập số tiền" : needText(why, 10, "Nhập lý do")}
      done="Đã ghi điều chỉnh"
      onClose={onClose}
      run={() => act.run({ amount: signed, reason: why.trim() })}
    >
      <Segmented
        label="Cộng hay trừ"
        value={sign}
        onChange={(v) => {
          setSign(v === "minus" ? "minus" : "plus");
        }}
        options={[
          { value: "plus", label: "Cộng thêm" },
          { value: "minus", label: "Trừ bớt" },
        ]}
      />
      <MoneyField label="Số tiền" required value={amount} onChange={setAmount} />
      {amount !== null && amount > 0 && (
        <p className="small muted">{`Ghi ${vnd(signed)} vào số dư được duyệt của ${a.code ?? a.fullName}.`}</p>
      )}
      <TextField
        label="Lý do"
        required
        hint="Ít nhất 10 ký tự. Được ghi vào sổ."
        multiline
        rows={2}
        value={why}
        onChange={setWhy}
      />
    </ActionDialog>
  );
}
