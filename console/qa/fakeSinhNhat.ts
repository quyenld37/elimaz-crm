// Quà sinh nhật giả cho dev:gia: đủ tám trạng thái, tạo mã, đánh dấu Đã nhắn, sửa cài đặt trong bộ nhớ. Hai khách đầu có
// hội thoại ở Hộp chat giả (fakeHopChat.ts), khách sau thì không. Thử lỗi: lưu số tiền 11.000 → người khác vừa sửa;
// 12.000 → 503; bấm Tạo mã ngay trong 5 giây sau lượt trước → có lượt khác đang chạy.
import type { BirthdayCustomer, BirthdayCustomerState, BirthdayGift, BirthdaySettings } from "../src/api/types.gen.ts";

type Obj = Record<string, unknown>;
interface Reply {
  status: number;
  body: unknown;
}
const DAY = 86_400_000;
const VN = 7 * 3_600_000;
const ok = (body: unknown): Reply => ({ status: 200, body });
const err = (status: number, error: string): Reply => ({ status, body: { error, request_id: "gia-sn" } });
const today = () => Math.floor((Date.now() + VN) / DAY) * DAY - VN;
const FAMILY = ["Nguyễn", "Trần", "Lê", "Phạm", "Hoàng", "Vũ", "Đặng", "Bùi"];
const GIVEN = ["Hạnh", "Vân", "Trang", "Yến", "Nhung", "Loan", "Thảo", "Quỳnh", "Tâm", "Huệ"];
const STATES: readonly BirthdayCustomerState[] = [
  "manual",
  "due",
  "unconfirmed",
  "given",
  "waiting",
  "used",
  "expired",
  "stopped",
];

let settings: BirthdaySettings = {
  enabled: true,
  amount: 50_000,
  minOrder: 300_000,
  daysBefore: 7,
  validDays: 14,
  minLeadDays: 30,
  version: 3,
  updatedByName: "Chủ shop",
  updatedAt: new Date(Date.now() - 3 * DAY).toISOString(),
  lastRun: {
    id: "0195f3b2-00d0-7000-8000-000000000001",
    trigger: "schedule",
    startedAt: new Date(Date.now() - 2_400_000).toISOString(),
    finishedAt: new Date(Date.now() - 2_398_000).toISOString(),
    given: 3,
    failed: 1,
  },
};

function person(i: number): BirthdayCustomer {
  const state = i < 14 ? "manual" : (STATES[1 + (i % 7)] ?? "waiting");
  const birthdayIn = state === "manual" ? i % 8 : state === "expired" ? -20 : state === "waiting" ? 20 + i : 3;
  const born = new Date(today() + VN + birthdayIn * DAY);
  const coded = ["manual", "given", "used", "expired"].includes(state);
  // Mã khách, SĐT của hai khách đầu trùng hội thoại 1 và 2 của Hộp chat giả.
  const phone = i < 2 ? 10_000_000 + ((i * 7_654_321) % 89_999_999) : 30_000_000 + ((i * 5_654_321) % 59_999_999);
  return {
    customerId: `0195f3b2-0085-7000-8000-${(i < 2 ? i + 1 : 5000 + i).toString(16).padStart(12, "0")}`,
    fullName:
      i === 3
        ? "Công Tằng Tôn Nữ Nguyễn Thị Hoàng Phương Thảo Nguyên Khánh Linh"
        : `${FAMILY[i % FAMILY.length] ?? ""} Thị ${GIVEN[(i * 3) % GIVEN.length] ?? ""}`,
    phone: `+849${String(phone)}`,
    day: born.getUTCDate(),
    month: born.getUTCMonth() + 1,
    zalo: i % 5 === 2,
    mail: i % 6 === 4,
    state,
    birthdayIn,
    sendOn: new Date(today() + (birthdayIn - 7) * DAY).toISOString(),
    ...(coded ? { code: `SN${(0x4e1c95 + i * 7919).toString(16).toUpperCase()}` } : {}),
    ...(state === "used" ? { usedOrderCode: `DH${String(20_000_000 + i)}` } : {}),
    savedAt: new Date(today() - 60 * DAY).toISOString(),
  };
}
const ROWS = Array.from({ length: 130 }, (_, i) => person(i));

const giftOf = (c: BirthdayCustomer): BirthdayGift => ({
  customerId: c.customerId,
  code: c.code ?? "",
  fullName: c.fullName,
  phone: c.phone,
  day: c.day,
  month: c.month,
  zalo: c.zalo,
  mail: c.mail,
  amount: settings.amount,
  minOrder: settings.minOrder,
  validFrom: c.sendOn,
  validTo: new Date(Date.parse(c.sendOn) + settings.validDays * DAY).toISOString(),
  birthdayIn: c.birthdayIn,
});

const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/giu, "d").toLowerCase();
function find(q: string, month: number, state: string) {
  const digits = q.replace(/\D/gu, "").replace(/^0/u, "");
  const found = ROWS.filter((c) => fold(c.fullName).includes(fold(q)) || (digits !== "" && c.phone.includes(digits)));
  const monthly = month === 0 ? found : found.filter((c) => c.month === month);
  return { found, monthly, items: state === "all" ? monthly : monthly.filter((c) => c.state === state) };
}

export function sinhNhatGia(method: string, url: URL, body: Obj): Reply | undefined {
  const q = url.searchParams;
  switch (`${method} ${url.pathname.replace("/api/v1", "")}`) {
    case "GET /birthday-settings":
      return ok(settings);
    case "PUT /birthday-settings": {
      const next = body as unknown as BirthdaySettings;
      if (next.amount === 12_000) return err(503, "retry_later");
      if (next.version !== settings.version || next.amount === 11_000) return err(409, "version_conflict");
      settings = { ...settings, ...next, version: settings.version + 1, updatedAt: new Date().toISOString() };
      return ok(settings);
    }
    case "POST /birthday-runs": {
      const last = settings.lastRun;
      if (last?.trigger === "manual" && Date.now() - Date.parse(last.startedAt) < 5000)
        return err(409, "another_run_in_progress");
      const due = ROWS.filter((c) => c.state === "due");
      due.forEach((c, i) => {
        c.state = "manual";
        c.code = `SN${(0x5e1c95 + i * 7919).toString(16).toUpperCase()}`;
      });
      const at = new Date().toISOString();
      const run = {
        id: crypto.randomUUID(),
        trigger: "manual" as const,
        startedAt: at,
        finishedAt: at,
        given: due.length,
        failed: 0,
      };
      settings = { ...settings, lastRun: run };
      return ok(run);
    }
    case "GET /birthday-gifts/todo":
      return ok({
        items: ROWS.filter((c) => c.state === "manual")
          .map(giftOf)
          .sort((a, b) => a.birthdayIn - b.birthdayIn),
      });
    case "POST /birthday-gifts/messaged": {
      const codes = Array.isArray(body.codes) ? body.codes : [];
      const hit = ROWS.filter((c) => c.state === "manual" && codes.includes(c.code));
      for (const c of hit) c.state = "given";
      return ok({ marked: hit.map((c) => c.code) });
    }
    case "GET /birthday-customers": {
      const { found, monthly, items } = find(q.get("q") ?? "", Number(q.get("month") ?? "0"), q.get("state") ?? "all");
      const from = Number(q.get("cursor") ?? "0");
      const limit = Number(q.get("limit") ?? "50");
      return ok({
        items: items.slice(from, from + limit),
        ...(from + limit < items.length ? { nextCursor: String(from + limit) } : {}),
        total: items.length,
        upcomingWeek: 0,
        yearGifts: { year: new Date().getFullYear(), issued: 0, used: 0 },
        stateCounts: Object.fromEntries(STATES.map((s) => [s, monthly.filter((c) => c.state === s).length])),
        monthCounts: Array.from({ length: 12 }, (_, m) => found.filter((c) => c.month === m + 1).length),
      });
    }
    case "POST /birthday-customers/export":
      return ok({ filename: "khach-sinh-nhat.csv", rows: ROWS.length, csv: "\uFEFFKhách,SĐT\n" });
  }
  return undefined;
}
