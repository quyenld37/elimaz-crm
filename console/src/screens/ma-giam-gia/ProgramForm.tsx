// Thêm, sửa coupon (plan docs/plan/khuyen-mai.md việc 2), popup trên danh sách. Một mã thì tạo mã lẻ, nhiều mã thì tạo
// một đợt; người dùng không phải biết khác biệt đó.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, Lock, Save, X } from "lucide-react";
import { toast } from "sonner";
import { ApiError } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  ErrorBlock,
  FullDialog,
  INPUT,
  LoadingLines,
  MoneyInput,
  Section,
  failToast,
  formatCount,
  isConflict,
  useLeaveGuard,
} from "../../shared/khung";
import { DateField } from "./DateField";
import { LockedField } from "./LockedField";
import { createProgram, getProgram, updateProgram, type ProgramDetail, type ProgramRef } from "./pendingApi";
import { PROGRAM_TOPIC, TEXT_CONFLICT, reloadPrograms } from "./programData";
import {
  EMPTY_FORM,
  MAX_CODES,
  MAX_QUANTITY,
  draftOf,
  editableFields,
  formErrors,
  parseCodes,
  previewLines,
  toPatch,
  toRequest,
  type FormDraft,
  type FormErrors,
  type FormField,
} from "./formRules";
import { codeText } from "./programRules";

/** Lưu xong thì làm gì, ba lựa chọn của Nhanh. */
const AFTER = [
  { key: "list", text: "Hiện danh sách chương trình" },
  { key: "codes", text: "Hiện danh sách coupon" },
  { key: "again", text: "Tiếp tục thêm" },
] as const;
type After = (typeof AFTER)[number]["key"];

interface Props {
  onClose: () => void;
  /** Mở popup xem của một chương trình. */
  onView: (p: ProgramRef) => void;
  /** Về danh sách, bỏ mọi bộ lọc. */
  onListed: () => void;
}

export function ProgramForm({ of, ...p }: Props & { of: ProgramRef | null }) {
  const leave = useLeaveGuard("Coupon");
  const busy = useRef(false);
  const close = () => {
    if (!busy.current) leave.guard(p.onClose);
  };
  const title = of === null ? "Thêm Coupon" : "Sửa Coupon";
  const inner: Inner = {
    ...p,
    onClose: close,
    report: (dirty, saving) => {
      leave.setDirty(dirty);
      busy.current = saving;
    },
  };
  return (
    <FullDialog title={title} text="Nhập điều kiện giảm giá rồi lưu" onClose={close}>
      <div className="flex shrink-0 items-center gap-4 border-b bg-background px-4 py-2.5 md:px-6">
        <h2 className="text-2xl font-bold tracking-tight max-md:text-base">{title}</h2>
        <Button variant="ghost" size="icon-lg" className="ml-auto" aria-label="Đóng" onClick={close}>
          <X />
        </Button>
      </div>
      {of === null ? <NewProgram {...inner} /> : <EditLoader of={of} {...inner} />}
      {leave.ask}
    </FullDialog>
  );
}

interface Inner extends Props {
  /** Báo cho khung: còn chữ chưa lưu, đang ghi. Gọi (false, false) trước khi tự đóng form. */
  report: (dirty: boolean, busy: boolean) => void;
}
function useReport({ report }: Inner, dirty: boolean, busy: boolean) {
  useEffect(() => {
    report(dirty, busy);
  });
}

const warnUnfinished = () => {
  toast.warning("Chưa lưu được coupon", { description: "Còn ô chưa đúng, xem chữ đỏ ở từng ô." });
};
const NO_ERRORS: FormErrors = {};

function NewProgram(p: Inner) {
  const qc = useQueryClient();
  const [d, setD] = useState<FormDraft>(EMPTY_FORM);
  const [after, setAfter] = useState<After>("list");
  const [tried, setTried] = useState(false);
  const write = useWriteAction(createProgram);
  // Lưu xong thì không nhận cú bấm nữa: đường link đổi chậm một nhịp, bấm lần hai sẽ tạo thêm một đợt.
  const taken = useRef(false);
  useReport(p, JSON.stringify(d) !== JSON.stringify(EMPTY_FORM), write.pending);

  const errors = formErrors(d);
  // Mã đã có trong hệ thống: chỉ đúng với danh sách mã đã gửi.
  const [sent, setSent] = useState("");
  const clash = takenCodes(write.error);
  const showClash = clash !== null && sent === d.codes;
  const shown = {
    ...(tried ? errors : NO_ERRORS),
    ...(showClash
      ? { codes: clash.length === 0 ? "Mã này đã có, nhập mã khác" : `Mã đã có: ${clash.join(", ")}` }
      : {}),
  };

  const save = async () => {
    if (taken.current) return;
    setTried(true);
    if (Object.keys(errors).length > 0) {
      warnUnfinished();
      return;
    }
    taken.current = true;
    setSent(d.codes);
    const r = await write.run(toRequest(d));
    if (!r.ok) {
      taken.current = false;
      failToast("Chưa tạo được coupon", r.error);
      return;
    }
    const made = r.data;
    p.report(false, false);
    reloadPrograms(qc);
    toast.success(`Đã tạo ${d.name.trim()}`, {
      ...(after === "codes"
        ? {}
        : {
            action: {
              label: "Xem",
              onClick: () => {
                p.onView(made);
              },
            },
          }),
    });
    if (after === "codes") p.onView(made);
    else if (after === "list") p.onListed();
    else {
      setD(EMPTY_FORM);
      setTried(false);
      write.reset();
      taken.current = false;
    }
  };

  return (
    <>
      <Body
        d={d}
        errors={shown}
        busy={write.pending}
        can={null}
        onChange={(patch) => {
          setD((x) => ({ ...x, ...patch }));
        }}
      />
      <Footer
        failed={write.error !== null && clash === null ? write.message : null}
        busy={write.pending}
        onCancel={p.onClose}
        onSave={() => void save()}
        extra={
          <Field orientation="horizontal" className="w-auto gap-2 max-md:w-full">
            <FieldLabel htmlFor="km-sau" className="shrink-0 font-normal text-muted-foreground">
              Lưu xong
            </FieldLabel>
            <Select
              value={after}
              disabled={write.pending}
              onValueChange={(v) => {
                setAfter(AFTER.find((a) => a.key === v)?.key ?? "list");
              }}
            >
              <SelectTrigger id="km-sau" className="w-60 data-[size=default]:h-11 max-md:flex-1">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AFTER.map((a) => (
                  <SelectItem key={a.key} value={a.key}>
                    {a.text}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        }
      />
    </>
  );
}

/** Các mã máy chủ báo đã có; null khi lỗi khác. */
function takenCodes(e: unknown): string[] | null {
  if (!(e instanceof ApiError) || e.code !== "code_taken") return null;
  const list = e.details.codes;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === "string") : [];
}

function EditLoader({ of, ...p }: Inner & { of: ProgramRef }) {
  const q = useQuery({
    queryKey: queryKey(PROGRAM_TOPIC, "detail", of.id),
    queryFn: () => getProgram(of),
    // Sửa trên bản mới nhất, không trên bản còn nhớ.
    refetchOnMount: "always",
  });
  /** Bản đang sửa: đổi khi người dùng bấm tải bản mới, không đổi giữa chừng lúc đang gõ. */
  const [base, setBase] = useState<ProgramDetail | null>(null);
  if (base === null && q.data !== undefined && q.isFetchedAfterMount) setBase(q.data);
  if (base !== null) {
    if (base.purpose !== "manual") {
      return <p className="p-6 text-muted-foreground">Chương trình này do website tạo và quản lý, không sửa ở đây.</p>;
    }
    return (
      <EditProgram
        key={base.version}
        old={base}
        {...p}
        onReload={async () => {
          const r = await q.refetch();
          if (r.data !== undefined) setBase(r.data);
        }}
      />
    );
  }
  if (q.isError) return <ErrorBlock error={q.error} what="coupon" onRetry={() => void q.refetch()} />;
  return (
    <div className="p-6">
      <LoadingLines n={6} />
    </div>
  );
}

function EditProgram({ old, onReload, ...p }: Inner & { old: ProgramDetail; onReload: () => Promise<void> }) {
  const qc = useQueryClient();
  const [d, setD] = useState<FormDraft>(() => draftOf(old));
  const [tried, setTried] = useState(false);
  const write = useWriteAction(updateProgram);
  const patch = toPatch(old, d);
  const same = JSON.stringify(d) === JSON.stringify(draftOf(old));
  useReport(p, !same, write.pending);
  const errors = formErrors(d, old);

  const save = async () => {
    setTried(true);
    if (Object.keys(errors).length > 0) {
      warnUnfinished();
      return;
    }
    if (Object.keys(patch).length > 0) {
      const r = await write.run({ kind: old.kind, id: old.id, version: old.version, patch });
      if (!r.ok) {
        failToast(`Chưa lưu được ${old.name}`, isConflict(r.error) ? "Chương trình vừa đổi ở chỗ khác" : r.error);
        return;
      }
      reloadPrograms(qc);
    }
    p.report(false, false);
    toast.success(`Đã lưu ${d.name.trim()}`);
    p.onClose();
  };

  return (
    <>
      <Body
        d={d}
        errors={tried ? errors : NO_ERRORS}
        busy={write.pending}
        can={editableFields(old)}
        old={old}
        onChange={(x) => {
          setD((now) => ({ ...now, ...x }));
        }}
      />
      <Footer
        failed={
          isConflict(write.error) ? TEXT_CONFLICT.replace("Đã tải bản mới, xem lại rồi bấm lại.", "") : write.message
        }
        action={
          isConflict(write.error) ? (
            <Button variant="outline" size="sm" onClick={() => void onReload()}>
              Bỏ phần đang sửa, tải bản mới
            </Button>
          ) : undefined
        }
        busy={write.pending}
        disabled={isConflict(write.error)}
        onCancel={p.onClose}
        onSave={() => void save()}
      />
    </>
  );
}

function Footer({
  failed,
  action,
  busy,
  disabled = false,
  extra,
  onCancel,
  onSave,
}: {
  failed: string | null;
  action?: ReactNode;
  busy: boolean;
  disabled?: boolean;
  extra?: ReactNode;
  onCancel: () => void;
  onSave: () => void;
}) {
  return (
    <footer className="shrink-0 border-t bg-background px-4 py-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] md:px-6">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-3">
        {failed !== null && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-st-red-bg px-3 py-2 text-st-red-fg"
          >
            {failed}
            {action}
          </div>
        )}
        <div className="flex items-center justify-end gap-3 max-md:flex-col max-md:items-stretch">
          {extra}
          <div className="flex gap-2 max-md:[&>*]:flex-1">
            <Button variant="outline" size="lg" className="h-11 px-4" disabled={busy} onClick={onCancel}>
              Hủy
            </Button>
            <Button size="lg" className="h-11 px-6 md:min-w-32" disabled={busy || disabled} onClick={onSave}>
              {busy ? <Spinner /> : <Save />} Lưu
            </Button>
          </div>
        </div>
      </div>
    </footer>
  );
}

function Labeled({
  id,
  label,
  error,
  hint,
  className,
  children,
}: {
  id?: string;
  label: string;
  error: string | undefined;
  hint?: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Field className={cn("gap-1.5", className)} data-invalid={error !== undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      {children}
      {error !== undefined ? (
        <FieldError>{error}</FieldError>
      ) : (
        hint !== undefined && <FieldDescription className="text-xs">{hint}</FieldDescription>
      )}
    </Field>
  );
}

function Body({
  d,
  errors: e,
  busy,
  can,
  old,
  onChange,
}: {
  d: FormDraft;
  errors: FormErrors;
  busy: boolean;
  /** Ô được sửa; null: đang thêm, ô nào cũng nhập được. */
  can: ReadonlySet<FormField> | null;
  old?: ProgramDetail;
  onChange: (patch: Partial<FormDraft>) => void;
}) {
  const off = (f: FormField) => busy || (can !== null && !can.has(f));
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid w-full max-w-5xl gap-4 p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_300px] lg:gap-6">
        <div className="flex min-w-0 flex-col gap-4 md:gap-6">
          {old?.lockedAfterUse === true && (
            <p className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg">
              <Lock className="mt-0.5 size-4 shrink-0" aria-hidden />
              Mã đã có người dùng: chỉ đổi được trạng thái, tên, ngày kết thúc và số lần sử dụng.
            </p>
          )}
          <Section title="Thông tin" className="grid gap-4 sm:grid-cols-2">
            <Labeled id="km-ten" label="Tên chương trình coupon *" error={e.name} className="sm:col-span-2">
              <Input
                id="km-ten"
                className={INPUT}
                autoComplete="off"
                maxLength={120}
                placeholder="VD: Tết 2027, giảm 50.000đ"
                disabled={off("name")}
                aria-invalid={e.name !== undefined}
                value={d.name}
                onChange={(x) => {
                  onChange({ name: x.target.value });
                }}
              />
            </Labeled>
            <Labeled id="km-tu" label="Từ ngày *" error={e.from}>
              <DateField
                id="km-tu"
                label="Từ ngày"
                disabled={off("from")}
                invalid={e.from !== undefined}
                value={d.from}
                onChange={(from) => {
                  onChange({ from });
                }}
              />
            </Labeled>
            <Labeled id="km-den" label="Đến ngày *" error={e.to} hint="Mã dùng được đến hết ngày này">
              <DateField
                id="km-den"
                label="Đến ngày"
                min={d.from}
                disabled={off("to")}
                invalid={e.to !== undefined}
                value={d.to}
                onChange={(to) => {
                  onChange({ to });
                }}
              />
            </Labeled>
            <Labeled id="km-tt" label="Trạng thái *" error={undefined}>
              <Select
                value={d.active ? "on" : "off"}
                disabled={off("active")}
                onValueChange={(v) => {
                  onChange({ active: v === "on" });
                }}
              >
                <SelectTrigger id="km-tt" className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="on">Hoạt động</SelectItem>
                  <SelectItem value="off">Không hoạt động</SelectItem>
                </SelectContent>
              </Select>
            </Labeled>
            <LockedField label="Cửa hàng" text="Tất cả cửa hàng" />
            <Labeled
              id="km-tu-tien"
              label="Giá trị đơn từ"
              error={e.minSubtotal}
              hint="Bỏ trống: đơn nào cũng dùng được"
            >
              <MoneyInput
                id="km-tu-tien"
                label="Giá trị đơn từ"
                placeholder={old?.lockedAfterUse === true ? "Mọi đơn" : "VD: 300.000"}
                disabled={off("minSubtotal")}
                invalid={e.minSubtotal !== undefined}
                value={d.minSubtotal}
                onChange={(minSubtotal) => {
                  onChange({ minSubtotal });
                }}
              />
            </Labeled>
            <LockedField label="Giá trị đơn đến" text="Không giới hạn" />
            <LockedField label="Áp dụng cho danh mục" text="Mọi danh mục" />
            <LockedField label="Sản phẩm thuộc nhiều danh mục" text="Áp dụng một lần" />
            <LockedField label="Cùng chương trình chiết khấu" text="Không áp dụng cùng" />
          </Section>
          <Section title="Coupon" className="flex flex-col gap-4">
            {old === undefined ? (
              <Tabs
                value={d.mode}
                onValueChange={(v) => {
                  onChange({ mode: v === "typed" ? "typed" : "random" });
                }}
              >
                <TabsList
                  aria-label="Cách tạo mã"
                  className="w-full max-sm:h-auto max-sm:flex-col group-data-horizontal/tabs:h-10 max-sm:group-data-horizontal/tabs:h-auto"
                >
                  <TabsTrigger value="random" disabled={busy} className="max-sm:min-h-11 max-sm:w-full">
                    Tạo mã ngẫu nhiên
                  </TabsTrigger>
                  <TabsTrigger value="typed" disabled={busy} className="max-sm:min-h-11 max-sm:w-full">
                    Tự nhập mã
                  </TabsTrigger>
                  <TabsTrigger value="excel" disabled className="max-sm:min-h-11 max-sm:w-full">
                    Nhập từ excel <Lock aria-label="Đang khóa" className="size-3.5" />
                  </TabsTrigger>
                </TabsList>
              </Tabs>
            ) : (
              <p className="rounded-lg bg-muted px-3 py-2">
                <span className="text-foreground-mid">Mã: </span>
                <span className="font-semibold break-all tabular-nums">{codeText(old)}</span>
                <span className="block text-xs text-foreground-mid">Mã đã tạo thì không đổi được</span>
              </p>
            )}
            {old === undefined && d.mode === "random" && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Labeled id="km-tien-to" label="Tiền tố" error={e.prefix} hint="Chữ đứng đầu mọi mã, không bắt buộc">
                  <Input
                    id="km-tien-to"
                    className={INPUT}
                    autoComplete="off"
                    maxLength={8}
                    placeholder="VD: TET"
                    disabled={busy}
                    aria-invalid={e.prefix !== undefined}
                    value={d.prefix}
                    onChange={(x) => {
                      onChange({ prefix: x.target.value.toUpperCase() });
                    }}
                  />
                </Labeled>
                <Labeled
                  id="km-so-luong"
                  label="Số lượng *"
                  error={e.quantity}
                  hint={`Số mã máy tự sinh, tối đa ${formatCount(MAX_QUANTITY)}`}
                >
                  <Input
                    id="km-so-luong"
                    className={INPUT}
                    inputMode="numeric"
                    autoComplete="off"
                    placeholder="VD: 100"
                    disabled={busy}
                    aria-invalid={e.quantity !== undefined}
                    value={d.quantity}
                    onChange={(x) => {
                      onChange({ quantity: x.target.value });
                    }}
                  />
                </Labeled>
                <LockedField label="Độ dài mã" text="8 ký tự" />
                <LockedField label="Hậu tố" text="Không có" />
              </div>
            )}
            {old === undefined && d.mode === "typed" && (
              <Labeled
                id="km-ma"
                label="Nhập mã *"
                error={e.codes}
                hint={`Mỗi mã một dòng, tối đa ${formatCount(MAX_CODES)} mã. Đang có ${formatCount(parseCodes(d.codes).codes.length)} mã.`}
              >
                <Textarea
                  id="km-ma"
                  rows={5}
                  className="max-h-60 min-h-28 uppercase placeholder:normal-case tabular-nums"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={"VD:\nPHUNU2010\nTET50"}
                  disabled={busy}
                  aria-invalid={e.codes !== undefined}
                  value={d.codes}
                  onChange={(x) => {
                    onChange({ codes: x.target.value.toUpperCase() });
                  }}
                />
              </Labeled>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Labeled id="km-kieu" label="Kiểu giảm giá *" error={undefined}>
                <Select
                  value={d.kind}
                  disabled={off("kind")}
                  onValueChange={(v) => {
                    // Số đang gõ thuộc kiểu cũ (50.000đ không thành 50.000%): bỏ đi để nhập lại.
                    onChange({ kind: v === "percent" ? "percent" : "fixed", value: "", maxDiscount: "" });
                  }}
                >
                  <SelectTrigger
                    id="km-kieu"
                    className="w-full data-[size=default]:h-9 max-md:data-[size=default]:h-11"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fixed">Tiền mặt</SelectItem>
                    <SelectItem value="percent">Chiết khấu %</SelectItem>
                  </SelectContent>
                </Select>
              </Labeled>
              <Labeled id="km-gia-tri" label="Giá trị coupon *" error={e.value}>
                {d.kind === "fixed" ? (
                  <MoneyInput
                    id="km-gia-tri"
                    label="Giá trị coupon"
                    placeholder="VD: 50.000"
                    disabled={off("value")}
                    invalid={e.value !== undefined}
                    value={d.value}
                    onChange={(value) => {
                      onChange({ value });
                    }}
                  />
                ) : (
                  <Input
                    id="km-gia-tri"
                    className={cn(INPUT, "text-right tabular-nums")}
                    inputMode="decimal"
                    autoComplete="off"
                    placeholder="VD: 10 (là 10%)"
                    disabled={off("value")}
                    aria-invalid={e.value !== undefined}
                    value={d.value}
                    onChange={(x) => {
                      onChange({ value: x.target.value });
                    }}
                  />
                )}
              </Labeled>
              {d.kind === "percent" && (
                <Labeled
                  id="km-toi-da"
                  label="Giá trị tối đa"
                  error={e.maxDiscount}
                  hint="Mỗi đơn giảm nhiều nhất chừng này"
                >
                  <MoneyInput
                    id="km-toi-da"
                    label="Giá trị tối đa"
                    placeholder="VD: 50.000"
                    disabled={off("maxDiscount")}
                    invalid={e.maxDiscount !== undefined}
                    value={d.maxDiscount}
                    onChange={(maxDiscount) => {
                      onChange({ maxDiscount });
                    }}
                  />
                </Labeled>
              )}
              <Labeled
                id="km-so-lan"
                label="Số lần sử dụng *"
                error={e.maxUses}
                hint="Mặc định mỗi mã chỉ dùng được 1 lần. Muốn một mã dùng cho nhiều đơn thì sửa số này."
              >
                <Input
                  id="km-so-lan"
                  className={cn(INPUT, "text-right tabular-nums")}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder={old?.maxUses === null ? "Không giới hạn" : "VD: 1"}
                  disabled={off("maxUses")}
                  aria-invalid={e.maxUses !== undefined}
                  value={d.maxUses}
                  onChange={(x) => {
                    onChange({ maxUses: x.target.value });
                  }}
                />
              </Labeled>
              <LockedField label="Mô tả" text="Ghi chú nội bộ" />
            </div>
          </Section>
        </div>
        <Preview d={d} />
      </div>
    </div>
  );
}

/** Câu tóm tắt đổi theo ô đang gõ, để soát lại trước khi lưu. */
function Preview({ d }: { d: FormDraft }) {
  const lines = previewLines(d);
  return (
    <Section title="Khách được giảm" outer="self-start lg:sticky lg:top-6" className="flex flex-col gap-2">
      <div aria-live="polite" className="flex flex-col gap-2">
        {lines.length === 0 ? (
          <p className="text-muted-foreground">Nhập giá trị coupon để xem ví dụ.</p>
        ) : (
          lines.map((t) => (
            <p key={t} className="flex gap-2 tabular-nums">
              <Check className="mt-0.5 size-4 shrink-0 text-st-green-fg" aria-hidden />
              {t}
            </p>
          ))
        )}
      </div>
      <p className="border-t pt-2 text-xs text-foreground-mid">
        Tính trên tiền hàng, không gồm phí giao. Đơn hủy thì mã được trả lại lượt.
      </p>
    </Section>
  );
}
