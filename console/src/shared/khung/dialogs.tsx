// Hộp thoại dùng chung (bước 2 lô 2; giữ cách hoạt động của bộ cũ, chủ shop 18/12):
// - FormDialog: form tối đa 5 ô trong hộp giữa màn; còn chữ chưa lưu thì ×, Hủy, Esc hỏi "Bỏ thay đổi chưa lưu?".
// - ConfirmPopover: hỏi lại ngay cạnh nút cho việc xóa nhỏ (ghi chú, nhãn); hai nút Hủy · Xóa (chủ shop 18/12, mọi hộp hỏi xóa), focus Hủy để Enter lỡ tay không xóa.
// - ConfirmDialog: việc lớn hay cần lý do (hủy đơn, xóa sản phẩm): hộp giữa màn, có ô lý do, có thể bắt gõ chữ xác nhận.
// - BulkPreview: xem trước việc đổi nhiều mục, đúng số sẽ đổi và số bỏ qua kèm lý do, trước khi chạy.
// - BulkResult: kết quả làm nhiều mục: câu tóm tắt, từng mục chưa làm được kèm lý do, mục "chưa rõ kết quả" đếm riêng.
// Khi nào không dùng: form dài (FormBar trong khung phải), báo một việc đã xong (toast).
// Tiêu đề, câu mô tả của mọi hộp: `wrap-anywhere` để mã, tên dài không dấu cách xuống dòng, không đẩy hộp tràn màn
// (chủ shop 19/12, hộp hủy đơn với tên dài).
import { AlertTriangle, CircleHelp, X } from "lucide-react";
import { useId, useState, type ReactNode, type SyntheticEvent } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Spinner } from "@/components/ui/spinner";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import { OneLine } from "./cells";
import { formatCount } from "./format";

/** Nút × của hộp, chữ đọc màn hình tiếng Việt. */
function CloseX() {
  return (
    <DialogClose asChild>
      <Button variant="ghost" size="icon-sm" className="absolute top-2 right-2" aria-label="Đóng">
        <X />
      </Button>
    </DialogClose>
  );
}

export interface FormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  /** Chữ nút chính (vd. "Thêm nhà cung cấp"). */
  submitLabel: string;
  /** Nút chính màu đỏ cho việc không hoàn tác. */
  danger?: boolean;
  busy?: boolean;
  /** Có chữ chưa lưu: đóng hộp thì hỏi trước. */
  dirty?: boolean;
  /** Lỗi chung từ máy chủ (vd. "Tên đã có"); lỗi từng ô hiện ngay dưới ô. */
  error?: string;
  /** Bấm nút chính hoặc Enter. Bên gọi tự kiểm lỗi và tự đóng hộp khi xong. */
  onSubmit: () => void;
  children: ReactNode;
  className?: string;
}

/** Form ngắn (tối đa 5 ô) trong hộp giữa màn. */
export function FormDialog(p: FormDialogProps) {
  const [ask, setAsk] = useState(false);
  const change = (o: boolean) => {
    if (!o && p.dirty === true && p.busy !== true) setAsk(true);
    else if (p.busy !== true) p.onOpenChange(o);
  };
  const submit = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (p.busy !== true) p.onSubmit();
  };
  return (
    <>
      <Dialog open={p.open} onOpenChange={change}>
        <DialogContent showCloseButton={false} className={cn("gap-0 p-0 sm:max-w-lg", p.className)}>
          <form onSubmit={submit} noValidate className="flex max-h-[85svh] min-w-0 flex-col">
            <DialogHeader className="border-b px-4 py-3 pr-12">
              <DialogTitle className="wrap-anywhere">{p.title}</DialogTitle>
              {p.description !== undefined && (
                <DialogDescription className="wrap-anywhere">{p.description}</DialogDescription>
              )}
            </DialogHeader>
            <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
              {p.error !== undefined && (
                <Alert variant="destructive" role="alert">
                  <AlertTriangle />
                  <AlertTitle className="line-clamp-none">{p.error}</AlertTitle>
                </Alert>
              )}
              {p.children}
            </div>
            <DialogFooter className="m-0 rounded-b-xl px-4 py-3">
              <Button
                type="button"
                variant="outline"
                className="h-ctl"
                disabled={p.busy}
                onClick={() => {
                  change(false);
                }}
              >
                Hủy
              </Button>
              <Button
                type="submit"
                className="h-ctl"
                variant={p.danger === true ? "destructive" : "default"}
                disabled={p.busy}
              >
                {p.busy === true && <Spinner />}
                {p.submitLabel}
              </Button>
            </DialogFooter>
          </form>
          <CloseX />
        </DialogContent>
      </Dialog>
      <AlertDialog open={ask} onOpenChange={setAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="wrap-anywhere">Bỏ thay đổi chưa lưu?</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">
              Chữ vừa nhập trong hộp "{p.title}" sẽ mất.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel autoFocus>Ở lại</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                setAsk(false);
                p.onOpenChange(false);
              }}
            >
              Bỏ thay đổi
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

export interface ConfirmPopoverProps {
  /** Nút mở câu hỏi (thường là nút xóa nhỏ). */
  children: ReactNode;
  /** Câu hỏi (vd. "Xóa ghi chú này?"). */
  question: string;
  /** Câu phụ (vd. "Không khôi phục được."). */
  text?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  onConfirm: () => void;
  /** Mở sẵn (trang khung dùng để chụp ảnh). */
  defaultOpen?: boolean;
}

/** Hỏi lại tại chỗ, ngay cạnh nút, cho việc xóa nhỏ. Esc, bấm ra ngoài: không làm gì. */
export function ConfirmPopover(p: ConfirmPopoverProps) {
  const [open, setOpen] = useState(p.defaultOpen ?? false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>{p.children}</PopoverTrigger>
      <PopoverContent
        role="alertdialog"
        aria-label={p.question}
        align="end"
        className="w-72 gap-3"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          const box = e.currentTarget instanceof HTMLElement ? e.currentTarget : null;
          box?.querySelector<HTMLButtonElement>("[data-autofocus]")?.focus();
        }}
      >
        <div>
          <p className="font-medium">{p.question}</p>
          {p.text !== undefined && <p className="mt-0.5 text-muted-foreground">{p.text}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            data-autofocus
            onClick={() => {
              setOpen(false);
            }}
          >
            {p.cancelLabel ?? "Hủy"}
          </Button>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => {
              setOpen(false);
              p.onConfirm();
            }}
          >
            {p.confirmLabel ?? "Xóa"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text?: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  busy?: boolean;
  /** Ô lý do (vd. hủy đơn). `required`: chưa nhập thì không bấm được. */
  reason?: { label: string; placeholder?: string; required?: boolean };
  /** Bắt gõ đúng chữ này mới bấm được (xóa lớn, vd. mã sản phẩm). */
  typeToConfirm?: string;
  error?: string;
  onConfirm: (reason: string) => void;
}

/** Hỏi lại giữa màn cho việc lớn, không hoàn tác hay cần lý do. Nút hủy mặc định "Hủy" (hỏi xóa: Hủy · Xóa, chủ shop 18/12); focus nút hủy để Enter lỡ tay không chạy. */
export function ConfirmDialog(p: ConfirmDialogProps) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [typed, setTyped] = useState("");
  // Hộp đóng (bên gọi đóng sau khi xác nhận, hay người dùng đóng) thì xóa hai ô: mở lại cho mục khác không mang chữ cũ,
  // không bỏ qua bước gõ xác nhận. Chỉnh state ngay lúc vẽ khi `open` đổi (không dùng effect).
  const [wasOpen, setWasOpen] = useState(p.open);
  if (wasOpen !== p.open) {
    setWasOpen(p.open);
    if (!p.open) {
      setReason("");
      setTyped("");
    }
  }
  const missReason = p.reason?.required === true && reason.trim() === "";
  const missType = p.typeToConfirm !== undefined && typed.trim() !== p.typeToConfirm;
  const blocked = missReason || missType || p.busy === true;
  const change = (o: boolean) => {
    if (p.busy !== true) p.onOpenChange(o);
  };
  return (
    <AlertDialog open={p.open} onOpenChange={change}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle className="wrap-anywhere">{p.title}</AlertDialogTitle>
          {p.text !== undefined && <AlertDialogDescription className="wrap-anywhere">{p.text}</AlertDialogDescription>}
        </AlertDialogHeader>
        {p.error !== undefined && (
          <Alert variant="destructive" role="alert">
            <AlertTriangle />
            <AlertTitle className="line-clamp-none">{p.error}</AlertTitle>
          </Alert>
        )}
        {p.reason !== undefined && (
          <Field>
            <FieldLabel htmlFor={`${id}-ly-do`}>{p.reason.label}</FieldLabel>
            <Textarea
              id={`${id}-ly-do`}
              rows={3}
              value={reason}
              placeholder={p.reason.placeholder}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
            {p.reason.required === true && <FieldDescription>Bắt buộc.</FieldDescription>}
          </Field>
        )}
        {p.typeToConfirm !== undefined && (
          <Field data-invalid={(typed !== "" && missType) || undefined}>
            <FieldLabel htmlFor={`${id}-go`}>
              Gõ <span className="font-mono">{p.typeToConfirm}</span> để xác nhận
            </FieldLabel>
            <Input
              id={`${id}-go`}
              className="h-ctl font-mono"
              autoComplete="off"
              value={typed}
              onChange={(e) => {
                setTyped(e.target.value);
              }}
              aria-invalid={(typed !== "" && missType) || undefined}
            />
            {typed !== "" && missType && <FieldError>Chưa khớp.</FieldError>}
          </Field>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus disabled={p.busy}>
            {p.cancelLabel ?? "Hủy"}
          </AlertDialogCancel>
          <Button
            variant={p.danger === false ? "default" : "destructive"}
            disabled={blocked}
            onClick={() => {
              p.onConfirm(reason.trim());
            }}
          >
            {p.busy === true && <Spinner />}
            {p.confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export interface BulkItem {
  id: string;
  /** Mã hiện ra (mã đơn, SKU). */
  code: string;
  name?: string;
}

export interface BulkChange extends BulkItem {
  before: ReactNode;
  after: ReactNode;
}

export interface BulkSkip extends BulkItem {
  reason: string;
}

export interface BulkPreviewProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  /** Tên một mục (vd. "sản phẩm"). */
  noun: string;
  /** Tên cột trước/sau (vd. "Giá cũ", "Giá mới"). */
  beforeLabel: string;
  afterLabel: string;
  changes: readonly BulkChange[];
  skipped?: readonly BulkSkip[];
  /** Chữ nút chạy, không kèm số (vd. "Đổi giá"); số tự thêm. */
  confirmLabel: string;
  busy?: boolean;
  /** Phần chọn giá trị mới (ô nhập) đặt trên bảng xem trước. */
  children?: ReactNode;
  onConfirm: () => void;
}

/** Xem trước việc đổi nhiều mục: đúng số sẽ đổi, trước → sau từng mục, mục bỏ qua kèm lý do. */
export function BulkPreview(p: BulkPreviewProps) {
  const n = p.changes.length;
  const skipped = p.skipped ?? [];
  return (
    <Dialog
      open={p.open}
      onOpenChange={(o) => {
        if (p.busy !== true) p.onOpenChange(o);
      }}
    >
      <DialogContent showCloseButton={false} className="gap-0 p-0 sm:max-w-2xl">
        <div className="flex max-h-[85svh] min-w-0 flex-col">
          <DialogHeader className="border-b px-4 py-3 pr-12">
            <DialogTitle className="wrap-anywhere">{p.title}</DialogTitle>
            <DialogDescription className="wrap-anywhere">
              Sẽ đổi {formatCount(n)} {p.noun}
              {skipped.length > 0 && ` · bỏ qua ${formatCount(skipped.length)} ${p.noun}`}.
            </DialogDescription>
          </DialogHeader>
          <div className="flex min-h-0 flex-col gap-4 overflow-y-auto p-4">
            {p.children}
            <div className="overflow-hidden rounded-md border">
              <Table className="table-fixed">
                <TableHeader>
                  <TableRow className="h-9 bg-secondary hover:bg-transparent *:text-small *:text-muted-foreground">
                    <TableHead className="pl-3">{p.noun.charAt(0).toUpperCase() + p.noun.slice(1)}</TableHead>
                    <TableHead className="w-36 text-right">{p.beforeLabel}</TableHead>
                    <TableHead className="w-36 pr-3 text-right">{p.afterLabel}</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {p.changes.map((c) => (
                    <TableRow key={c.id} className="h-11">
                      <TableCell className="min-w-0 py-1 pl-3">
                        <OneLine text={c.code} className="font-mono text-small" />
                        {c.name !== undefined && <OneLine text={c.name} className="text-xs text-muted-foreground" />}
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground line-through">{c.before}</TableCell>
                      <TableCell className="pr-3 text-right font-medium">{c.after}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {skipped.length > 0 && <SkipList title="Bỏ qua" items={skipped} />}
          </div>
          <DialogFooter className="m-0 rounded-b-xl px-4 py-3">
            <Button
              variant="outline"
              className="h-ctl"
              disabled={p.busy}
              onClick={() => {
                p.onOpenChange(false);
              }}
            >
              Hủy
            </Button>
            <Button className="h-ctl" disabled={p.busy === true || n === 0} onClick={p.onConfirm}>
              {p.busy === true && <Spinner />}
              {p.confirmLabel} {formatCount(n)} {p.noun}
            </Button>
          </DialogFooter>
        </div>
        <CloseX />
      </DialogContent>
    </Dialog>
  );
}

function SkipList({
  title,
  items,
  onOpen,
}: {
  title: string;
  items: readonly BulkSkip[];
  onOpen?: (id: string) => void;
}) {
  return (
    <div className="flex flex-col gap-1">
      <div className="text-small font-medium">
        {title} ({formatCount(items.length)})
      </div>
      <ul className="divide-y rounded-md border">
        {items.map((s) => (
          <li key={s.id} className="flex min-w-0 items-baseline gap-3 px-3 py-2">
            {onOpen !== undefined ? (
              <button
                type="button"
                className="shrink-0 cursor-pointer font-mono text-small text-primary underline-offset-2 hover:underline"
                onClick={() => {
                  onOpen(s.id);
                }}
              >
                {s.code}
              </button>
            ) : (
              <span className="shrink-0 font-mono text-small">{s.code}</span>
            )}
            <span className="min-w-0 flex-1 break-words text-muted-foreground">{s.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export interface BulkResultProps {
  /** Việc đã làm, thì quá khứ (vd. "Đã xác nhận"). */
  done: string;
  noun: string;
  doneCount: number;
  failed: readonly BulkSkip[];
  /** Máy chủ còn tra lại, chưa rõ làm được hay chưa (không phải bị từ chối). */
  pending?: readonly BulkItem[];
  /** Bấm mã một mục để mở nó. */
  onOpen?: (id: string) => void;
  onClose: () => void;
  className?: string;
}

/** Kết quả làm nhiều mục, đặt dưới thanh hàng loạt. Màn tự tải lại danh sách sau khi làm. */
export function BulkResult(p: BulkResultProps) {
  const pending = p.pending ?? [];
  const bad = p.failed.length + pending.length;
  const head =
    `${p.done} ${formatCount(p.doneCount)} ${p.noun}.` +
    (p.failed.length > 0 ? ` ${formatCount(p.failed.length)} ${p.noun} chưa làm được.` : "") +
    (pending.length > 0 ? ` ${formatCount(pending.length)} ${p.noun} chưa rõ kết quả.` : "");
  return (
    <Alert
      role="status"
      className={cn(
        "relative pr-10",
        bad > 0 ? "border-st-red-line bg-card *:[svg]:text-st-red-fg" : "border-st-green-line bg-st-green-bg",
        p.className,
      )}
    >
      {bad > 0 ? <AlertTriangle /> : undefined}
      <AlertTitle className="line-clamp-none text-foreground">{head}</AlertTitle>
      {bad > 0 && (
        <AlertDescription className="mt-2 flex w-full flex-col gap-3 text-foreground">
          {p.failed.length > 0 && <SkipList title="Chưa làm được" items={p.failed} onOpen={p.onOpen} />}
          {pending.length > 0 && (
            <div className="flex flex-col gap-1">
              <div className="flex items-center gap-1.5 text-small font-medium">
                <CircleHelp className="size-4 text-muted-foreground" />
                Chưa rõ kết quả ({formatCount(pending.length)}): máy chủ đang tra lại, đừng làm lại.
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 pl-5.5 font-mono text-small">
                {pending.map((x) =>
                  p.onOpen !== undefined ? (
                    <button
                      key={x.id}
                      type="button"
                      className="cursor-pointer text-primary underline-offset-2 hover:underline"
                      onClick={() => p.onOpen?.(x.id)}
                    >
                      {x.code}
                    </button>
                  ) : (
                    <span key={x.id}>{x.code}</span>
                  ),
                )}
              </div>
            </div>
          )}
        </AlertDescription>
      )}
      <Button variant="ghost" size="icon-sm" className="absolute top-2 right-2" aria-label="Đóng" onClick={p.onClose}>
        <X />
      </Button>
    </Alert>
  );
}
