// Chữ và cách đọc số của Sổ hoa hồng, Cần xem (plan docs/plan/ctv.md việc 4). Số tiền luôn là số máy chủ trả: ở đây
// không nhân, không cộng lại ra số khác.
import type { Attribution, Commission, CommissionDetail, CommissionStatus } from "../../api";
import { formatDate, type Hue } from "../../shared/khung";

export const COMMISSION_TEXT: Readonly<Record<CommissionStatus, string>> = {
  estimated: "Dự kiến",
  pending: "Chờ duyệt",
  approved: "Được duyệt",
  paid: "Đã trả",
  cancelled: "Đã hủy",
};

export const COMMISSION_HUE: Readonly<Record<CommissionStatus, Hue>> = {
  estimated: "violet",
  pending: "amber",
  approved: "sky",
  paid: "green",
  cancelled: "gray",
};

export const COMMISSION_STATUSES = ["estimated", "pending", "approved", "paid", "cancelled"] as const;

export const NO_RULE = "Chưa có quy tắc";

/** 1000 phần vạn → "10%". */
export const rateText = (rateBp: number | undefined) =>
  rateBp === undefined ? NO_RULE : `${(rateBp / 100).toLocaleString("vi-VN")}%`;

const CANCEL_TEXT: Readonly<Record<string, string>> = {
  order_cancelled: "Đơn đã hủy",
  returned_before_delivery: "Hàng hoàn về trước khi giao được",
  fully_returned: "Khách trả hết hàng",
  attribution_rejected: "Đơn không được tính cho CTV",
  attribution_changed: "Đơn đã chuyển sang CTV khác",
  line_removed: "Món đã bỏ khỏi đơn",
};

export const cancelText = (reason: string) => CANCEL_TEXT[reason] ?? "Đã hủy";

/** Mã lý do của ghi nhận (module affiliate); "manual": nhân viên quyết. */
const REASON_TEXT: Readonly<Record<string, string>> = {
  self_purchase: "Nghi CTV tự mua",
  buyer_is_affiliate: "Người mua là CTV",
  buyer_total: "Người mua đã tới mốc giữ",
  same_address: "Trùng địa chỉ với CTV",
  burst: "Đơn dồn dập",
  seller_not_enrolled: "Gian hàng không tham gia chương trình",
  manual: "Nhân viên quyết định không tính",
};

export const reasonText = (code: string) => REASON_TEXT[code] ?? "Cần người xem";

const SOURCE_TEXT: Readonly<Record<Attribution["sourceType"], string>> = {
  code: "Khách tự nhập mã của CTV",
  link: "Khách bấm link của CTV",
  proxy_order: "CTV đặt hộ khách",
  exchange: "Đơn đổi hàng, theo đơn gốc",
  staff: "Nhân viên gắn CTV cho đơn",
};

const DAY = 86_400_000;

/** Chờ duyệt: ngày sẽ duyệt và đang chờ gì. Trạng thái khác: null. */
export function waitingOf(c: Commission, now: number): { date: string; reason: string } | null {
  if (c.status !== "pending" || c.approveAfter === undefined) return null;
  const due = Date.parse(c.approveAfter);
  const day = formatDate(c.approveAfter);
  const past = due <= now;
  const date = past ? `Đã qua ngày ${day}` : `Duyệt ngày ${day}`;
  if (c.reviewStatus === "held") return { date, reason: "Đơn đang giữ lại, chờ xử lý ở Cần xem" };
  // Máy chủ không nói đơn có phiếu trả hay không; hết hạn mà còn chờ thì chỉ còn điều kiện đó.
  if (past) return { date, reason: "Đơn có phiếu trả hàng đang mở thì chưa duyệt" };
  const days = c.deliveredAt === undefined ? null : Math.round((due - Date.parse(c.deliveredAt)) / DAY);
  return { date, reason: days === null ? "Chờ hết thời gian đổi trả" : `Chờ hết ${String(days)} ngày đổi trả` };
}

export interface Fact {
  label: string;
  money?: number;
  text?: string;
}
export interface Step {
  title: string;
  facts: Fact[];
  note?: string;
}

const dayOf = (iso: string | undefined) => (iso === undefined ? "" : formatDate(iso));

function source(a: Attribution): Step {
  const facts: Fact[] = [
    { label: "Nguồn", text: SOURCE_TEXT[a.sourceType] },
    { label: "Ghi nhận ngày", text: formatDate(a.attributedAt) },
  ];
  if (a.reviewStatus !== "ok")
    facts.push({
      label: a.reviewStatus === "held" ? "Đang giữ lại" : "Không được tính",
      text: reasonText(a.reviewReason),
    });
  if (a.reviewedByName !== undefined)
    facts.push({ label: "Người xử lý", text: `${a.reviewedByName} · ${dayOf(a.reviewedAt)}` });
  if (a.reviewNote !== undefined && a.reviewNote !== "") facts.push({ label: "Lý do", text: a.reviewNote });
  return { title: "Khách đến từ đâu", facts };
}

function returns(c: Commission, orderCommission: number): Step {
  const facts: Fact[] = [];
  if (c.returnedQty > 0) {
    facts.push({ label: "Khách trả", text: `${String(c.returnedQty)} trong ${String(c.quantity)} món` });
    facts.push({ label: "Đã trừ hoa hồng", money: -c.reversedAmount });
  } else facts.push({ label: "Khách trả", text: "Chưa trả món nào" });
  // Số cả đơn của ghi nhận không gồm dòng đã hủy, và bằng 0 khi chưa có quy tắc: chỉ hiện khi nói đúng về dòng này.
  if (c.amount !== undefined && c.status !== "cancelled")
    facts.push({ label: "Cả đơn sau khi trừ hoàn", money: orderCommission });
  const clawed = c.status === "paid" && c.reversedAmount > 0;
  return {
    title: "Hoàn hàng",
    facts,
    ...(clawed ? { note: "Đã chi rồi mới hoàn: số này bị thu lại ở kỳ sau." } : {}),
  };
}

function approval(c: Commission, now: number): Step {
  const title = "Được duyệt";
  const delivered: Fact[] = c.deliveredAt === undefined ? [] : [{ label: "Giao ngày", text: dayOf(c.deliveredAt) }];
  switch (c.status) {
    case "estimated":
      return {
        title,
        facts: [],
        note:
          c.amount === undefined
            ? "Chưa có số tiền nên chưa duyệt. Xử lý bằng điều chỉnh số dư có lý do."
            : "Đơn chưa giao xong. Giao xong mới bắt đầu tính ngày chờ.",
      };
    case "pending": {
      const w = waitingOf(c, now);
      return { title, facts: delivered, ...(w === null ? {} : { note: `${w.date}. ${w.reason}.` }) };
    }
    case "cancelled":
      return { title, facts: delivered, note: `${cancelText(c.cancelReason)}, không còn hoa hồng.` };
    case "approved":
    case "paid":
      return { title, facts: [...delivered, { label: "Duyệt ngày", text: dayOf(c.approvedAt) }] };
  }
}

const PAYOUT_TEXT: Readonly<Record<string, string>> = {
  draft: "Đang lập",
  blocked: "Đang bị chặn",
  carried: "Dồn sang kỳ sau",
  approved: "Đã duyệt, chờ chuyển khoản",
  paid: "Đã trả",
  failed: "Chuyển khoản lỗi",
};

/** "2026-11" → "11/2026". */
export const periodText = (p: string) => p.split("-").reverse().join("/");

function payoutRuns(payouts: CommissionDetail["payouts"]): Step {
  const facts = payouts.map((p) => {
    const paid = p.paidAt === undefined ? "" : ` ngày ${formatDate(p.paidAt)}`;
    const ref = p.referenceLast4 === "" ? "" : `, mã chuyển khoản ••${p.referenceLast4}`;
    return { label: `Kỳ ${periodText(p.period)}`, text: `${PAYOUT_TEXT[p.status] ?? p.status}${paid}${ref}` };
  });
  return { title: "Kỳ chi", facts, ...(facts.length === 0 ? { note: "Chưa thuộc kỳ chi nào." } : {}) };
}

/** Ngăn kéo "Vì sao ra số này", đọc từ trên xuống. */
export function explain(d: CommissionDetail, now: number): Step[] {
  const c = d.commission;
  return [
    source(d.attribution),
    {
      title: "Tỷ lệ áp dụng",
      facts: [
        ...(d.ruleName === undefined ? [] : [{ label: "Quy tắc", text: d.ruleName }]),
        { label: "Tỷ lệ", text: rateText(c.rateBp) },
      ],
      note:
        c.rateBp === undefined ? "Lúc đặt đơn không có quy tắc nào khớp." : "Lấy theo quy tắc hiệu lực lúc đặt đơn.",
    },
    {
      title: "Phép tính",
      facts: [
        { label: "Tiền tính hoa hồng", money: c.eligibleAmount },
        ...(c.quantity > 1 ? [{ label: "Số lượng", text: `${String(c.quantity)} món` }] : []),
        { label: "Tỷ lệ", text: rateText(c.rateBp) },
        c.amount === undefined ? { label: "Hoa hồng", text: NO_RULE } : { label: "Hoa hồng", money: c.amount },
      ],
    },
    returns(c, d.attribution.commission),
    approval(c, now),
    payoutRuns(d.payouts),
  ];
}

/** Người khác đã xử lý ghi nhận này: ai, lúc nào, quyết gì, lý do. */
export function handledText(a: Attribution): string {
  const who = a.reviewedByName ?? "Người khác";
  const when = a.reviewedAt === undefined ? "" : ` ngày ${formatDate(a.reviewedAt)}`;
  const what = a.reviewStatus === "ok" ? "Cho tính" : "Không tính";
  const why = a.reviewNote === undefined || a.reviewNote === "" ? "" : ` Lý do: ${a.reviewNote}`;
  return `${who} đã xử lý${when}: ${what}.${why}`;
}

/** Lý do Không tính: máy chủ nhận từ 3 đến 500 ký tự sau khi bỏ khoảng trắng hai đầu. */
export function reasonError(reason: string): string | undefined {
  const n = Array.from(reason.trim()).length;
  return n < 3 || n > 500 ? "Nhập lý do, từ 3 đến 500 chữ" : undefined;
}
