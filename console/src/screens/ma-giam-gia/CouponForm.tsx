// Ô điều khoản của mã (mockup ma-giam-gia.html trạng thái B, C, D) và hộp "Tạo mã". Ô % nhập theo %, gửi phần vạn;
// ô tiền theo đồng. Ô bị khóa (mã đã có lượt dùng, coupon_locked_after_use) hiện "· khóa" ở nhãn và không sửa được.
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { useNavigate } from "react-router";
import { createCoupon, type CreateCouponRequest } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button, Checkbox, Dialog, FieldShell, Segmented, TextField } from "../../ui";
import { RefusalBox } from "../staff/staffData";
import { headers, reloadCoupons } from "./couponData";
import { CHANNELS, CODE_PATTERN, EMPTY_TERMS, readTerms, type TermsDraft, type TermsErrors } from "./couponRules";
import "./ma-giam-gia.css";

const lockedLabel = (label: string, locked: boolean) => (locked ? `${label} · khóa` : label);

/** Ô ngày giờ theo giờ Việt Nam (datetime-local; ui/ chưa có ô ngày giờ): khung nhãn, gợi ý, lỗi của ui/. */
function DateTimeField(o: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  hint?: string | undefined;
  error?: string | undefined;
  disabled: boolean;
}) {
  const id = useId();
  return (
    <FieldShell id={id} label={o.label} hint={o.hint} error={o.error}>
      <div className={o.error === undefined ? "ui-inp" : "ui-inp ui-inp-bad"}>
        <input
          id={id}
          type="datetime-local"
          className="ui-ctl"
          aria-invalid={o.error === undefined ? undefined : true}
          disabled={o.disabled}
          value={o.value}
          onChange={(e) => {
            o.onChange(e.target.value);
          }}
        />
      </div>
    </FieldShell>
  );
}

/** Chân hộp tạo (Hủy + nút chính), dùng cho Tạo mã và Tạo đợt mã. */
export function CreateFooter(o: { onClose: () => void; onSubmit: () => void; busy: boolean; label: string }) {
  return (
    <>
      <Button disabled={o.busy} onClick={o.onClose}>
        Hủy
      </Button>
      <Button variant="primary" loading={o.busy} loadingLabel="Đang lưu…" onClick={o.onSubmit}>
        {o.label}
      </Button>
    </>
  );
}

/** Hàng "kiểu giảm, giảm, giảm tối đa, đơn tối thiểu" (tạo mã, đợt mã, chi tiết mã chưa dùng). */
export function discountRow(f: ReturnType<typeof termFields>) {
  return (
    <div className="grid-f">
      {f.kind}
      {f.value}
      {f.maxDiscount}
      {f.minSubtotal}
    </div>
  );
}

export interface TermFieldsProps {
  draft: TermsDraft;
  set: (p: Partial<TermsDraft>) => void;
  errors: TermsErrors;
  /** Mã đã có lượt dùng: mọi ô trừ hạn cuối, tổng lượt bị khóa. */
  locked?: boolean;
  /** Không có quyền sửa: mọi ô chỉ xem. */
  readOnly?: boolean;
}

/** Từng ô điều khoản, để mỗi màn tự xếp (tạo mã, đợt mã, chi tiết mã đã dùng). */
export function termFields({ draft, set, errors, locked = false, readOnly = false }: TermFieldsProps) {
  const lockedOff = locked || readOnly;
  const text = (
    key: keyof TermsDraft,
    label: string,
    o: { hint?: string; isLocked?: boolean; datetime?: boolean } = {},
  ) => {
    const v = draft[key];
    const shown = lockedLabel(label, o.isLocked === true && locked);
    const props = {
      label: shown,
      ...(o.hint === undefined ? {} : { hint: o.hint }),
      ...(errors[key] === undefined ? {} : { error: errors[key] }),
      disabled: o.isLocked === true ? lockedOff : readOnly,
      value: typeof v === "string" ? v : "",
      onChange: (x: string) => {
        set({ [key]: x });
      },
    };
    return o.datetime === true ? <DateTimeField key={key} {...props} /> : <TextField key={key} {...props} />;
  };
  return {
    kind: (
      <Segmented
        label={lockedLabel("Kiểu giảm", locked)}
        value={draft.kind}
        onChange={(k) => {
          if (k === "percent" || k === "fixed") set({ kind: k, value: "" });
        }}
        options={[
          { value: "percent", label: "Phần trăm", disabled: lockedOff },
          { value: "fixed", label: "Số tiền", disabled: lockedOff },
        ]}
      />
    ),
    value:
      draft.kind === "percent"
        ? text("value", "Giảm (%)", { hint: "0,01–100%, làm tròn xuống tới đồng", isLocked: true })
        : text("value", "Giảm (đồng)", { isLocked: true }),
    maxDiscount: draft.kind === "percent" ? text("maxDiscount", "Giảm tối đa (đồng)", { isLocked: true }) : null,
    minSubtotal: text("minSubtotal", "Đơn tối thiểu (đồng)", {
      hint: "Tính sau giảm dòng và giảm tay cấp đơn",
      isLocked: true,
    }),
    from: text("from", "Từ", { datetime: true, isLocked: true, hint: "Giờ Việt Nam" }),
    to: text("to", "Đến", { datetime: true, hint: "Giờ Việt Nam" }),
    maxUses: (label: string, hint?: string) => text("maxUses", label, hint === undefined ? {} : { hint }),
    perCustomer: text("perCustomer", "Lượt mỗi khách", { isLocked: true, hint: "Để trống: không giới hạn" }),
    channels: (
      <div className="field" role="group" aria-label={lockedLabel("Kênh", locked)}>
        <span>{lockedLabel("Kênh", locked)}</span>
        <div className="row">
          {CHANNELS.map((c) => (
            <Checkbox
              key={c.key}
              label={c.label}
              disabled={lockedOff}
              checked={draft.channels.includes(c.key)}
              onChange={(on) => {
                set({
                  channels: on
                    ? CHANNELS.map((x) => x.key).filter((k) => k === c.key || draft.channels.includes(k))
                    : draft.channels.filter((k) => k !== c.key),
                });
              }}
            />
          ))}
        </div>
        <span className="ui-hint">Không chọn kênh nào = mọi kênh</span>
      </div>
    ),
    release: (
      <Checkbox
        label={lockedLabel("Trả lại lượt khi đơn bị hủy trước khi giao", locked)}
        disabled={lockedOff}
        checked={draft.releaseOnCancel}
        onChange={(on) => {
          set({ releaseOnCancel: on });
        }}
      />
    ),
  };
}

export const MAX_NAME = 120;
export const TEXT_NEED_NAME = "Điền tên mã cho nhân viên";
const TEXT_BAD_CODE = "Chữ, số, dấu -; 3–32 ký tự";

/** Hộp "Tạo mã" (trạng thái B): mã để trống thì máy chủ sinh; trùng → 409 code_taken báo theo mã đã nhập. */
export function CreateCouponDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<TermsDraft>(EMPTY_TERMS);
  const [errors, setErrors] = useState<TermsErrors & { code?: string; name?: string }>({});
  const [sentCode, setSentCode] = useState("");
  const create = useWriteAction((key, body: CreateCouponRequest) =>
    unwrap(createCoupon({ body, headers: headers(key) })),
  );
  const set = (p: Partial<TermsDraft>) => {
    setDraft((d) => ({ ...d, ...p }));
  };
  const f = termFields({ draft, set, errors });

  const save = async () => {
    const r = readTerms(draft);
    const c = code.trim();
    const e = { ...r.errors };
    const extra: { code?: string; name?: string } = {};
    if (c !== "" && !CODE_PATTERN.test(c)) extra.code = TEXT_BAD_CODE;
    if (name.trim() === "") extra.name = TEXT_NEED_NAME;
    setErrors({ ...e, ...extra });
    if (r.terms === null || Object.keys(extra).length > 0) return;
    setSentCode(c);
    const res = await create.run({ ...(c === "" ? {} : { code: c }), name: name.trim(), ...r.terms });
    if (!res.ok) return;
    reloadCoupons(qc);
    void navigate(`/ma-giam-gia/${res.data.id}`);
  };
  const taken = create.error instanceof ApiError && create.error.code === "code_taken";

  return (
    <Dialog
      open
      title="Tạo mã"
      busy={create.pending}
      dirty={code !== "" || name !== "" || JSON.stringify(draft) !== JSON.stringify(EMPTY_TERMS)}
      onClose={onClose}
      footer={
        <CreateFooter
          onClose={onClose}
          busy={create.pending}
          label="Tạo mã"
          onSubmit={() => {
            void save();
          }}
        />
      }
    >
      <div className="stack">
        <div className="grid-f">
          <TextField
            label="Mã"
            hint="Chữ, số, dấu -; 3–32 ký tự; không phân biệt hoa thường"
            error={errors.code}
            maxLength={32}
            placeholder="Để trống để tự sinh 8 ký tự"
            value={code}
            onChange={setCode}
          />
          <TextField
            label="Tên (cho nhân viên)"
            error={errors.name}
            maxLength={MAX_NAME}
            value={name}
            onChange={setName}
          />
        </div>
        {discountRow(f)}
        <div className="grid-f">
          {f.from}
          {f.to}
          {f.maxUses("Tổng lượt (để trống: không giới hạn)")}
          {f.perCustomer}
        </div>
        {f.channels}
        {f.release}
        {taken ? (
          <div className="box box-err" role="alert">
            <b>{`Mã ${sentCode} đã có.`}</b> Chọn mã khác hoặc để trống để tự sinh.
          </div>
        ) : (
          create.error !== null && <RefusalBox error={create.error} message={create.message} />
        )}
      </div>
    </Dialog>
  );
}
