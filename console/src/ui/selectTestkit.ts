// Ô chọn của ui/Select là Radix Select (Task 704): danh sách chỉ có trong DOM khi mở, chọn bằng bấm mục. Các hàm dưới
// cho test jsdom làm như người dùng bàn phím (Enter mở, bấm mục, Esc đóng). Ô nhập thường và <select> gốc thì vẫn
// fireEvent.change, nên một màn có cả hai loại ô gọi chung `changeValue`. Danh sách tìm theo `aria-controls` của nút
// (màn có thể có listbox khác, vd danh sách hội thoại).
import { fireEvent, waitFor, within } from "@testing-library/react";

/** Ô chọn có tìm (Combobox của shadcn, Base UI): ô gõ có role combobox, giá trị đã chọn ở `data-value`. */
const combo = (el: HTMLElement) =>
  el instanceof HTMLInputElement && el.getAttribute("role") === "combobox" && el.hasAttribute("data-value");
const native = (el: HTMLElement) =>
  !combo(el) &&
  (el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement);

/** Mục chọn của danh sách: `option` (Select, Combobox) hay `menuitemradio` (menu chọn một, DropdownMenu). */
const ITEM = '[role="option"], [role="menuitemradio"]';
const itemsIn = (list: HTMLElement) => [...list.querySelectorAll<HTMLElement>(ITEM)];
const named = (el: HTMLElement, name: string | RegExp) =>
  typeof name === "string"
    ? el.textContent === name || el.getAttribute("aria-label") === name
    : name.test(el.textContent);

function listOf(trigger: HTMLElement): HTMLElement | null {
  const id = trigger.getAttribute("aria-controls");
  return id === null ? null : document.getElementById(id);
}

function open(trigger: HTMLElement): HTMLElement {
  // Combobox (Base UI) mở khi bấm vào ô; Select (Radix) mở bằng Enter.
  if (trigger.getAttribute("aria-expanded") !== "true")
    if (combo(trigger)) fireEvent.click(trigger);
    else fireEvent.keyDown(trigger, { key: "Enter" });
  const list = listOf(trigger);
  if (list === null) throw new Error(`ô chọn "${trigger.id}" không mở được (đang khóa?)`);
  return list;
}

function close(trigger: HTMLElement): void {
  const list = listOf(trigger);
  if (list !== null && trigger.getAttribute("aria-expanded") === "true")
    fireEvent.keyDown(combo(trigger) ? trigger : list, { key: "Escape" });
}

/** Chọn mục theo tên hiện trên màn. */
export function pickOption(trigger: HTMLElement, name: string | RegExp): void {
  const list = open(trigger);
  const hit = itemsIn(list).find((o) => named(o, name));
  fireEvent.click(hit ?? within(list).getByRole("option", { name }));
}

/** Đặt giá trị: ô nhập / <select> gốc thì fireEvent.change; ô chọn Radix thì mở và bấm mục có `data-value` đúng. */
export function changeValue(el: HTMLElement, value: string): void {
  if (native(el)) {
    fireEvent.change(el, { target: { value } });
    return;
  }
  const opt = itemsIn(open(el)).find((o) => o.getAttribute("data-value") === value) ?? null;
  if (opt === null) {
    close(el);
    throw new Error(`ô chọn không có mục giá trị "${value}"`);
  }
  fireEvent.click(opt);
}

/** Các mục đang có (mở rồi đóng). */
export function optionsOf(trigger: HTMLElement): HTMLElement[] {
  if (trigger instanceof HTMLSelectElement) return [...trigger.querySelectorAll("option")];
  const items = itemsIn(open(trigger));
  close(trigger);
  return items;
}

/** Giá trị các mục đang có (`value` của ô gốc, `data-value` của mục Radix). */
export function optionValues(trigger: HTMLElement): string[] {
  return optionsOf(trigger).map((o) =>
    o instanceof HTMLOptionElement ? o.value : (o.getAttribute("data-value") ?? ""),
  );
}

/** Tên các mục đang có. */
export function optionNames(trigger: HTMLElement): string[] {
  return optionsOf(trigger).map((o) => o.textContent);
}

/** Ô chọn có mục tên `name` chưa (mở rồi đóng); ô gốc thì tìm thẳng trong ô. */
function hasOption(t: HTMLElement, name: string | RegExp): boolean {
  if (native(t)) return within(t).queryByRole("option", { name }) !== null;
  if (t.hasAttribute("disabled")) return false;
  const list = open(t);
  const hit = within(list).queryByRole("option", { name }) !== null || itemsIn(list).some((o) => named(o, name));
  close(t);
  return hit;
}

/**
 * Chờ tới khi ô chọn có mục tên `name` (dữ liệu nạp xong); trả về sau khi đã đóng danh sách. `el` là ô chọn, hoặc
 * khung chứa (hộp thoại…): khi đó thử từng ô chọn trong khung. Hỏi lại theo nhịp 50 ms (waitFor không theo dõi DOM ở
 * đây, vì mở/đóng danh sách chính là một lần đổi DOM).
 */
export async function findOption(el: HTMLElement, name: string | RegExp): Promise<void> {
  await waitFor(
    () => {
      const triggers =
        native(el) || el.getAttribute("role") === "combobox" || el.hasAttribute("aria-haspopup")
          ? [el]
          : within(el).queryAllByRole("combobox");
      if (!triggers.some((t) => hasOption(t, name))) throw new Error(`chưa thấy mục "${String(name)}"`);
    },
    { mutationObserverOptions: { attributes: true, attributeFilter: ["data-select-testkit-never"] } },
  );
}

/** Giá trị đang chọn: `value` của ô gốc, `data-value` của nút ô chọn Radix (ui/Select). */
export function selectedValue(el: HTMLElement): string {
  if (el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement) return el.value;
  if (el instanceof HTMLInputElement && !combo(el)) return el.value;
  return el.getAttribute("data-value") ?? "";
}

/**
 * Ô tích, chọn một, công tắc của ui/ là Checkbox, RadioGroup, Switch của shadcn (nút có `aria-checked`, Task 704): đọc
 * trạng thái được cả ô gốc `<input>` của màn chưa đổi. "mixed" (chọn một phần) trả false.
 */
export function isChecked(el: HTMLElement): boolean {
  if (el instanceof HTMLInputElement) return el.checked;
  return el.getAttribute("aria-checked") === "true";
}

/** Ô tích đang ở trạng thái chọn một phần. */
export function isMixed(el: HTMLElement): boolean {
  if (el instanceof HTMLInputElement) return el.indeterminate;
  return el.getAttribute("aria-checked") === "mixed";
}
