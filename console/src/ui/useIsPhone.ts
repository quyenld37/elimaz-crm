// Bề ngang điện thoại (<760px, cùng mốc CSS của ui.css): màn đổi cách vẽ (bộ lọc gọn, cột thao tác gom vào "⋯").
import { useSyncExternalStore } from "react";

const PHONE = "(max-width: 759px)";

function subscribe(onChange: () => void): () => void {
  if (typeof window.matchMedia !== "function") return () => undefined;
  const m = window.matchMedia(PHONE);
  m.addEventListener("change", onChange);
  return () => {
    m.removeEventListener("change", onChange);
  };
}

const snapshot = (): boolean => typeof window.matchMedia === "function" && window.matchMedia(PHONE).matches;

export function useIsPhone(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
