// Hộp hỏi gọi bằng hàm (Task 568): confirm(), confirmDelete(), và nền cho useUnsavedGuard, useConflict. `<DialogHost />`
// đặt một lần ở khung ứng dụng. Nhiều câu hỏi cùng lúc xếp hàng, hỏi lần lượt. Không có host đang gắn thì mọi câu hỏi
// trả về "hủy" (an toàn: không xóa, không bỏ gì) thay vì treo mãi.
import { useId, useState, useSyncExternalStore, type ReactNode } from "react";
import { Button, type ButtonVariant } from "./Button";
import { Dialog, type DialogTone } from "./Dialog";
import { TextField } from "./Fields";
import { AnchoredConfirm, anchorOf } from "./ConfirmPopover";

export interface AskAction {
  value: string;
  label: string;
  variant?: ButtonVariant;
}

export interface AskSpec {
  title: string;
  body?: ReactNode;
  tone?: Exclude<DialogTone, "plain">;
  /** Từ trái sang phải; nút cuối là nút chính. Focus ban đầu ở nút `focusValue` (mặc định nút đầu). */
  actions: readonly AskAction[];
  focusValue?: string;
  /** Phải gõ đúng chữ này (không phân biệt hoa thường, bỏ khoảng trắng thừa) thì nút chính mới bấm được. */
  typeToConfirm?: string;
}

interface Pending {
  id: number;
  spec: AskSpec;
  /** Nút người dùng vừa bấm (lúc hỏi): hỏi xóa hiện thành Popover cạnh nút này. */
  anchor: HTMLElement | null;
  resolve: (v: string | null) => void;
}

let queue: readonly Pending[] = [];
let hosts = 0;
let nextId = 1;
const listeners = new Set<() => void>();

function emit(): void {
  for (const l of listeners) l();
}

/** Hỏi người dùng; trả `value` của nút đã bấm, hoặc null khi đóng bằng Esc/bấm nền hay khi không có host. */
export function ask(spec: AskSpec): Promise<string | null> {
  if (hosts === 0) return Promise.resolve(null);
  return new Promise((resolve) => {
    queue = [...queue, { id: nextId++, spec, anchor: anchorOf(document.activeElement), resolve }];
    emit();
  });
}

function settle(p: Pending, v: string | null): void {
  queue = queue.filter((q) => q !== p);
  p.resolve(v);
  emit();
}

/** Đóng mọi câu hỏi đang chờ như bấm Hủy (dùng khi dọn test hoặc đăng xuất). */
export function clearDialogs(): void {
  const all = queue;
  queue = [];
  for (const p of all) p.resolve(null);
  emit();
}

function normalize(s: string): string {
  return s.trim().replace(/\s+/g, " ").toUpperCase();
}

export function DialogHost() {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      hosts++;
      return () => {
        listeners.delete(l);
        hosts--;
      };
    },
    () => queue[0],
  );
  if (current === undefined) return null;
  const pop =
    current.spec.tone === "danger" && current.spec.typeToConfirm === undefined && current.anchor?.isConnected === true;
  return pop ? <AskPopover key={current.id} pending={current} /> : <AskDialog key={current.id} pending={current} />;
}

/**
 * Hỏi xóa nhỏ (không phải gõ chữ): Popover của shadcn/ui ngay cạnh nút Xóa, focus ở nút đầu ("Không xóa") để Enter lỡ
 * tay không xóa; Esc hoặc bấm ra ngoài là không xóa.
 */
function AskPopover({ pending }: { pending: Pending }) {
  const { spec } = pending;
  const last = spec.actions.length - 1;
  const focus = spec.focusValue ?? spec.actions[0]?.value;
  return (
    <AnchoredConfirm
      anchor={pending.anchor}
      title={spec.title}
      onDismiss={() => {
        settle(pending, null);
      }}
      actions={spec.actions.map((a, i) => (
        <Button
          key={a.value}
          size="sm"
          variant={a.variant ?? (i === last ? "primary" : "secondary")}
          data-autofocus={a.value === focus ? "" : undefined}
          onClick={() => {
            settle(pending, a.value);
          }}
        >
          {a.label}
        </Button>
      ))}
    >
      {spec.body}
    </AnchoredConfirm>
  );
}

function AskDialog({ pending }: { pending: Pending }) {
  const { spec } = pending;
  const [typed, setTyped] = useState("");
  const hintId = useId();
  const last = spec.actions.length - 1;
  const mustType = spec.typeToConfirm;
  const typedOk = mustType === undefined || normalize(typed) === normalize(mustType);
  const focus = spec.focusValue ?? spec.actions[0]?.value;
  return (
    <Dialog
      open
      onClose={() => {
        settle(pending, null);
      }}
      title={spec.title}
      tone={spec.tone ?? "info"}
      role="alertdialog"
      describedBy={hintId}
      footer={spec.actions.map((a, i) => (
        <Button
          key={a.value}
          variant={a.variant ?? (i === last ? "primary" : "secondary")}
          disabled={i === last && !typedOk}
          data-autofocus={mustType === undefined && a.value === focus ? "" : undefined}
          onClick={() => {
            settle(pending, a.value);
          }}
        >
          {a.label}
        </Button>
      ))}
    >
      <div id={hintId} className="ui-dlg-text wrap-anywhere">
        {spec.body}
      </div>
      {mustType !== undefined && (
        <TextField
          label={`Gõ ${mustType} để xác nhận`}
          value={typed}
          placeholder={mustType}
          autoComplete="off"
          onChange={setTyped}
        />
      )}
    </Dialog>
  );
}

export interface ConfirmOptions {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** "warn" cho cảnh báo (vd. giá bán thấp hơn giá vốn). */
  tone?: "info" | "warn";
}

/** Hỏi xác nhận; true khi bấm nút chính. Nút chính nêu rõ việc ("Xác nhận 3 đơn"), không dùng "OK". */
export async function confirm(o: ConfirmOptions): Promise<boolean> {
  const pick = await ask({
    title: o.title,
    body: o.body,
    tone: o.tone ?? "info",
    actions: [
      { value: "no", label: o.cancelLabel ?? "Hủy", variant: "secondary" },
      { value: "yes", label: o.confirmLabel ?? "Xác nhận", variant: "primary" },
    ],
    focusValue: "yes",
  });
  return pick === "yes";
}

export interface ConfirmDeleteOptions {
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Chỉ cho việc lớn không hoàn tác được (HV22): phải gõ đúng chữ này. Việc nhỏ xóa được thì không hỏi, dùng toast Hoàn tác. */
  typeToConfirm?: string;
}

/** Hỏi xóa; focus ban đầu ở nút "Không xóa" (hoặc ô gõ chữ), để Enter lỡ tay không xóa. */
export async function confirmDelete(o: ConfirmDeleteOptions): Promise<boolean> {
  const pick = await ask({
    title: o.title,
    body: o.body,
    tone: "danger",
    actions: [
      { value: "no", label: o.cancelLabel ?? "Không xóa", variant: "secondary" },
      { value: "yes", label: o.confirmLabel ?? "Xóa", variant: "danger" },
    ],
    focusValue: "no",
    typeToConfirm: o.typeToConfirm,
  });
  return pick === "yes";
}
