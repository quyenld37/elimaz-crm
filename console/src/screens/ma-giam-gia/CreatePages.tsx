// Trang "Tạo mã" và "Tạo đợt mã" (ux-2911 W2, HV24): trang riêng có thanh Lưu dính đáy thay cho hộp dài cuộn trong hộp,
// cột phải "Khách sẽ thấy" đọc lại điều kiện từ ô đang nhập (không gọi máy chủ). Rời trang khi đã gõ thì hỏi bỏ thay đổi.
// Tạo mã xong mở chi tiết mã mới; tạo đợt xong về danh sách kèm thân đã gửi (danh sách gửi và hiện thẻ tiến độ).
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { createCoupon, type CreateCouponBatchRequest, type CreateCouponRequest } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import {
  Button,
  ForbiddenState,
  InfoList,
  LoadingState,
  Notice,
  PageHeader,
  SaveBar,
  Stack,
  TextField,
  useUnsavedGuard,
  type InfoItem,
  Card,
} from "../../ui";
import { RefusalBox } from "../staff/staffData";
import { handOffBatch, headers, reloadCoupons, usePerms } from "./couponData";
import { MAX_NAME, TEXT_NEED_NAME, discountRow, termFields } from "./CouponForm";
import {
  CODE_PATTERN,
  EMPTY_TERMS,
  MAX_BATCH,
  PREFIX_PATTERN,
  cleanPrefix,
  draftCondition,
  draftDiscount,
  readTerms,
  type TermsDraft,
  type TermsErrors,
} from "./couponRules";
import "../don/don.css";
import "./ma-giam-gia.css";

const LIST = "/ma-giam-gia";
const NUM = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 0 });
const TEXT_BAD_CODE = "Chữ, số, dấu -; 3–32 ký tự";

/** "00:00 01/12" từ ô datetime-local "2026-12-01T00:00"; ô trống hay sai → "—". */
function shortLocal(s: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})T(\d{2}:\d{2})$/.exec(s);
  return m === null ? "—" : `${m[3] ?? ""} ${m[2] ?? ""}/${m[1] ?? ""}`;
}

/** Khung "Khách sẽ thấy": chép từ ô bên trái, không gọi máy chủ; nhãn và giá trị thẳng hàng (InfoList). */
function Preview({ head, title, draft }: { head: string; title: string; draft: TermsDraft }) {
  const items: InfoItem[] = [
    { label: head, value: title },
    { label: "Giảm", value: draftDiscount(draft) },
    { label: "Điều kiện", value: draftCondition(draft) },
    {
      label: "Thời gian",
      value: draft.from === "" && draft.to === "" ? "" : `${shortLocal(draft.from)} → ${shortLocal(draft.to)}`,
    },
    { label: "Lượt", value: draft.maxUses.trim() === "" ? "Không giới hạn" : `${draft.maxUses.trim()} lượt` },
  ];
  return (
    <aside className="card c-preview" role="region" aria-label="Khách sẽ thấy">
      <h2>Khách sẽ thấy</h2>
      <InfoList items={items} />
      <p className="small muted">Tóm tắt chép từ ô bên trái, không gọi máy chủ.</p>
    </aside>
  );
}

interface ShellProps {
  title: string;
  dirty: boolean;
  saving: boolean;
  saveLabel: string;
  onSave: () => void;
  form: ReactNode;
  side: ReactNode;
}

/** Khung chung của hai trang: tiêu đề, quyền, cột form + cột xem, thanh Lưu dính đáy, hỏi khi rời trang. */
function CreateShell(o: ShellProps) {
  const perms = usePerms();
  useUnsavedGuard(o.dirty);
  if (!perms.loaded) return <LoadingState active label="Đang kiểm quyền" kind="lines" />;
  if (!perms.can("promotion.manage")) {
    return <ForbiddenState what="tạo mã giảm giá" permissionName="Quản lý khuyến mãi" />;
  }
  return (
    <Stack gap="lg">
      <PageHeader
        title={o.title}
        crumbs={[{ label: "Khuyến mãi" }, { label: "Mã giảm giá", to: LIST }, { label: o.title }]}
      />
      <div className="cols">
        <Card className="c-form">{o.form}</Card>
        {o.side}
      </div>
      <SaveBar
        dirty={o.dirty}
        saving={o.saving}
        saveLabel={o.saveLabel}
        onSave={o.onSave}
        extra={
          <Button disabled={o.saving} to={LIST}>
            Hủy
          </Button>
        }
      />
    </Stack>
  );
}

/** Trang "Tạo mã": mã để trống thì máy chủ sinh; trùng → 409 code_taken báo theo mã đã nhập. */
export function CreateCouponPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [draft, setDraft] = useState<TermsDraft>(EMPTY_TERMS);
  const [errors, setErrors] = useState<TermsErrors & { code?: string; name?: string }>({});
  const [sentCode, setSentCode] = useState("");
  const [createdId, setCreatedId] = useState<string | null>(null);
  const create = useWriteAction((key, body: CreateCouponRequest) =>
    unwrap(createCoupon({ body, headers: headers(key) })),
  );
  const f = termFields({
    draft,
    set: (p) => {
      setDraft((d) => ({ ...d, ...p }));
    },
    errors,
  });
  const dirty = code !== "" || name !== "" || JSON.stringify(draft) !== JSON.stringify(EMPTY_TERMS);

  // Mở chi tiết sau khi đã bỏ cờ "chưa lưu" (điều hướng cùng lượt với setState sẽ bị chính hộp hỏi chặn).
  useEffect(() => {
    if (createdId !== null) void navigate(`${LIST}?ma=${createdId}`);
  }, [createdId, navigate]);

  const save = async () => {
    const r = readTerms(draft);
    const c = code.trim();
    const extra: { code?: string; name?: string } = {};
    if (c !== "" && !CODE_PATTERN.test(c)) extra.code = TEXT_BAD_CODE;
    if (name.trim() === "") extra.name = TEXT_NEED_NAME;
    setErrors({ ...r.errors, ...extra });
    if (r.terms === null || Object.keys(extra).length > 0) return;
    setSentCode(c);
    const res = await create.run({ ...(c === "" ? {} : { code: c }), name: name.trim(), ...r.terms });
    if (!res.ok) return;
    reloadCoupons(qc);
    setCreatedId(res.data.id);
  };
  const taken = create.error instanceof ApiError && create.error.code === "code_taken";

  return (
    <CreateShell
      title="Tạo mã chung"
      dirty={dirty && createdId === null}
      saving={create.pending}
      saveLabel="Tạo mã chung"
      onSave={() => {
        void save();
      }}
      side={<Preview head="Mã" title={code.trim().toUpperCase()} draft={draft} />}
      form={
        <>
          {taken ? (
            <Notice tone="err" title={`Mã ${sentCode} đã có.`}>
              Chọn mã khác hoặc để trống để tự sinh.
            </Notice>
          ) : (
            create.error !== null && <RefusalBox error={create.error} message={create.message} />
          )}
          <section className="c-sec">
            <h2>Mã</h2>
            <div className="c-row">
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
                placeholder="VD: Mùa thu cho khách quay lại mua lần hai"
                value={name}
                onChange={setName}
              />
            </div>
          </section>
          <section className="c-sec">
            <h2>Giảm bao nhiêu</h2>
            {discountRow(f)}
          </section>
          <section className="c-sec">
            <h2>Khi nào, bao nhiêu lượt, kênh nào</h2>
            <div className="c-row">
              {f.from}
              {f.to}
              {f.maxUses("Tổng lượt", "Để trống: không giới hạn")}
              {f.perCustomer}
            </div>
            {f.channels}
            {f.release}
          </section>
        </>
      }
    />
  );
}

type BatchErrors = TermsErrors & { name?: string; prefix?: string; quantity?: string };

/** Trang "Tạo đợt mã": kiểm ô rồi về danh sách kèm thân gửi; thẻ tiến độ của danh sách gửi và theo dõi. */
export function CreateBatchPage() {
  const navigate = useNavigate();
  const [name, setName] = useState("");
  const [prefix, setPrefix] = useState("");
  const [quantity, setQuantity] = useState("");
  const [draft, setDraft] = useState<TermsDraft>(EMPTY_TERMS);
  const [errors, setErrors] = useState<BatchErrors>({});
  const [sent, setSent] = useState<CreateCouponBatchRequest | null>(null);
  const f = termFields({
    draft,
    set: (p) => {
      setDraft((d) => ({ ...d, ...p }));
    },
    errors,
  });
  const qty = /^\d{1,7}$/.test(quantity.trim()) ? Number(quantity.trim()) : null;
  const dirty =
    name !== "" || prefix !== "" || quantity !== "" || JSON.stringify(draft) !== JSON.stringify(EMPTY_TERMS);

  useEffect(() => {
    if (sent === null) return;
    handOffBatch(sent);
    void navigate(LIST);
  }, [sent, navigate]);

  const submit = () => {
    const r = readTerms(draft);
    const e: BatchErrors = { ...r.errors };
    const p = cleanPrefix(prefix);
    if (name.trim() === "") e.name = "Điền tên đợt";
    if (!PREFIX_PATTERN.test(p)) e.prefix = "Chữ in hoa và số, tối đa 8 ký tự";
    if (qty === null || qty < 1 || qty > MAX_BATCH) e.quantity = "Từ 1 đến 100.000 mã";
    setErrors(e);
    if (r.terms === null || qty === null || Object.keys(e).length > 0) return;
    // Mẫu của đợt (CouponTemplate) không có tổng lượt, trả lượt: mỗi mã dùng một lần.
    const t = r.terms;
    setSent({
      name: name.trim(),
      prefix: p,
      quantity: qty,
      template: {
        name: name.trim(),
        discountKind: t.discountKind,
        value: t.value,
        ...(t.maxDiscount === undefined ? {} : { maxDiscount: t.maxDiscount }),
        minSubtotal: t.minSubtotal,
        channels: t.channels,
        validFrom: t.validFrom,
        validTo: t.validTo,
      },
    });
  };

  return (
    <CreateShell
      title="Tạo mã riêng hàng loạt"
      dirty={dirty && sent === null}
      saving={false}
      saveLabel={qty === null ? "Tạo mã" : `Tạo ${NUM.format(qty)} mã`}
      onSave={submit}
      side={<Preview head="Đợt" title={name.trim()} draft={draft} />}
      form={
        <>
          <section className="c-sec">
            <h2>Đợt</h2>
            <TextField
              label="Tên đợt"
              error={errors.name}
              maxLength={MAX_NAME}
              placeholder="VD: Sinh nhật tháng 12"
              value={name}
              onChange={setName}
            />
            <div className="c-row">
              <TextField
                label="Tiền tố"
                hint="Chữ in hoa và số, tối đa 8; mã có dạng SN-7KQ2M9XA"
                error={errors.prefix}
                maxLength={12}
                placeholder="VD: SN"
                value={prefix}
                onChange={setPrefix}
              />
              <TextField
                label="Số mã"
                hint="1–100.000; mỗi mã dùng một lần"
                error={errors.quantity}
                placeholder="VD: 2.000"
                value={quantity}
                onChange={setQuantity}
              />
            </div>
          </section>
          <section className="c-sec">
            <h2>Giảm bao nhiêu</h2>
            <p className="small muted">Điều khoản dưới đây áp cho mọi mã của đợt.</p>
            {discountRow(f)}
          </section>
          <section className="c-sec">
            <h2>Khi nào, kênh nào</h2>
            <div className="c-row">
              {f.from}
              {f.to}
            </div>
            {f.channels}
          </section>
        </>
      }
    />
  );
}
