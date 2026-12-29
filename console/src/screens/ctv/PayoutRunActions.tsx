// Các việc ghi trên một kỳ chi và popup của chúng (plan docs/plan/ctv.md việc 5). Cả kỳ dùng chung một đường ghi
// (usePayoutWrite): mỗi lúc chỉ một lần ghi, bấm hai lần chỉ ra một, tự thử lại giữ nguyên khóa chống trùng.
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";
import { BadgeCheck, CircleSlash, Download, FileCheck2, Landmark, Undo2, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import {
  approveAffiliatePayoutRun,
  cancelAffiliatePayoutRun,
  completeAffiliatePayoutTrial,
  exportAffiliatePayoutRun,
  markAffiliatePayoutFailed,
  recordAffiliatePayoutPaid,
  refreshAffiliatePayoutRun,
  type Payout,
  type PayoutRun,
  type PayoutRunDetail,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { useAbortOnUnmount, useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  DateField,
  INPUT,
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  failToast,
  formatCount,
  isConflict,
  useLeaveGuard,
  type PopupTone,
} from "../../shared/khung";
import { Note } from "./AffiliateActions";
import { failError, noteError, paidAtOf, runName, validatePaid, vnToday } from "./payoutRules";

/** Mọi thứ định danh lần ghi nằm trong thân: khóa chống trùng nhớ theo thân này. */
type Request =
  | { act: "refresh" | "cancel" | "approve"; run: string; version: number }
  | { act: "complete"; run: string; version: number; note: string }
  | { act: "paid"; run: string; payout: string; version: number; bankReference: string; paidAt: string }
  | { act: "failed"; run: string; payout: string; version: number; reason: string };

type Saved = { detail: PayoutRunDetail } | { payout: Payout };

async function send(key: string, r: Request): Promise<Saved> {
  const headers = { "Idempotency-Key": key };
  const { version } = r;
  switch (r.act) {
    case "refresh":
      return {
        detail: await unwrap(refreshAffiliatePayoutRun({ path: { id: r.run }, body: { version }, headers })),
      };
    case "cancel":
      return { detail: await unwrap(cancelAffiliatePayoutRun({ path: { id: r.run }, body: { version }, headers })) };
    case "approve":
      return { detail: await unwrap(approveAffiliatePayoutRun({ path: { id: r.run }, body: { version }, headers })) };
    case "complete":
      return {
        detail: await unwrap(
          completeAffiliatePayoutTrial({ path: { id: r.run }, body: { version, note: r.note }, headers }),
        ),
      };
    case "paid": {
      const { bankReference, paidAt } = r;
      return {
        payout: await unwrap(
          recordAffiliatePayoutPaid({ path: { id: r.payout }, body: { version, bankReference, paidAt }, headers }),
        ),
      };
    }
    case "failed":
      return {
        payout: await unwrap(
          markAffiliatePayoutFailed({ path: { id: r.payout }, body: { version, reason: r.reason }, headers }),
        ),
      };
  }
}

const DONE: Readonly<Record<Request["act"], string>> = {
  refresh: "Đã làm mới theo sổ hiện tại",
  cancel: "Đã hủy kỳ",
  approve: "Đã duyệt kỳ",
  complete: "Đã ghi đối soát thử xong",
  paid: "Đã ghi đã trả",
  failed: "Đã ghi chuyển lỗi",
};
const FAILED: Readonly<Record<Request["act"], string>> = {
  refresh: "Chưa làm mới được",
  cancel: "Chưa hủy được kỳ",
  approve: "Chưa duyệt được kỳ",
  complete: "Chưa ghi được đối soát",
  paid: "Chưa ghi được đã trả",
  failed: "Chưa ghi được chuyển lỗi",
};

/** Vì sao chưa xuất được bảng chuyển khoản, và cách gỡ. */
const EXPORT_PROBLEMS: Readonly<Record<string, string | undefined>> = {
  profile_unverified:
    "Có CTV vừa đổi thông tin nhận tiền, chưa duyệt lại. Duyệt ở hồ sơ CTV, tab Nhận tiền, rồi xuất lại.",
  affiliate_suspended: "Có CTV đang tạm dừng hoặc đã đóng trong kỳ. Ghi Chuyển lỗi cho khoản của CTV đó, rồi xuất lại.",
  identity_unverified:
    "Có CTV vừa đổi họ tên hoặc SĐT, chưa xác thực lại danh tính. Xác thực ở hồ sơ CTV, hoặc ghi Chuyển lỗi cho khoản đó, rồi xuất lại.",
};

/** Câu riêng của kỳ chi; lỗi khác dùng câu chung. */
function textOf(e: unknown): string | undefined {
  if (isConflict(e)) return "Người khác vừa sửa kỳ này. Đã tải bản mới, xem lại rồi bấm lần nữa.";
  if (!(e instanceof ApiError)) return undefined;
  switch (e.code) {
    case "invalid_transition":
      return "Kỳ hoặc khoản này vừa đổi trạng thái, không làm được việc này nữa. Đã tải bản mới.";
    case "payout_stale":
      return "Có hàng hoàn sau khi lập kỳ. Đóng hộp này, bấm Làm mới rồi duyệt lại. Ai bấm Làm mới thành người lập.";
    case "self_approval":
      return "Người duyệt phải khác người lập.";
    default:
      return undefined;
  }
}

export const detailKey = (id: string) => queryKey("affiliate", "payout-run", id);

export function usePayoutWrite() {
  const qc = useQueryClient();
  const write = useWriteAction(send);
  const running = useRef(false);
  // Lần đã ghi xong: cú bấm muộn còn trúng nút cũ sẽ ra đúng thân này. Ghi xong thì version đã đổi, nên không bao giờ
  // cần gửi lại y nguyên.
  const saved = useRef(new Set<string>());
  /** true: đã ghi xong. */
  const run = async (body: Request): Promise<boolean> => {
    const print = JSON.stringify(body);
    if (running.current || saved.current.has(print)) return false;
    running.current = true;
    const r = await write.run(body);
    running.current = false;
    const reload = () => void qc.invalidateQueries({ queryKey: queryKey("affiliate") });
    if (!r.ok) {
      failToast(FAILED[body.act], textOf(r.error) ?? r.error);
      // Kể cả khi chưa rõ kết quả (rớt mạng): bản mới cho biết khoản đã ghi hay chưa.
      reload();
      return false;
    }
    saved.current.add(print);
    // Vẽ ngay câu máy chủ vừa trả, khỏi có lúc dòng đã trả còn hiện nút; số của cả kỳ thì chờ tải lại.
    const got = r.data;
    qc.setQueryData<PayoutRunDetail>(detailKey(body.run), (old) =>
      "detail" in got
        ? got.detail
        : old && { ...old, payouts: old.payouts.map((p) => (p.id === got.payout.id ? { ...p, ...got.payout } : p)) },
    );
    reload();
    toast.success(DONE[body.act]);
    return true;
  };
  return {
    run,
    busy: write.pending,
    message: textOf(write.error) ?? write.message,
    reset: () => {
      write.reset();
    },
  };
}
export type PayoutWrite = ReturnType<typeof usePayoutWrite>;

interface Props {
  run: PayoutRun;
  write: PayoutWrite;
  /** Việc này không làm được nữa trên bản mới nhất: vì sao. */
  gone: string | undefined;
  onClose: () => void;
}

/** Khung chung: thứ đang làm, lỗi, chân nút; còn chữ đang gõ thì hỏi trước khi đóng. */
function RunPopup({
  icon,
  tone = "primary",
  title,
  text,
  confirm,
  cancel,
  dirty = false,
  write,
  gone,
  onConfirm,
  onClose,
  children,
}: Omit<Props, "run"> & {
  icon: LucideIcon;
  tone?: PopupTone;
  title: string;
  text: string;
  confirm: string;
  cancel?: string;
  dirty?: boolean;
  onConfirm: () => void;
  children: ReactNode;
}) {
  const leave = useLeaveGuard("Phần đang nhập");
  leave.setDirty(dirty);
  const close = () => {
    leave.guard(onClose);
  };
  const problem = write.busy ? null : (gone ?? write.message);
  return (
    <>
      <Popup icon={icon} tone={tone} title={title} text={text} busy={write.busy} onClose={close}>
        <PopupBody className="gap-4">
          {children}
          {problem !== null && <PopupError>{problem}</PopupError>}
        </PopupBody>
        <PopupFooter
          confirm={confirm}
          icon={icon}
          danger={tone === "danger"}
          busy={write.busy}
          disabled={gone !== undefined}
          {...(cancel === undefined ? {} : { cancel })}
          onCancel={close}
          onConfirm={onConfirm}
        />
      </Popup>
      {leave.ask}
    </>
  );
}

function RunTotal({ run }: { run: PayoutRun }) {
  return (
    <div className="rounded-lg bg-muted px-3 py-2">
      <div className="text-foreground-mid tabular-nums">
        {runName(run)} · {formatCount(run.payable)} khoản
      </div>
      <Money value={run.netTotal} className="text-big font-bold" />
    </div>
  );
}

/** Chờ ghi xong rồi mới đóng; lỗi thì ở lại, giữ phần đang gõ. */
const closeAfter = async (saving: Promise<boolean>, onClose: () => void) => {
  if (await saving) onClose();
};

export function ApprovePopup({ run, ...p }: Props) {
  return (
    <RunPopup
      {...p}
      icon={BadgeCheck}
      title="Duyệt kỳ chi?"
      text="Duyệt rồi không sửa được số"
      confirm="Duyệt"
      onConfirm={() => void closeAfter(p.write.run({ act: "approve", run: run.id, version: run.version }), p.onClose)}
    >
      <RunTotal run={run} />
      <p className="text-foreground-mid">
        CRM không tự chuyển tiền. Duyệt xong, xuất bảng chuyển khoản, chuyển ở ngân hàng rồi ghi lại từng khoản.
      </p>
    </RunPopup>
  );
}

export function CancelPopup({ run, ...p }: Props) {
  return (
    <RunPopup
      {...p}
      icon={CircleSlash}
      tone="danger"
      title={`Hủy ${runName(run).toLowerCase()}?`}
      text="Hủy rồi không mở lại được, phải lập kỳ mới"
      confirm="Hủy kỳ"
      cancel="Quay lại"
      onConfirm={() => void closeAfter(p.write.run({ act: "cancel", run: run.id, version: run.version }), p.onClose)}
    >
      <RunTotal run={run} />
      <p className="text-foreground-mid">
        {run.kind === "trial"
          ? "Kỳ thử không giữ tiền, số dư của CTV không đổi."
          : "Các khoản chưa trả quay về số dư, vào kỳ sau. Khoản đã ghi chuyển lỗi vẫn giữ lại trong kỳ này cùng lý do."}
      </p>
    </RunPopup>
  );
}

export function CompletePopup({ run, ...p }: Props) {
  const [note, setNote] = useState("");
  const [tried, setTried] = useState(false);
  const error = noteError(note);
  return (
    <RunPopup
      {...p}
      icon={FileCheck2}
      title="Đối soát thử xong?"
      text="Đóng kỳ thử. Từ đó lập được kỳ thật"
      confirm="Đối soát thử xong"
      dirty={note !== ""}
      onConfirm={() => {
        setTried(true);
        if (error !== undefined) return;
        const body = { act: "complete", run: run.id, version: run.version, note: note.trim() } as const;
        void closeAfter(p.write.run(body), p.onClose);
      }}
    >
      <RunTotal run={run} />
      <Note
        id="ky-ket-qua"
        label="Kết quả đối soát *"
        placeholder="VD: Khớp bảng tính tay của kế toán, lệch 0đ"
        help="Ít nhất 10 chữ."
        max={1000}
        disabled={p.write.busy}
        value={note}
        error={tried ? error : undefined}
        onChange={setNote}
      />
    </RunPopup>
  );
}

/** Đang ghi cho ai, bao nhiêu, vào tài khoản nào: để đối chiếu với giao dịch ở ngân hàng. */
function PayoutTarget({ payout: p }: { payout: Payout }) {
  return (
    <div className="rounded-lg bg-muted px-3 py-2">
      <div className="break-words">
        <span className="font-semibold">{p.affiliateName}</span>
        <span className="text-foreground-mid tabular-nums"> · {p.affiliateCode}</span>
      </div>
      <Money value={p.net} className="text-big font-bold" />
      {p.accountLast4 !== undefined && (
        <div className="text-foreground-mid tabular-nums">
          {p.bankName} ••{p.accountLast4} · {p.accountHolder}
        </div>
      )}
    </div>
  );
}

type PayoutProps = Props & { payout: Payout };

export function PaidPopup({ run, payout, ...p }: PayoutProps) {
  const [today] = useState(() => vnToday(Date.now()));
  const [reference, setReference] = useState("");
  const [date, setDate] = useState(today);
  const [tried, setTried] = useState(false);
  const errors = validatePaid({ reference, date }, today);
  const shown = tried ? errors : {};
  return (
    <RunPopup
      {...p}
      icon={Landmark}
      title="Ghi đã trả"
      text="Chỉ ghi khi ngân hàng đã báo chuyển thành công"
      confirm="Ghi đã trả"
      dirty={reference !== "" || date !== today}
      onConfirm={() => {
        setTried(true);
        if (errors.reference !== undefined || errors.date !== undefined) return;
        const body = {
          act: "paid",
          run: run.id,
          payout: payout.id,
          version: payout.version,
          bankReference: reference.trim(),
          paidAt: paidAtOf(date),
        } as const;
        void closeAfter(p.write.run(body), p.onClose);
      }}
    >
      <PayoutTarget payout={payout} />
      <Field className="gap-1.5" data-invalid={shown.reference !== undefined}>
        <FieldLabel htmlFor="ky-ma-giao-dich">Mã giao dịch *</FieldLabel>
        <Input
          id="ky-ma-giao-dich"
          autoComplete="off"
          maxLength={64}
          placeholder="VD: FT26360000123"
          className={INPUT}
          aria-invalid={shown.reference !== undefined}
          disabled={p.write.busy}
          value={reference}
          onChange={(e) => {
            setReference(e.target.value);
          }}
        />
        {shown.reference !== undefined && <FieldError>{shown.reference}</FieldError>}
      </Field>
      <Field className="gap-1.5" data-invalid={shown.date !== undefined}>
        <FieldLabel htmlFor="ky-ngay-chuyen">Ngày chuyển khoản *</FieldLabel>
        <DateField
          id="ky-ngay-chuyen"
          label="Ngày chuyển khoản"
          max={today}
          disabled={p.write.busy}
          invalid={shown.date !== undefined}
          value={date}
          onChange={setDate}
        />
        {shown.date !== undefined && <FieldError>{shown.date}</FieldError>}
      </Field>
      <p className="text-small text-foreground-mid">Ghi rồi không sửa, không gỡ được.</p>
    </RunPopup>
  );
}

export function FailedPopup({ run, payout, ...p }: PayoutProps) {
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const error = failError(reason);
  return (
    <RunPopup
      {...p}
      icon={Undo2}
      tone="danger"
      title="Ghi chuyển lỗi?"
      text="Tiền quay về số dư của CTV, chi ở kỳ sau"
      confirm="Chuyển lỗi"
      dirty={reason !== ""}
      onConfirm={() => {
        setTried(true);
        if (error !== undefined) return;
        const body = {
          act: "failed",
          run: run.id,
          payout: payout.id,
          version: payout.version,
          reason: reason.trim(),
        } as const;
        void closeAfter(p.write.run(body), p.onClose);
      }}
    >
      <PayoutTarget payout={payout} />
      <Note
        id="ky-ly-do-loi"
        label="Lý do *"
        placeholder="VD: Ngân hàng báo sai số tài khoản"
        help="Chắc chắn tiền chưa tới CTV rồi hãy ghi. Ghi rồi không gỡ được."
        max={500}
        disabled={p.write.busy}
        value={reason}
        error={tried ? error : undefined}
        onChange={setReason}
      />
    </RunPopup>
  );
}

/**
 * Tệp có số tài khoản đầy đủ: tải thẳng xuống máy, không qua TanStack Query, không giữ lại trên màn. Đóng hộp giữa
 * chừng thì hủy luôn.
 */
export function ExportPopup({ run, onClose }: { run: PayoutRun; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const running = useRef(false);
  const abort = useAbortOnUnmount();
  const download = async () => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem(null);
    const signal = abort.current.signal;
    try {
      const file = await unwrap(exportAffiliatePayoutRun({ path: { id: run.id }, parseAs: "blob", signal }));
      if (signal.aborted) return;
      const url = URL.createObjectURL(file);
      const a = document.createElement("a");
      a.href = url;
      a.download = `hoa-hong-ctv-${run.period}-${run.kind}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
      toast.success("Đã tải bảng chuyển khoản");
      onClose();
    } catch (e) {
      if (signal.aborted) return;
      failToast("Chưa xuất được bảng", e);
      setProblem(
        (e instanceof ApiError ? EXPORT_PROBLEMS[e.code] : undefined) ?? "Chưa xuất được. Thử lại sau ít phút.",
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return (
    <Popup
      icon={Download}
      tone="warning"
      title="Xuất bảng chuyển khoản"
      text="Thao tác được ghi nhật ký: ai tải, tải lúc nào"
      busy={busy}
      onClose={onClose}
    >
      <PopupBody className="gap-4">
        <RunTotal run={run} />
        <p className="text-foreground-mid">
          Tệp Excel có trang Chuyển khoản và trang Bảng kê thuế, chứa số tài khoản đầy đủ.
        </p>
        <p className="text-foreground-mid">
          CRM không tự chuyển tiền: chuyển ở ngân hàng rồi về đây ghi lại từng khoản.
        </p>
        {problem !== null && <PopupError>{problem}</PopupError>}
      </PopupBody>
      <PopupFooter
        confirm="Tải tệp Excel"
        icon={Download}
        busy={busy}
        onCancel={onClose}
        onConfirm={() => void download()}
      />
    </Popup>
  );
}
