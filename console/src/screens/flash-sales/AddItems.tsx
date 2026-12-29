// Thêm món vào đợt nháp: chọn sản phẩm, tích màu và size, đặt một giá và số suất cho cả nhóm. Máy chủ nhận từng món một;
// món nào chưa thêm được thì ở lại, có lời báo.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import type { ProductListItem, Variant } from "../../api";
import { errorMessage } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  ErrorBlock,
  Labeled,
  LoadingLines,
  Money,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Suggest,
  useDebounced,
} from "../../shared/khung";
import { ItemFields } from "./ItemFields";
import { addItem, productQuery, productsQuery, reloadFlash } from "./flashApi";
import { EMPTY_ITEM, itemErrors, readItem } from "./flashRules";

const nameOf = (v: Variant) => [v.color, v.size].filter((x) => x !== "").join(" / ") || v.sku;

export function AddItems({ saleId, has, onClose }: { saleId: string; has: ReadonlySet<string>; onClose: () => void }) {
  const qc = useQueryClient();
  const [text, setText] = useState("");
  const q = useDebounced(text.trim());
  const found = useQuery(productsQuery(q));
  const [product, setProduct] = useState<ProductListItem | null>(null);
  const detail = useQuery({ ...productQuery(product?.id ?? ""), enabled: product !== null });
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [d, setD] = useState(EMPTY_ITEM);
  const [tried, setTried] = useState(false);
  const [step, setStep] = useState<number | null>(null);
  const [failed, setFailed] = useState<ReadonlyMap<string, string>>(new Map());
  const write = useWriteAction(addItem);
  const busy = step !== null;

  const variants = (detail.data?.variants ?? []).filter((v) => v.status === "active");
  const free = variants.filter((v) => !has.has(v.id));
  const picked = free.filter((v) => ticked.has(v.id));
  const errors = itemErrors(
    d,
    picked.map((v) => v.price),
  );
  const shown = tried && picked.length > 0 ? errors : {};

  const add = async () => {
    setTried(true);
    if (picked.length === 0 || Object.keys(errors).length > 0) return;
    const bad = new Map<string, string>();
    for (const [i, v] of picked.entries()) {
      setStep(i + 1);
      const r = await write.run({ id: saleId, variantId: v.id, ...readItem(d) });
      if (!r.ok) bad.set(v.id, errorMessage(r.error));
    }
    setStep(null);
    setFailed(bad);
    setTicked(new Set(bad.keys()));
    reloadFlash(qc);
    const done = picked.length - bad.size;
    if (done > 0) toast.success(`Đã thêm ${String(done)} món`);
    if (bad.size === 0) onClose();
  };

  return (
    <Popup
      icon={Plus}
      size="lg"
      title="Thêm món"
      text="Chọn sản phẩm rồi tích màu và size cần bán"
      busy={busy}
      dirty={product !== null}
      onClose={onClose}
    >
      <PopupBody>
        <Labeled id="fs-tim" label="Sản phẩm *" error={tried && product === null ? "Chọn một sản phẩm" : undefined}>
          <Suggest
            id="fs-tim"
            aria-label="Tìm sản phẩm"
            look="search"
            placeholder="Tìm theo tên hoặc mã"
            disabled={busy}
            value={text}
            onValue={setText}
            items={found.isError ? [] : found.data?.items}
            loading={found.isFetching}
            empty={found.isError ? errorMessage(found.error) : "Không có sản phẩm nào khớp"}
            itemKey={(p) => p.id}
            render={(p) => (
              <span className="min-w-0">
                <span className="line-clamp-2">{p.name}</span>
                <span className="block text-xs text-muted-foreground">
                  {p.code} · {p.variantCount} màu và size
                </span>
              </span>
            )}
            onPick={(p) => {
              setText("");
              setProduct(p);
              setTicked(new Set());
              setFailed(new Map());
            }}
          />
        </Labeled>
        {product !== null && (
          <section className="flex flex-col gap-3">
            <div className="flex items-center justify-between gap-3">
              <h3 className="line-clamp-2 min-w-0 font-semibold">{product.name}</h3>
              {free.length > 0 && (
                <Button
                  variant="outline"
                  className="shrink-0 max-md:h-11"
                  disabled={busy}
                  onClick={() => {
                    setTicked(new Set(picked.length === free.length ? [] : free.map((v) => v.id)));
                  }}
                >
                  {picked.length === free.length ? "Bỏ chọn" : "Chọn hết"}
                </Button>
              )}
            </div>
            {detail.isError ? (
              <ErrorBlock error={detail.error} what="màu và size" onRetry={() => void detail.refetch()} />
            ) : detail.data === undefined ? (
              <LoadingLines n={3} />
            ) : variants.length === 0 ? (
              <p className="text-muted-foreground">Sản phẩm này không còn màu, size nào đang bán.</p>
            ) : (
              <ul className="grid max-h-64 gap-2 overflow-y-auto sm:grid-cols-2">
                {variants.map((v) => (
                  <li key={v.id}>
                    <Label className="min-h-11 cursor-pointer gap-3 rounded-lg border px-3 py-2 font-normal has-disabled:cursor-default has-disabled:opacity-60 has-data-[state=checked]:border-primary has-data-[state=checked]:bg-primary-soft">
                      <Checkbox
                        checked={has.has(v.id) || ticked.has(v.id)}
                        disabled={busy || has.has(v.id)}
                        onCheckedChange={(on) => {
                          const next = new Set(ticked);
                          if (on === true) next.add(v.id);
                          else next.delete(v.id);
                          setTicked(next);
                        }}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words">{nameOf(v)}</span>
                        {has.has(v.id) && <span className="block text-xs">Đã có trong đợt</span>}
                        {failed.has(v.id) && <span className="block text-xs text-destructive">{failed.get(v.id)}</span>}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        <Money value={v.price} />
                      </span>
                    </Label>
                  </li>
                ))}
              </ul>
            )}
            {tried && picked.length === 0 && failed.size === 0 && (
              <p className="text-destructive">Tích ít nhất một màu, size.</p>
            )}
          </section>
        )}
        <ItemFields
          d={d}
          errors={shown}
          disabled={busy}
          onChange={(patch) => {
            setD({ ...d, ...patch });
          }}
        />
        {failed.size > 0 && (
          <PopupError>Còn {failed.size} món chưa thêm được. Xem lý do ở từng món rồi bấm lại.</PopupError>
        )}
      </PopupBody>
      <PopupFooter
        confirm={
          busy
            ? `Đang thêm ${String(step)}/${String(picked.length)}`
            : picked.length === 0
              ? "Thêm món"
              : `Thêm ${String(picked.length)} món`
        }
        icon={Plus}
        busy={busy}
        onCancel={onClose}
        onConfirm={() => void add()}
      />
    </Popup>
  );
}
