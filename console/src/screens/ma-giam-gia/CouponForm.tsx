// Ô điều khoản của mã (mockup ma-giam-gia.html trạng thái B, C, D); trang "Tạo mã" ở CreatePages.tsx. Ô % nhập theo %, gửi phần vạn;
// ô tiền theo đồng. Ô bị khóa (mã đã có lượt dùng, coupon_locked_after_use) hiện "· khóa" ở nhãn và không sửa được.
import { Checkbox, DateTimeField, HINT, LBL, Segmented, TextField } from "../../ui";
import { CHANNELS, type TermsDraft, type TermsErrors } from "./couponRules";
import "./ma-giam-gia.css";

const lockedLabel = (label: string, locked: boolean) => (locked ? `${label} · khóa` : label);

/** Hàng "kiểu giảm, giảm, giảm tối đa, đơn tối thiểu" (tạo mã, đợt mã, chi tiết mã chưa dùng). */
export function discountRow(f: ReturnType<typeof termFields>) {
  return (
    <div className="c-row">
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
    o: { hint?: string; isLocked?: boolean; datetime?: boolean; placeholder?: string } = {},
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
    return o.datetime === true ? (
      <DateTimeField key={key} {...props} />
    ) : (
      <TextField key={key} {...props} {...(o.placeholder === undefined ? {} : { placeholder: o.placeholder })} />
    );
  };
  return {
    // Nhãn hiện trên nút chọn như các ô cùng hàng (Segmented của ui/ chưa có nhãn hiện); nhóm đã có aria-label nên
    // chữ nhãn ẩn khỏi trình đọc màn hình để không đọc hai lần.
    kind: (
      <div className="c-fld c-kind">
        <span className={LBL} aria-hidden="true">
          {lockedLabel("Kiểu giảm", locked)}
        </span>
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
      </div>
    ),
    value:
      draft.kind === "percent"
        ? text("value", "Giảm (%)", {
            hint: "0,01–100%, làm tròn xuống tới đồng",
            isLocked: true,
            placeholder: "Ví dụ: 10",
          })
        : text("value", "Giảm (đồng)", { isLocked: true, placeholder: "Ví dụ: 50.000" }),
    maxDiscount:
      draft.kind === "percent"
        ? text("maxDiscount", "Giảm tối đa (đồng)", { isLocked: true, placeholder: "Ví dụ: 100.000" })
        : null,
    minSubtotal: text("minSubtotal", "Đơn tối thiểu (đồng)", {
      hint: "Tính sau giảm dòng và giảm tay cấp đơn",
      isLocked: true,
      placeholder: "Ví dụ: 300.000",
    }),
    from: text("from", "Từ", { datetime: true, isLocked: true, hint: "Giờ Việt Nam" }),
    to: text("to", "Đến", { datetime: true, hint: "Giờ Việt Nam" }),
    maxUses: (label: string, hint?: string) =>
      text("maxUses", label, { placeholder: "Ví dụ: 100", ...(hint === undefined ? {} : { hint }) }),
    perCustomer: text("perCustomer", "Lượt mỗi khách", {
      isLocked: true,
      hint: "Để trống: không giới hạn",
      placeholder: "Ví dụ: 1",
    }),
    channels: (
      <div className="c-fld" role="group" aria-label={lockedLabel("Kênh", locked)}>
        <span className={LBL} aria-hidden="true">
          {lockedLabel("Kênh", locked)}
        </span>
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
        <span className={HINT}>Không chọn kênh nào = mọi kênh</span>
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
