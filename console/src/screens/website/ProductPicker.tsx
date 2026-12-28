// Ô tìm một sản phẩm đang bán theo tên hoặc mã, cho banner và bộ phối.
import { useQueries, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { listProducts, type ProductListItem } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Suggest, Thumb, thumbSrc, useDebounced } from "../../shared/khung";

export function ProductPicker({
  id,
  label,
  picked,
  disabled = false,
  onPick,
}: {
  id?: string;
  label: string;
  /** Mã các sản phẩm đã chọn: không chọn lại được. */
  picked: readonly string[];
  disabled?: boolean;
  onPick: (p: ProductListItem) => void;
}) {
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const found = useQuery({
    queryKey: queryKey(TOPICS.product, "website-pick", q),
    enabled: q !== "",
    queryFn: () => unwrap(listProducts({ query: { q, limit: 20, status: ["active"] } })).then((r) => r.items),
  });
  return (
    <Suggest
      id={id}
      aria-label={label}
      look="search"
      placeholder="Tìm theo tên hoặc mã sản phẩm"
      disabled={disabled}
      value={text}
      onValue={setText}
      items={text.trim() === "" ? undefined : found.isError ? [] : found.data}
      loading={text.trim() !== "" && found.isFetching}
      empty={found.isError ? errorMessage(found.error) : `Không có sản phẩm đang bán khớp "${q}"`}
      itemKey={(p) => p.id}
      disabledItem={(p) => picked.includes(p.id)}
      render={(p) => (
        <>
          <Thumb src={thumbSrc(p.cover)} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2">{p.name}</span>
            <span className="block text-xs text-muted-foreground">
              {p.code}
              {picked.includes(p.id) && " · đã chọn"}
            </span>
          </span>
        </>
      )}
      onPick={(p) => {
        onPick(p);
        setText("");
      }}
    />
  );
}

/** Ảnh bìa theo mã sản phẩm (mã hàng, không phải id); chưa đọc được hay không có ảnh thì vắng. */
export function useCovers(codes: readonly string[], enabled: boolean): ReadonlyMap<string, string> {
  return useQueries({
    queries: [...new Set(codes)].map((code) => ({
      queryKey: queryKey(TOPICS.product, "website-cover", code),
      enabled,
      staleTime: 300_000,
      queryFn: () =>
        unwrap(listProducts({ query: { code, limit: 1 } })).then((r) => ({
          code,
          src: thumbSrc(r.items.find((p) => p.code === code)?.cover) ?? null,
        })),
    })),
    combine: (rs) =>
      new Map(
        rs.flatMap((r) => (r.data === undefined || r.data.src === null ? [] : [[r.data.code, r.data.src] as const])),
      ),
  });
}
