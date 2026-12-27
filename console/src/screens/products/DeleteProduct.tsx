// Hỏi lại trước khi xóa một sản phẩm (plan việc 7): vào "Đã xóa", website gỡ xuống, khôi phục được trong 30 ngày.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";
import { deleteProduct, getProduct } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Thumb,
  failToast,
  formatCount,
  isConflict,
  thumbSrc,
} from "../../shared/khung";
import type { ProductRowApi } from "../../shared/productRows";
import { stockLeft } from "./productRules";
import { fetchProductRow } from "./productRow";

const isGone = (e: unknown) => e instanceof ApiError && e.status === 404;

export function DeleteProduct({
  row,
  canStock,
  onDeleted,
  onClose,
}: {
  row: ProductRowApi;
  canStock: boolean;
  /** Đã xóa (mình hay người khác): bỏ khỏi danh sách. */
  onDeleted: () => void;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  // gcTime 0: mỗi lần mở đọc mới, không lấy version hay số tồn cũ.
  const product = useQuery({
    queryKey: queryKey(TOPICS.product, "delete", row.id),
    queryFn: () => unwrap(getProduct({ path: { id: row.id } })),
    gcTime: 0,
  });
  // Tồn mọi kho, không theo ô lọc Cửa hàng của danh sách.
  const stock = useQuery({
    queryKey: queryKey(TOPICS.balance, "delete", row.id),
    queryFn: () => fetchProductRow(row),
    enabled: canStock,
    gcTime: 0,
  });
  // Giữ version người xem đã thấy: tin báo làm tải lại ngầm không được biến thành xóa đè.
  const [version, setVersion] = useState<number>();
  if (version === undefined && product.data !== undefined && !product.isFetching) setVersion(product.data.version);

  const remove = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(deleteProduct({ path: { id: b.id }, body: { version: b.version }, headers: { "Idempotency-Key": key } })),
  );
  const conflict = isConflict(remove.error);
  const left = stock.data == null ? undefined : stockLeft(stock.data.variants);

  const reload = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: [TOPICS.product] }),
      qc.invalidateQueries({ queryKey: [TOPICS.balance] }),
    ]);
  const gone = () => {
    toast.error("Sản phẩm này đã bị xóa rồi", { id: "san-pham-da-xoa", duration: 10_000 });
    onDeleted();
    void reload();
  };
  // Đang gửi hay chưa rõ kết quả thì chính mình có thể là người vừa xóa.
  const vanished = isGone(product.error) && !remove.pending && remove.error === null;
  useEffect(() => {
    if (vanished) gone();
  });

  const confirm = async () => {
    if (version === undefined) return;
    const r = await remove.run({ id: row.id, version });
    if (!r.ok) {
      if (isGone(r.error)) gone();
      else failToast("Chưa xóa được sản phẩm", r.error);
      return;
    }
    toast.success(`Đã xóa sản phẩm ${row.code}`);
    onDeleted();
    void reload();
  };

  const loadError = product.error ?? stock.error;

  return (
    <Popup
      icon={Trash2}
      tone="danger"
      title="Xóa sản phẩm?"
      text="Website gỡ sản phẩm xuống"
      busy={remove.pending}
      onClose={onClose}
    >
      <PopupBody>
        <div className="flex items-center gap-3">
          <Thumb src={thumbSrc(row.cover)} className="size-14" />
          <div className="min-w-0">
            <p className="line-clamp-2 font-semibold">{product.data?.name ?? row.name}</p>
            <p className="text-xs wrap-anywhere text-foreground-mid tabular-nums">{row.code}</p>
            {canStock &&
              (stock.isPending ? (
                <Skeleton className="mt-1 h-4 w-28" />
              ) : (
                left !== undefined && (
                  <p className="tabular-nums">
                    Còn tồn: <span className="font-semibold">{formatCount(left)}</span>
                  </p>
                )
              ))}
          </div>
        </div>
        <p>
          Sản phẩm chuyển vào mục Đã xóa, khôi phục được trong 30 ngày. Đơn cũ vẫn xem được sản phẩm. Mã vẫn giữ chỗ,
          chưa dùng lại được.
        </p>
        {remove.error !== null && <PopupError>{remove.message}</PopupError>}
        {remove.error === null && loadError !== null && !vanished && <PopupError>{errorMessage(loadError)}</PopupError>}
        {(conflict || (loadError !== null && !vanished)) && (
          <Button
            variant="outline"
            className="self-start"
            onClick={() => {
              remove.reset();
              setVersion(undefined);
              void reload();
            }}
          >
            Tải lại
          </Button>
        )}
      </PopupBody>
      <PopupFooter
        confirm="Xóa sản phẩm"
        icon={Trash2}
        danger
        busy={remove.pending}
        disabled={conflict || version === undefined || (canStock && (stock.isPending || stock.isError))}
        onCancel={onClose}
        onConfirm={() => void confirm()}
      />
    </Popup>
  );
}
