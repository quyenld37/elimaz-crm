// Số khách cần nhắn cạnh mục Quà sinh nhật trên menu. Chưa đọc được số thì không vẽ.
import { useQuery } from "@tanstack/react-query";
import { NavCount } from "../../shared";
import { todoQuery } from "./birthdayApi";

export function GiftNavCount() {
  const n = useQuery({ ...todoQuery, staleTime: 60_000 }).data?.items.length;
  return n === undefined ? null : <NavCount n={n} />;
}
