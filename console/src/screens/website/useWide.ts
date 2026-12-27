import { useSyncExternalStore } from "react";
import { subscribeMedia } from "../../shared/media";

const QUERY = "(width >= 1280px)";
const subscribe = subscribeMedia(QUERY);
/** Đủ rộng để danh sách và ô soạn đứng cạnh nhau; hẹp hơn thì ô soạn mở thành khung riêng. */
export const useWide = () => useSyncExternalStore(subscribe, () => window.matchMedia(QUERY).matches);
