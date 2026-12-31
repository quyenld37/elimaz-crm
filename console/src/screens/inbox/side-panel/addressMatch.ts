// Đọc tỉnh, xã trong tin địa chỉ của khách theo danh mục hai cấp. Không chắc thì để trống cho nhân viên chọn: điền sai xã
// là giao nhầm nơi. Chữ khách gõ có dấu thì phải khớp cả dấu ("Nguyễn Huệ" không phải Huế); gõ không dấu mới so không dấu.
export interface Unit {
  code: string;
  name: string;
}

export interface ReadAddress {
  /** Số nhà, đường: chữ của khách, bớt phần tỉnh, xã đã nhận ra. */
  line: string;
  provinceCode: string;
  wardCode: string;
  wardName?: string;
  /** SĐT duy nhất trong tin, dạng 0xxxxxxxxx; tin không có, hay có nhiều số khác nhau thì không có khóa này. */
  phone?: string;
  /** Tin có nhiều SĐT khác nhau: nhân viên tự chọn. */
  manyPhones?: true;
  /** Phần chưa nhận ra; units: chưa tải được danh mục. */
  missing: "province" | "ward" | "units" | null;
}

/** Bằng maxLength ô Địa chỉ của form đơn. */
const LINE_MAX = 300;

interface Word {
  raw: string;
  /** Chữ thường, dấu thanh dời về cuối: "Hoà" và "Hòa" là một. */
  exact: string;
  plain: string;
}

const word = (raw: string): Word => {
  const d = raw.toLowerCase().normalize("NFD");
  const tones = d.replace(/[^\u0300\u0301\u0303\u0309\u0323]/gu, "");
  return {
    raw,
    exact: d.replace(/[\u0300\u0301\u0303\u0309\u0323]/gu, "") + tones,
    plain: d.replace(/\p{M}/gu, "").replace(/đ/gu, "d"),
  };
};
const words = (s: string): Word[] => (s.normalize("NFC").match(/[\p{L}\p{N}/]+/gu) ?? []).map(word);
const segments = (text: string) =>
  text
    .split(/[,;\n]+/u)
    .map((s) => s.trim())
    .filter((s) => s !== "");

/** Lời báo ngay trước số: "sđt em", "số đt của mình là:", "gọi em số". Chỉ bỏ khi liền sau là SĐT. */
const PHONE_LABEL = String.raw`(?:số điện thoại|điện thoại|so dien thoai|dien thoai|số đt|so dt|sđt|sdt|đt|dt|liên hệ|lien he|lh|gọi|goi)`;
const PHONE_OWNER = String.raw`(?:của|cua|em|e|mình|minh|mk|chị|chi|anh|số|so|là|la)`;
const PHONE_TEXT = new RegExp(
  String.raw`(?:(?<!\p{L})${PHONE_LABEL}(?:[ .:]+${PHONE_OWNER}(?!\p{L})){0,4}[ .:]*)?(?<!\d)(?:\+?84|0)[ .-]?[35789](?:[ .-]?\d){8}(?!\d)`,
  "giu",
);
const localPhone = (s: string) => s.replace(/\D/gu, "").replace(/^84/u, "0");
/** Khách hay ghi SĐT chung tin với địa chỉ: tách ra để số không nằm trong dòng số nhà, đường. */
function splitPhone(text: string): { text: string; phone?: string; manyPhones?: true } {
  const found = new Set<string>();
  const rest = text.normalize("NFC").replace(PHONE_TEXT, (m) => {
    found.add(localPhone(m));
    return ", ";
  });
  const [phone] = found;
  return { text: rest, ...(phone === undefined ? {} : found.size > 1 ? { manyPhones: true } : { phone }) };
}

/** SĐT trong tin so với ô SĐT của đơn: "fill" ô đang trống, "differ" hai số khác nhau (giữ số của đơn). */
export function phoneAdvice(inOrder: string, inMessage: string | undefined): "fill" | "differ" | null {
  if (inMessage === undefined || inOrder.includes("*")) return null;
  if (inOrder.trim() === "") return "fill";
  return localPhone(inOrder) === inMessage ? null : "differ";
}

const sameWord = (typed: Word, unit: Word) =>
  typed.exact === unit.exact || (typed.exact === typed.plain && typed.plain === unit.plain);
const startsWith = (typed: readonly Word[], unit: readonly Word[]) =>
  unit.length > 0 && typed.length >= unit.length && unit.every((u, i) => sameWord(typed[i] ?? word(""), u));
const endsWith = (typed: readonly Word[], unit: readonly Word[]) =>
  typed.length >= unit.length && startsWith(typed.slice(typed.length - unit.length), unit);
const is = (w: Word | undefined, ...list: string[]) => w !== undefined && list.some((x) => sameWord(w, word(x)));

/** Chữ thừa ở cuối tin: "… Hà Nội nhé shop", SĐT. "chị", "mình" phải có dấu, kẻo mất chữ của "Cu Chi", "Ho Chi Minh". */
const isTail = (w: Word | undefined) =>
  is(w, "nhé", "nha", "shop", "em", "ạ", "ơi") ||
  w?.exact === word("chị").exact ||
  w?.exact === word("mình").exact ||
  /^\d{8,}$/u.test(w?.raw ?? "");
function trimTail(list: readonly Word[]): Word[] {
  const out = [...list];
  while (isTail(out.at(-1))) out.pop();
  return out;
}

/** Lời chào, lời dặn quanh địa chỉ. "về", "đến", "địa chỉ" mở đầu phần địa chỉ. */
const TALK = [
  "dạ",
  "chị",
  "anh",
  "em",
  "bạn",
  "shop",
  "mình",
  "ơi",
  "cho",
  "ship",
  "gửi",
  "giao",
  "hàng",
  "nhé",
  "nha",
  "ạ",
];
const TAIL = ["nhé", "nha", "ạ", "ơi", "shop", "em", "chị", "mình", "hoặc"].map((w) => word(w).exact);
const LINK = ["hoặc", "hay", "và", "là"];
/** Bỏ lời nhắn khỏi một đoạn của dòng số nhà, đường; đoạn chỉ toàn lời nhắn thì thành rỗng. */
function dropTalk(segment: string): string {
  const typed = segment.split(/\s+/u).map((raw) => ({ raw, w: words(raw)[0] }));
  if (typed.every(({ w }) => w === undefined || is(w, ...TALK, ...LINK))) return "";
  let start = 0;
  while (is(typed[start]?.w, ...TALK)) start++;
  const at = typed[start]?.w;
  const two = is(at, "địa") && is(typed[start + 1]?.w, "chỉ");
  // Gõ không dấu thì "den" có thể là "đền": chỉ bỏ khi trước đó có lời nhắn.
  const opens = two || (is(at, "về", "đến", "tới") && (start > 0 || at?.exact !== at?.plain));
  let from = 0;
  if (opens) {
    from = start + (two ? 2 : 1);
    while (is(typed[from]?.w, "của", "em", "mình", "chị", "anh", "là")) from++;
  }
  let end = typed.length;
  // Chữ cuối phải khớp cả dấu: "lô a" không phải "ạ".
  while (end > from && TAIL.includes(typed[end - 1]?.w?.exact ?? "")) end--;
  return typed
    .slice(from, end)
    .map((t) => t.raw)
    .join(" ")
    .replace(/^[\s:.-]+|[\s:-]+$/gu, "");
}

const PROVINCE_HEAD = /^(tỉnh|thành phố)\s+/iu;
const provinceNames = (u: Unit): Word[][] => {
  const core = words(
    u.name
      .normalize("NFC")
      .replace(PROVINCE_HEAD, "")
      .replace(/^tp\.?\s+/iu, ""),
  );
  const plain = core.map((w) => w.plain).join(" ");
  const short = plain === "ho chi minh" ? ["hcm", "tphcm"] : plain === "ha noi" ? ["hn"] : [];
  return [core, ...short.map((s) => words(s))];
};
const hasProvinceHead = (before: readonly Word[]) =>
  is(before.at(-1), "tỉnh", "tp") || (is(before.at(-1), "phố") && is(before.at(-2), "thành"));

/** Tỉnh nằm ở cuối một đoạn: cả đoạn, có chữ "tỉnh", "TP" đứng trước, hoặc là chữ cuối của tin. */
function provinceAt(typed: readonly Word[], last: boolean, units: readonly Unit[]) {
  const list = trimTail(typed);
  for (const unit of units) {
    for (const name of provinceNames(unit)) {
      if (!endsWith(list, name)) continue;
      const before = list.slice(0, list.length - name.length);
      const headed = hasProvinceHead(before);
      const whole = before.length === 0 || (headed && before.length <= 2 && !is(before[0], "đường"));
      if (whole || headed) return { unit, whole };
      if (!last || is(before.at(-1), "phố", "đường")) continue;
      // Một chữ không dấu ("nguyen hue") thì chưa chắc là tỉnh.
      const exact = name.every((w, i) => list[before.length + i]?.exact === w.exact);
      if (exact || name.length > 1) return { unit, whole: false };
    }
  }
  return undefined;
}

export function findProvince(text: string, units: readonly Unit[]): Unit | undefined {
  const list = segments(text);
  for (let i = list.length - 1; i >= 0; i--) {
    const typed = trimTail(words(list[i] ?? ""));
    if (typed.length === 0) continue;
    const later = list.slice(i + 1).every((s) => trimTail(words(s)).length === 0);
    const found = provinceAt(typed, later, units);
    if (found !== undefined) return found.unit;
  }
  return undefined;
}

type WardKind = "phuong" | "xa" | "dac khu";
/** Loại đơn vị khách ghi trước tên, và tên bắt đầu ở đâu. "thị xã" là cấp cũ, không phải xã. */
function wardHead(list: readonly Word[], i: number): { kind: WardKind; from: number } | undefined {
  const w = list[i];
  if (is(w, "phường") || w?.plain === "p") return { kind: "phuong", from: i + 1 };
  if ((is(w, "xã") || w?.plain === "x") && !is(list[i - 1], "thị")) return { kind: "xa", from: i + 1 };
  if (is(w, "khu") && is(list[i - 1], "đặc")) return { kind: "dac khu", from: i + 1 };
  return undefined;
}
/** Hết tên xã: bắt đầu quận, huyện, tỉnh hay số. "Thành" trong "Bến Thành" thì chưa hết. */
const isStop = (list: readonly Word[], i: number) => {
  const w = list[i];
  return (
    is(w, "quận", "huyện", "tỉnh", "tp", "q", "h") ||
    (is(w, "thành") && is(list[i + 1], "phố")) ||
    (is(w, "thị") && is(list[i + 1], "xã", "trấn")) ||
    /^[qh]?\d/u.test(w?.plain ?? "") ||
    isTail(w)
  );
};

const WARD_HEAD = /^(phường|xã|đặc khu)\s+/iu;
const kindOf = (u: Unit): string =>
  words(WARD_HEAD.exec(u.name.normalize("NFC"))?.[1] ?? "")
    .map((w) => w.plain)
    .join(" ");
const wardName = (u: Unit) => words(u.name.normalize("NFC").replace(WARD_HEAD, ""));

/** Bỏ tên tỉnh ở cuối đoạn: "phường Yên Hòa Hà Nội". */
function cutProvince(typed: readonly Word[], province: Unit | undefined): Word[] {
  const list = trimTail(typed);
  const name = province === undefined ? undefined : provinceNames(province).find((n) => endsWith(list, n));
  return name === undefined ? list : list.slice(0, list.length - name.length);
}

function spots(text: string, province: Unit | undefined) {
  const parts = segments(text).map((s) => cutProvince(words(s), province));
  const named = parts.flatMap((list) =>
    list.flatMap((_, i) => {
      const head = wardHead(list, i);
      return head === undefined || head.from >= list.length ? [] : [{ kind: head.kind, rest: list.slice(head.from) }];
    }),
  );
  // Khách không ghi "phường", "xã": chỉ nhận khi cả đoạn đúng là tên xã.
  const bare = parts.filter((l) => l.length > 0 && !isStop(l, 0) && !l.some((w) => /\d/u.test(w.raw)));
  return { named, bare };
}

/** Các tên đem tìm trong danh mục xã của tỉnh. */
export function wardQueries(text: string, province?: Unit): string[] {
  const { named, bare } = spots(text, province);
  const list = named.length > 0 ? named.map((n) => n.rest) : bare;
  const names = list.map((l) => {
    const end = l.findIndex((_, i) => isStop(l, i));
    return (end === -1 ? l : l.slice(0, end)).map((w) => w.raw).join(" ");
  });
  return [...new Set(names.filter((n) => n !== ""))].slice(0, 4);
}

export function findWard(text: string, units: readonly Unit[], province?: Unit): Unit | undefined {
  const { named, bare } = spots(text, province);
  const found = units.filter((u) => {
    const name = wardName(u);
    if (named.length === 0) return bare.some((l) => l.length === name.length && startsWith(l, name));
    return named.some(({ kind, rest }) => {
      const ends = rest.length === name.length || isStop(rest, name.length);
      return kindOf(u) === kind && startsWith(rest, name) && ends;
    });
  });
  const codes = new Set(found.map((u) => u.code));
  return codes.size === 1 ? found[0] : undefined;
}

/** `load`: không có tỉnh thì mọi tỉnh; có tỉnh thì các xã của tỉnh khớp chữ `q`. */
export async function readAddress(
  message: string,
  load: (parent?: string, q?: string) => Promise<readonly Unit[]>,
): Promise<ReadAddress> {
  const { text, ...found } = splitPhone(message);
  const all = segments(text);
  const lineOf = (drop: (list: Word[]) => boolean) => {
    const kept = all.filter((s) => !drop(words(s)));
    const list = kept.length === 0 ? all : kept;
    const clean = list.map(dropTalk).filter((x) => x !== "");
    return (clean.length === 0 ? list : clean).join(", ").slice(0, LINE_MAX);
  };
  const none = { ...found, provinceCode: "", wardCode: "" };
  try {
    const provinces = await load();
    const province = findProvince(text, provinces);
    if (province === undefined) return { line: lineOf(() => false), ...none, missing: "province" };
    const isProvince = (l: Word[]) => provinceAt(l, false, [province])?.whole === true;
    const lists = await Promise.all(wardQueries(text, province).map((q) => load(province.code, q)));
    const ward = findWard(text, lists.flat(), province);
    if (ward === undefined)
      return { ...found, line: lineOf(isProvince), provinceCode: province.code, wardCode: "", missing: "ward" };
    const isWard = (l: Word[]) => {
      const head = wardHead(l, 0);
      const name = wardName(ward);
      const rest = l.slice(head?.from ?? 0);
      return rest.length === name.length && startsWith(rest, name);
    };
    return {
      ...found,
      line: lineOf((l) => isProvince(l) || isWard(l)),
      provinceCode: province.code,
      wardCode: ward.code,
      wardName: ward.name,
      missing: null,
    };
  } catch {
    return { line: lineOf(() => false), ...none, missing: "units" };
  }
}
