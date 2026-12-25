// Bảng danh sách ẩn bớt cột theo bề rộng màn.
import { useSyncExternalStore } from "react";
import { subscribeMedia } from "../media";

function watch(query: string) {
  const subscribe = subscribeMedia(query);
  const matches = () => window.matchMedia(query).matches;
  return () => useSyncExternalStore(subscribe, matches);
}
const useNarrow = watch("(width < 1440px)");
const useTight = watch("(width < 1100px)");

export const useTableFit = () => ({ narrow: useNarrow(), tight: useTight() });
