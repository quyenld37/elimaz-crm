// Chọn màn mẫu theo tham số URL (Task 715): huong, man, tt; bố cục C thêm mo (mở sẵn dòng đầu ở khung danh sách – chi
// tiết, hoặc mo=<id> từ địa chỉ trang khi bấm) và hl (Sản phẩm: mở sẵn hộp sửa hàng loạt).
import { ChatScreen } from "./ChatScreen";
import { CustomerScreen } from "./CustomerScreen";
import type { Huong, Man, TrangThai } from "./data";
import { OrdersScreen } from "./OrdersScreen";
import { ProductScreen } from "./ProductScreen";
import { ProductsDesk } from "./ProductsDesk";
import { Shell } from "./Shell";

export const HUONG: readonly Huong[] = ["a", "b", "c"];
export const MAN: readonly Man[] = ["don", "khach", "sp", "chat"];
/** Màn chỉ vẽ trạng thái thường (thêm 18/12 để xem màu toàn cảnh). */
export const CHI_THUONG: readonly Man[] = ["chat"];
export const TRANG_THAI: readonly TrangThai[] = ["thuong", "rong", "loi", "tai"];

const TITLE: Record<Man, string> = { don: "Đơn hàng", khach: "Khách hàng", sp: "Sản phẩm", chat: "Chat" };

function oneOf<T extends string>(list: readonly T[], v: string | null): T {
  return list.find((x) => x === v) ?? list[0] ?? fail();
}

function fail(): never {
  throw new Error("danh sách rỗng");
}

export interface Params {
  huong: Huong;
  man: Man;
  tt: TrangThai;
  mo?: boolean;
  hl?: boolean;
}

export function readParams(search: string): Params {
  const q = new URLSearchParams(search);
  return {
    huong: oneOf(HUONG, q.get("huong")),
    man: oneOf(MAN, q.get("man")),
    tt: oneOf(TRANG_THAI, q.get("tt")),
    mo: q.has("mo"),
    hl: q.has("hl"),
  };
}

/** Bộ màu thử trên bố cục C (chủ shop 18/12 chốt navy): goc là màu C ban đầu. */
export const MAU = ["goc", "bien", "ngoc", "navy"] as const;
export type Mau = (typeof MAU)[number];

export function readMau(search: string): Mau {
  return oneOf(MAU, new URLSearchParams(search).get("mau"));
}

export function MauApp({ huong, man, tt, mo = false, hl = false }: Params) {
  const c = huong === "c";
  return (
    <Shell huong={huong} active={man} title={TITLE[man]}>
      {man === "don" && <OrdersScreen huong={huong} tt={tt} mo={mo} />}
      {man === "khach" && <CustomerScreen huong={huong} tt={tt} mo={mo} />}
      {man === "sp" &&
        (c ? (
          <ProductsDesk tt={tt} start={hl ? "hangloat" : mo || tt !== "thuong" ? "mo" : "bang"} />
        ) : (
          <ProductScreen huong={huong} tt={tt} />
        ))}
      {man === "chat" && <ChatScreen />}
    </Shell>
  );
}
