// Ô tìm một sản phẩm (màu, size) theo mã hoặc tên; chọn xong thì ô trống lại, nơi gọi giữ sản phẩm đã chọn.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { searchVariants, type VariantSearchHit } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Suggest, useDebounced } from "./Suggest";

export function VariantSearch({
  onPick,
  ...input
}: {
  id?: string;
  "aria-label"?: string;
  placeholder: string;
  onPick: (v: VariantSearchHit) => void;
}) {
  const [text, setText] = useState("");
  const typed = text.trim();
  const q = useDebounced(typed);
  // Kết quả còn của chữ trước thì chưa hiện, kẻo Enter chọn nhầm.
  const current = typed !== "" && q === typed;
  const hits = useQuery({
    queryKey: queryKey("catalog.changed", "variant-search", q, 10),
    enabled: q !== "",
    queryFn: () => unwrap(searchVariants({ query: { q, limit: 10 } })),
  });
  return (
    <Suggest
      {...input}
      look="search"
      value={text}
      onValue={setText}
      items={!current || hits.isError ? undefined : hits.data}
      loading={typed !== "" && (!current || hits.isFetching)}
      empty={hits.isError ? "Chưa tìm được sản phẩm. Thử lại sau." : `Không có sản phẩm nào khớp "${q}".`}
      itemKey={(v) => v.variantId}
      render={(v) => (
        <span className="min-w-0">
          <span className="line-clamp-2">{[v.productName, v.color, v.size].filter((x) => x !== "").join(" - ")}</span>
          <span className="block text-xs text-muted-foreground">{v.sku}</span>
        </span>
      )}
      onPick={(v) => {
        setText("");
        onPick(v);
      }}
    />
  );
}
