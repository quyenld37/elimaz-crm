// Cột nào hiện, cột nào ghim: mặc định của màn + điều nhân viên đã chỉnh (lưu trên trình duyệt).

/** start: ghim trái; end: ghim phải. */
export type Pin = "start" | "end" | "none";

export interface ColumnSpec<Id extends string = string> {
  id: Id;
  /** Tên trên đầu cột và trong bảng chọn cột. */
  label: string;
  /** Bề rộng (px); cột `flex` thì là bề rộng nhỏ nhất. */
  width: number;
  /** Chiếm phần rộng còn lại. Mỗi bảng đúng một cột, và cột đó phải `locked`. */
  flex?: boolean;
  /** Luôn hiện, không cho ẩn. */
  locked?: boolean;
  /** Mặc định ẩn. */
  optional?: boolean;
  pin?: "start" | "end";
  /** Cột ô tích: luôn đứng đầu, không nằm trong bảng chọn cột. */
  fixed?: boolean;
}

/** Chỉ chứa điều nhân viên đã tự chỉnh, để sau này đổi mặc định thì máy cũ vẫn theo. */
export interface ColumnChoice {
  show: Readonly<Record<string, boolean>>;
  pin: Readonly<Record<string, Pin>>;
}
export const NO_CHOICE: ColumnChoice = { show: {}, pin: {} };

const isPin = (v: unknown): v is Pin => v === "start" || v === "end" || v === "none";
const isBool = (v: unknown): v is boolean => typeof v === "boolean";

function keep<T>(v: unknown, ok: (x: unknown) => x is T): Record<string, T> {
  const out: Record<string, T> = {};
  if (typeof v !== "object" || v === null) return out;
  for (const [k, x] of Object.entries(v)) if (ok(x)) out[k] = x;
  return out;
}

/** Đọc bản đã lưu; hỏng hay lạ thì bỏ phần đó. */
export function parseChoice(raw: string | null): ColumnChoice {
  if (raw === null) return NO_CHOICE;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== "object" || v === null) return NO_CHOICE;
    return {
      show: keep("show" in v ? v.show : null, isBool),
      pin: keep("pin" in v ? v.pin : null, isPin),
    };
  } catch {
    return NO_CHOICE;
  }
}

/** `hiddenNow`: cột màn tự ẩn vì hẹp; nhân viên đã tự bật thì vẫn hiện. */
export function resolveColumns(
  specs: readonly ColumnSpec[],
  choice: ColumnChoice,
  hiddenNow: readonly string[] = [],
): { visibility: Record<string, boolean>; start: string[]; end: string[] } {
  const visibility: Record<string, boolean> = {};
  const start: string[] = [];
  const end: string[] = [];
  for (const c of specs) {
    const always = c.locked === true || c.fixed === true;
    visibility[c.id] = always || (choice.show[c.id] ?? (c.optional !== true && !hiddenNow.includes(c.id)));
    const pin = c.fixed === true ? "start" : (choice.pin[c.id] ?? c.pin);
    if (pin === "start") start.push(c.id);
    if (pin === "end") end.push(c.id);
  }
  return { visibility, start, end };
}
