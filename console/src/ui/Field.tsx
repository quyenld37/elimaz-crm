// Khung chung của mọi ô nhập (Task 567, mockup bộ component mục 2): nhãn ở trên, dấu * bắt buộc, gợi ý hoặc lỗi dưới
// ô. HV26: lỗi tại chỗ chỉ hiện sau khi rời ô (không báo lúc đang gõ); lỗi từ máy chủ (`error`) hiện ngay.
import { Label } from "@/components/ui/label";
import { Popover } from "radix-ui";
import { useId, useState, type ReactNode } from "react";
import { InputGroup } from "@/components/ui/input-group";
import { cn } from "./cn";
import { ERR, FLD, HINT, LBL, inpBox } from "./fieldStyles";
import { useFormSubmitted } from "./Form";

export interface FieldShellProps {
  id: string;
  label: string;
  required?: boolean;
  hint?: string;
  error?: string;
  /** id của dòng gợi ý/lỗi, để ô gắn aria-describedby. */
  describedBy?: string;
  /** Ẩn nhãn hiện trên màn (vẫn đọc được bằng trình đọc màn hình): ô trên thanh lọc, nơi ô tự rõ nghĩa (ux-0312). */
  hideLabel?: boolean;
  children: ReactNode;
}

/** id cho dòng chú thích dưới ô: lỗi thay gợi ý khi có lỗi. */
export function useFieldIds(): { id: string; noteId: string } {
  const id = useId();
  return { id, noteId: `${id}-note` };
}

export function FieldShell({ id, label, required, hint, error, describedBy, hideLabel, children }: FieldShellProps) {
  return (
    <div className={FLD}>
      <Label htmlFor={id} className={cn(LBL, "block", hideLabel === true && "sr-only")}>
        {label}
        {required === true && (
          <span className="ui-req ml-0.5 text-buy" aria-hidden="true">
            *
          </span>
        )}
      </Label>
      {children}
      {error !== undefined ? (
        <div className={ERR} id={describedBy}>
          {error}
        </div>
      ) : (
        hint !== undefined && (
          <div className={HINT} id={describedBy}>
            {hint}
          </div>
        )
      )}
    </div>
  );
}

export interface FieldBoxProps extends Omit<FieldShellProps, "describedBy"> {
  noteId: string;
  disabled?: boolean;
  readOnly?: boolean;
  /** Lớp thêm cho khung ô (vd. ui-inp-sel có mũi tên, ui-inp-area nhiều dòng). */
  extra?: string;
  /** Có thì khung nằm trong `.ui-combo` kèm danh sách thả xuống (null khi đang đóng). */
  popup?: ReactNode;
}

/** Khung chung: nhãn + khung viền `.ui-inp` (đỏ khi lỗi, mờ khi khóa) + chú thích dưới. */
export function FieldBox({ noteId, disabled, readOnly, extra, popup, error, children, ...shell }: FieldBoxProps) {
  const cls = inpBox({ error: error !== undefined, disabled, readOnly, extra });
  // Khung ô = InputGroup của shadcn/ui (Task 704), số đo CRM: cao h-field, viền edge, bo 8, chữ 14.
  const box = <InputGroup className={cn(cls, "h-auto")}>{children}</InputGroup>;
  return (
    <FieldShell {...shell} error={error} describedBy={noteId}>
      {popup === undefined ? (
        box
      ) : (
        <Popover.Root open={popup !== null}>
          <div className="ui-combo relative">
            <Popover.Anchor asChild>{box}</Popover.Anchor>
            {popup}
          </div>
        </Popover.Root>
      )}
    </FieldShell>
  );
}

interface BlurErrorOptions {
  label: string;
  required?: boolean;
  /** Ô đang trống (chưa nhập / chưa chọn). */
  empty: boolean;
  verb: "nhập" | "chọn";
  /** Kiểm tại chỗ khi ô không trống. */
  check?: () => string | undefined;
  /** Lỗi từ máy chủ: hiện ngay, đè lỗi tại chỗ. */
  error?: string;
}

/**
 * Lỗi hiện sau khi rời ô lần đầu (hoặc sau khi bấm Lưu của <Form> chứa ô), rồi cập nhật theo từng lần sửa (sửa đúng
 * là hết lỗi ngay).
 */
export function useBlurError(o: BlurErrorOptions): { error: string | undefined; touch: () => void } {
  const [touched, setTouched] = useState(false);
  const submitted = useFormSubmitted();
  let own: string | undefined;
  if (o.empty) {
    own = o.required === true ? `Chưa ${o.verb} ${o.label.toLowerCase()}.` : undefined;
  } else {
    own = o.check?.();
  }
  return {
    error: o.error ?? (touched || submitted ? own : undefined),
    touch: () => {
      setTouched(true);
    },
  };
}

/** Thuộc tính truyền cho ô thật để đọc đúng lỗi, gợi ý. */
export function a11yProps(
  error: string | undefined,
  hint: string | undefined,
  noteId: string,
  required: boolean | undefined,
): { "aria-invalid": true | undefined; "aria-describedby": string | undefined; "aria-required": true | undefined } {
  return {
    "aria-invalid": error !== undefined ? true : undefined,
    "aria-describedby": error !== undefined || hint !== undefined ? noteId : undefined,
    "aria-required": required === true ? true : undefined,
  };
}

interface FieldCommon {
  label: string;
  hideLabel?: boolean;
  required?: boolean;
  hint?: string;
  error?: string;
  disabled?: boolean;
}

/**
 * Gom phần chung của một ô: id, lỗi sau khi rời ô, thuộc tính đọc lỗi cho ô thật (`aria`), `touch` cho onBlur,
 * và `box` để trải vào <FieldBox>.
 */
export function useField(
  p: FieldCommon,
  o: { empty: boolean; verb: "nhập" | "chọn"; check?: () => string | undefined; hint?: string },
) {
  const { id, noteId } = useFieldIds();
  const hint = o.hint ?? p.hint;
  const { error, touch } = useBlurError({
    label: p.label,
    required: p.required,
    empty: o.empty,
    verb: o.verb,
    check: o.check,
    error: p.error,
  });
  return {
    id,
    error,
    touch,
    aria: a11yProps(error, hint, noteId, p.required),
    box: {
      id,
      noteId,
      label: p.label,
      required: p.required,
      hint,
      error,
      disabled: p.disabled,
      hideLabel: p.hideLabel,
    },
  };
}
