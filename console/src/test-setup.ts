// Trình duyệt hiểu URL tương đối "/health/live"; Request của Node (dùng trong jsdom) thì không. Trong test jsdom, đặt
// gốc URL của client sinh bằng location.origin của jsdom. Mã chạy thật không cần dòng này.
//
// findBy* và waitFor chờ theo sự kiện; hạn của chúng chỉ là chốt chống treo, không phải tiêu chí đúng/sai. Hạn mặc định
// 1 s của Testing Library quá ngắn khi vitest chạy cả bộ trên máy tải cao (đỏ oan, Task 421), nên đặt 30 s như chốt
// chống treo của test Go; testTimeout trong vite.config.ts rộng hơn để chốt này báo lỗi rõ hơn.
import { configure, fireEvent } from "@testing-library/react";
import { client } from "./api/client.gen";

export const HANG_GUARD_MS = 30_000;

configure({ asyncUtilTimeout: HANG_GUARD_MS });

if (typeof window !== "undefined") client.setConfig({ baseUrl: window.location.origin });

// jsdom thiếu vài API con trỏ, cuộn mà Radix (ô chọn, popup của ui/) gọi; thêm bản rỗng để test chạy (Task 704).
if (typeof window !== "undefined") {
  // Kiểu DOM của TypeScript coi các hàm này luôn có; jsdom thì không, nên gán khi thiếu (Reflect để khỏi ép kiểu).
  const proto = window.Element.prototype;
  const stub = (name: string, fn: () => unknown) => {
    if (!(name in proto)) Reflect.set(proto, name, fn);
  };
  stub("hasPointerCapture", () => false);
  stub("releasePointerCapture", () => undefined);
  stub("setPointerCapture", () => undefined);
  stub("scrollIntoView", () => undefined);
  // Sidebar của shadcn (hooks/use-mobile) nghe matchMedia; jsdom không có. Luôn "không khớp": điện thoại hay máy tính
  // do window.innerWidth quyết (test nào cần điện thoại thì đặt innerWidth hoặc tự giả matchMedia).
  if (typeof window.matchMedia !== "function")
    Reflect.set(window, "matchMedia", (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }));
  if (!("ResizeObserver" in window))
    Reflect.set(window, "ResizeObserver", function ResizeObserver() {
      return { observe: () => undefined, unobserve: () => undefined, disconnect: () => undefined };
    });
}

// Cú bấm thật của trình duyệt gồm pointerdown → mousedown → pointerup → mouseup → click. Component shadcn/ui (Radix: menu,
// tab, ô chọn) phản ứng ở pointerdown/mousedown, nên fireEvent.click của test cũng phát đủ chuỗi đó (Task 704).
if (typeof window !== "undefined") {
  const click = fireEvent.click;
  // Test tự phát pointerdown/pointerup trước (chạm, giữ lâu) thì click là phần cuối của cú chạm đó: không phát lại.
  let pressed: EventTarget | null = null;
  document.addEventListener("pointerup", (e) => (pressed = e.target), true);
  document.addEventListener("pointerdown", () => (pressed = null), true);
  fireEvent.click = (el, init) => {
    if (pressed !== null && pressed === el) {
      pressed = null;
      return click(el, init);
    }
    const base = { button: 0, buttons: 1, ...init };
    fireEvent.pointerDown(el, { pointerType: "mouse", pointerId: 1, isPrimary: true, ...base });
    fireEvent.mouseDown(el, base);
    fireEvent.pointerUp(el, { pointerType: "mouse", pointerId: 1, isPrimary: true, ...base, buttons: 0 });
    fireEvent.mouseUp(el, { ...base, buttons: 0 });
    pressed = null;
    return click(el, init);
  };
}
