// Ô lọc Sản phẩm: gõ tên, mã để chọn; đang lọc thì ô hiện tên sản phẩm và nút bỏ lọc.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Suggest, useDebounced } from "../../shared/khung";
import { listProductRows, type ProductRowApi } from "../../shared/productRows";
import { ALL_STATUSES } from "./docProducts";
import { productSuggest } from "./productSuggest";

const BOX = "w-full min-w-0 md:w-72";

export function ProductFilter({
  name,
  canSearch,
  onPick,
  onClear,
}: {
  /** Tên sản phẩm đang lọc; "": không lọc. */
  name: string;
  /** Tìm sản phẩm cần quyền xem sản phẩm. */
  canSearch: boolean;
  onPick: (productId: string) => void;
  onClear: () => void;
}) {
  const [text, setText] = useState("");
  const typed = text.trim();
  const q = useDebounced(typed);
  const hits = useQuery({
    queryKey: queryKey(TOPICS.product, "move-search", q),
    enabled: q !== "",
    queryFn: () => listProductRows({ q, status: ALL_STATUSES, limit: 10 }),
  });
  const current = typed !== "" && q === typed;
  if (name !== "") {
    return (
      <div className={`${BOX} flex h-9 items-center gap-1 rounded-lg border border-primary pr-1 pl-3 text-sm`}>
        <span className="min-w-0 flex-1 truncate" title={name}>
          {name}
        </span>
        <Button variant="ghost" size="icon-xs" aria-label="Bỏ lọc sản phẩm" onClick={onClear}>
          <X />
        </Button>
      </div>
    );
  }
  if (!canSearch) return null;
  return (
    <div className={BOX}>
      <Suggest
        id="xnk-san-pham"
        aria-label="Sản phẩm"
        placeholder="Sản phẩm: gõ tên, mã"
        look="search"
        maxLength={100}
        value={text}
        onValue={setText}
        items={current ? (hits.isError ? [] : hits.data?.items) : undefined}
        loading={typed !== "" && (!current || hits.isFetching)}
        {...productSuggest(
          hits.isError,
          q,
          "text-xs [overflow-wrap:anywhere] text-foreground-mid",
          (p: ProductRowApi) => p.code,
        )}
        onPick={(p) => {
          setText("");
          onPick(p.id);
        }}
      />
    </div>
  );
}
