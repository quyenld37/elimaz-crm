import { useSyncExternalStore } from "react";
import { subscribeMedia } from "../../shared/media";

// Dưới 1000px, menu trái còn mở, bảng không đủ chỗ (tổng tiền, SL bị che): danh sách đổi sang thẻ như điện thoại.
const CARDS = "(width < 1000px)";
const onCards = subscribeMedia(CARDS);
const isCards = () => window.matchMedia(CARDS).matches;

export const useCards = () => useSyncExternalStore(onCards, isCards);
