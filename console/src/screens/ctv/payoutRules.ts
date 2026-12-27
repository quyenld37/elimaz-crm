// Luật và chữ của Kỳ chi (plan docs/plan/ctv.md việc 5). Nút nào hiện, khóa vì sao: runActions, theo đúng điều kiện của
// internal/modules/affiliate/payouts.go. Số tiền, số khoản luôn là số máy chủ trả, ở đây không cộng lại.
import type { AffiliateSettings, Payout, PayoutRun } from "../../api";
import { formatMoney, type Hue } from "../../shared/khung";
import { VN_TIME_ZONE } from "../../app/time";
import { periodText } from "./commissionRules";

export const KIND_TEXT: Readonly<Record<PayoutRun["kind"], string>> = { trial: "Thử", real: "Thật" };

export const RUN_TEXT: Readonly<Record<PayoutRun["status"], string>> = {
  draft: "Đang lập",
  approved: "Đã duyệt",
  closed: "Đã đóng",
  cancelled: "Đã hủy",
};
export const RUN_HUE: Readonly<Record<PayoutRun["status"], Hue>> = {
  draft: "amber",
  approved: "sky",
  closed: "green",
  cancelled: "gray",
};

export const PAYOUT_TEXT: Readonly<Record<Payout["status"], string>> = {
  draft: "Chờ duyệt",
  approved: "Chờ chuyển khoản",
  paid: "Đã trả",
  failed: "Chuyển lỗi",
  blocked: "Bị chặn",
  carried: "Dồn kỳ sau",
};
export const PAYOUT_HUE: Readonly<Record<Payout["status"], Hue>> = {
  draft: "amber",
  approved: "sky",
  paid: "green",
  failed: "red",
  blocked: "orange",
  carried: "gray",
};

/** "Kỳ chi 11/2026", "Kỳ thử 11/2026". */
export const runName = (r: Pick<PayoutRun, "kind" | "period">) =>
  `${r.kind === "trial" ? "Kỳ thử" : "Kỳ chi"} ${periodText(r.period)}`;

export type RunActionId = "refresh" | "cancel" | "export" | "approve" | "complete" | "paid" | "failed";
export interface RunAction {
  id: RunActionId;
  /** Có thì nút khóa, đây là lý do. */
  locked?: string;
  /** Khóa vì sổ lệch: màn đưa link sang Đối soát. */
  reconcile?: true;
}
export type RunSettings = Pick<AffiliateSettings, "twoPersonPayout" | "payoutsLocked" | "tax">;

export const TEXT_LEDGER_LOCKED = "Kỳ chi đang khóa vì sổ lệch";
export const TEXT_NO_SETTINGS = "Chưa đọc được cài đặt CTV";
const TEXT_SELF = "Người duyệt phải khác người lập";

/** Vì sao mọi việc chi đang khóa; undefined: không khóa. Chưa biết cài đặt thì cũng khóa. */
export const payoutLock = (settings: RunSettings | undefined): string | undefined =>
  settings === undefined ? TEXT_NO_SETTINGS : settings.payoutsLocked === true ? TEXT_LEDGER_LOCKED : undefined;

function approveLock(run: PayoutRun, me: string, settings: RunSettings): string | undefined {
  if (settings.twoPersonPayout && run.preparedBy === me) return TEXT_SELF;
  // Kỳ giữ bản chụp thuế lúc lập; máy chủ xét theo bản chụp đó.
  if (run.tax.confirmedAt === undefined)
    return settings.tax.confirmedAt === undefined
      ? "Chưa xác nhận chính sách thuế"
      : "Thuế xác nhận sau khi lập kỳ. Bấm Làm mới trước khi duyệt";
  return run.payable === 0 ? "Không có khoản nào để chi" : undefined;
}

/** Nút của một kỳ theo thứ tự hiện. paid, failed là nút ở từng khoản đang chờ chuyển. Thiếu quyền thì không có nút. */
export function runActions(
  run: PayoutRun,
  me: string,
  can: (permission: string) => boolean,
  settings: RunSettings | undefined,
): RunAction[] {
  const draft = run.status === "draft";
  const approved = run.status === "approved";
  const real = run.kind === "real";
  const prepare = can("affiliate.payout.prepare");
  const decide = can("affiliate.payout.approve");
  const lock = payoutLock(settings);
  const pay = (id: RunActionId, own?: string): RunAction => {
    const locked = lock ?? own;
    return {
      id,
      ...(locked === undefined ? {} : { locked }),
      ...(lock === TEXT_LEDGER_LOCKED ? { reconcile: true } : {}),
    };
  };
  const out: RunAction[] = [];
  if (prepare && draft) out.push(pay("refresh"));
  // Hủy không chi tiền, máy chủ cho cả khi sổ đang khóa.
  if (prepare && (draft || approved))
    out.push({ id: "cancel", ...(run.paidCount > 0 ? { locked: "Kỳ đã có khoản đã trả, không hủy được" } : {}) });
  if (can("affiliate.payout_profile.read") && real && (approved || run.status === "closed")) out.push(pay("export"));
  if (decide && draft)
    out.push(
      real ? pay("approve", settings === undefined ? undefined : approveLock(run, me, settings)) : pay("complete"),
    );
  if (decide && real && approved) out.push(pay("paid"), pay("failed"));
  return out;
}

/** Khoản chi được ở trên; khoản không chi gom xuống dưới. Giữ thứ tự của máy chủ. */
export function groupPayouts(payouts: readonly Payout[]) {
  const by = (...s: Payout["status"][]) => payouts.filter((p) => s.includes(p.status));
  return {
    payable: by("draft", "approved", "paid"),
    failed: by("failed"),
    blocked: by("blocked"),
    carried: by("carried"),
  };
}

/** Vì sao khoản này không chi; "" khi vẫn chi. */
export function whyNotPaid(p: Payout, threshold: number): string {
  if (p.status === "failed") return p.failedReason;
  if (p.status === "blocked") return p.blockedLabels.join(". ");
  if (p.status !== "carried") return "";
  if (p.carryReason === "negative_balance") return "Số dư âm, trừ vào kỳ sau";
  return p.carryReason === "zero" ? "Số dư bằng 0" : `Dưới ${formatMoney(threshold)}, dồn sang kỳ sau`;
}

export interface RunStep {
  text: string;
  state: "done" | "now" | "next" | "skip";
}
/** Dải 4 bước. Kỳ thử không duyệt, không chuyển tiền: hai bước giữa bỏ qua. */
export function runSteps(run: PayoutRun): RunStep[] {
  const names = ["Lập", "Duyệt", "Chuyển khoản", "Đóng kỳ"];
  const at = run.status === "closed" ? 4 : run.kind === "trial" ? 3 : run.status === "approved" ? 2 : 1;
  return names.map((text, i) => ({
    text,
    state: run.kind === "trial" && (i === 1 || i === 2) ? "skip" : i < at ? "done" : i === at ? "now" : "next",
  }));
}

const VN_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: VN_TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
/** Hôm nay theo giờ Việt Nam: "2026-12-25". */
export const vnToday = (now: number) => VN_DAY.format(now);

/**
 * Ngày chuyển khoản gửi máy chủ: 0 giờ ngày đó, giờ Việt Nam. Không dùng giờ hiện tại: bấm lại phải ra đúng nội dung cũ
 * thì mới giữ được khóa chống trùng.
 */
export const paidAtOf = (date: string) => new Date(`${date}T00:00:00+07:00`).toISOString();

const chars = (s: string) => Array.from(s.trim()).length;

export interface PaidDraft {
  reference: string;
  date: string;
}
export function validatePaid(d: PaidDraft, today: string): { reference?: string; date?: string } {
  const n = chars(d.reference);
  return {
    ...(n === 0
      ? { reference: "Nhập mã giao dịch của ngân hàng" }
      : // Máy chủ đếm mã giao dịch theo byte.
        new TextEncoder().encode(d.reference.trim()).length > 64
        ? { reference: "Mã giao dịch dài quá 64 chữ" }
        : {}),
    ...(d.date === ""
      ? { date: "Chọn ngày chuyển khoản" }
      : d.date > today
        ? { date: "Ngày chuyển không sau hôm nay" }
        : {}),
  };
}

export const failError = (reason: string) =>
  chars(reason) < 3 || chars(reason) > 500 ? "Nhập lý do, từ 3 đến 500 chữ" : undefined;
export const noteError = (note: string) =>
  chars(note) < 10 || chars(note) > 1000 ? "Ghi kết quả đối soát, từ 10 đến 1.000 chữ" : undefined;

/** 12 tháng đã hết gần nhất theo giờ Việt Nam, mới trước. */
export function endedMonths(now: number): string[] {
  const [y = 0, m = 1] = vnToday(now).split("-").map(Number);
  return Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(y, m - 2 - i, 1)).toISOString().slice(0, 7));
}

/** Vì sao chưa lập được kỳ này; máy chủ vẫn là nơi chặn. */
export function createProblem(period: string, kind: PayoutRun["kind"], runs: readonly PayoutRun[]): string | undefined {
  if (kind === "real" && !runs.some((r) => r.kind === "trial" && r.status === "closed"))
    return "Cần đối soát xong một kỳ thử trước khi lập kỳ thật";
  if (runs.some((r) => r.period === period && r.kind === kind && r.status !== "cancelled"))
    return `Đã có ${kind === "trial" ? "kỳ thử" : "kỳ thật"} tháng ${periodText(period)}`;
  return undefined;
}
