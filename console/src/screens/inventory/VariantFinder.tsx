// Ô tìm của phiếu kho: gõ tên, mã để chọn mẫu; máy quét (hay gõ đúng mã rồi Enter) cộng thẳng 1 cái. Sản phẩm Ngừng bán,
// Hết hàng không hiện trong danh sách; gõ đúng mã thì báo một câu.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { TOPICS, queryKey } from "../../app/queryClient";
import { beep } from "../../shared/beep";
import { Suggest, Thumb, failToast, thumbSrc, useDebounced } from "../../shared/khung";
import { listProductRows, type ProductRowApi, type VariantRowApi } from "../../shared/productRows";
import { ALL_STATUSES, blockedText, variantByCode } from "./docProducts";

export function VariantFinder({
  warehouseId,
  verb,
  disabled,
  invalid,
  autoFocus,
  onVariant,
  onProduct,
  onBusy,
  onCode,
  anyStatus = false,
}: {
  warehouseId: string;
  /** "nhập" hay "xuất", đứng trong câu báo. */
  verb: string;
  disabled: boolean;
  invalid: boolean;
  autoFocus: boolean;
  /** Quét trúng một màu, size: cộng 1. */
  onVariant: (p: ProductRowApi, v: VariantRowApi) => void;
  /** Chọn một mẫu nhiều màu, size: mở lưới. */
  onProduct: (p: ProductRowApi) => void;
  /** Còn mã đang tra. */
  onBusy?: (v: boolean) => void;
  /** Có: mã quét đi thẳng ra ngoài, không tra trước (kiểm kho: mất mạng vẫn không rơi lần quét). */
  onCode?: (code: string) => void;
  /** Kiểm kho đếm cả sản phẩm Ngừng bán, Hết hàng. */
  anyStatus?: boolean;
}) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const typed = text.trim();
  const q = useDebounced(typed);
  const at = warehouseId === "" ? {} : { warehouseId };
  const hits = useQuery({
    queryKey: queryKey(TOPICS.product, "doc-search", q, warehouseId, anyStatus),
    enabled: q !== "",
    queryFn: () => listProductRows({ q, status: anyStatus ? ALL_STATUSES : ["draft", "active"], limit: 10, ...at }),
  });
  const current = typed !== "" && q === typed;
  const found = current ? (hits.isError ? [] : hits.data?.items) : undefined;

  const pick = (p: ProductRowApi) => {
    const only = p.variants.length === 1 ? p.variants[0] : undefined;
    if (only === undefined) onProduct(p);
    else add(p, only);
  };
  const add = (p: ProductRowApi, v: VariantRowApi) => {
    const why = anyStatus ? null : blockedText(p, v, verb);
    if (why === null) onVariant(p, v);
    else refuse(why);
  };
  const refuse = (why: string) => {
    beep();
    toast.warning(why);
  };

  // Tra lần lượt theo thứ tự quét; máy quét gõ nhanh hơn máy chủ trả lời.
  const queue = useRef(Promise.resolve());
  const waiting = useRef(0);
  const latest = useRef({ add, onProduct, refuse, onBusy });
  useEffect(() => {
    latest.current = { add, onProduct, refuse, onBusy };
  });
  const lookUp = async (code: string) => {
    try {
      const { items } = await qc.query({
        queryKey: queryKey(TOPICS.product, "doc-code", code, warehouseId),
        staleTime: 10_000,
        queryFn: () => listProductRows({ code, status: ALL_STATUSES, limit: 5, ...at }),
      });
      const hit = variantByCode(items, code);
      if (hit !== undefined) {
        latest.current.add(hit.product, hit.variant);
        return;
      }
      const product = items.find((p) => p.code.toLowerCase() === code.toLowerCase());
      if (product === undefined) latest.current.refuse(`Không có mã ${code}`);
      else {
        const why = blockedText(product, undefined, verb);
        if (why === null) latest.current.onProduct(product);
        else latest.current.refuse(why);
      }
    } catch (error) {
      beep();
      failToast(`Chưa tra được mã ${code}`, error);
    }
  };
  const scan = (code: string) => {
    waiting.current += 1;
    onBusy?.(true);
    queue.current = queue.current.then(async () => {
      await lookUp(code);
      waiting.current -= 1;
      if (waiting.current === 0) latest.current.onBusy?.(false);
    });
  };

  // Chạy trước phím Enter của danh sách: chữ đang gõ là mã quét thì không chọn dòng gợi ý (có thể còn của chữ trước).
  const onKeyDownCapture = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
    const code = e.currentTarget.value.trim();
    const listed = current && code === q ? (found ?? []) : [];
    if (listed.length > 0 && variantByCode(listed, code) === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    if (code === "") return;
    setText("");
    if (onCode === undefined) scan(code);
    else onCode(code);
  };

  return (
    <Suggest
      id="phieu-san-pham"
      aria-label="Tìm sản phẩm"
      aria-invalid={invalid}
      placeholder="Tìm sản phẩm theo tên, mã hoặc quét mã vạch"
      look="search"
      autoFocus={autoFocus}
      disabled={disabled}
      value={text}
      onValue={setText}
      onKeyDownCapture={onKeyDownCapture}
      items={found}
      loading={typed !== "" && (!current || hits.isFetching)}
      empty={hits.isError ? "Chưa tìm được sản phẩm. Thử lại sau." : `Không có sản phẩm nào khớp "${q}".`}
      itemKey={(p) => p.id}
      render={(p) => (
        <span className="flex w-full items-center gap-3">
          <Thumb src={thumbSrc(p.cover)} />
          <span className="min-w-0 flex-1">
            <span className="line-clamp-2 font-medium">{p.name}</span>
            <span className="text-xs text-foreground-mid">
              {p.code} · {p.variants.length} màu, size
            </span>
          </span>
        </span>
      )}
      onPick={(p) => {
        pick(p);
        setText("");
      }}
    />
  );
}
