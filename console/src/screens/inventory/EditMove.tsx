// Sửa phiếu (?sua=<key>): đọc bản mới nhất của phiếu rồi mở form Nhập kho hay Xuất kho điền sẵn. Form giữ bản chụp lúc
// mở; người khác vừa sửa thì "Tải lại" đọc bản mới và mở lại form.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getStockMove, type StockMoveDetail } from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { EmptyBlock, ErrorBlock, FullDialog, LoadingLines, failToast, usePerms } from "../../shared/khung";
import { DocForm } from "./DocForm";
import { moveActions } from "./moveActions";

export function EditMove({ moveKey, onClose }: { moveKey: string; onClose: () => void }) {
  const { can } = usePerms();
  const canPost = can("inventory.documents.post");
  const move = useQuery({
    queryKey: queryKey(TOPICS.balance, "move", moveKey),
    queryFn: () => unwrap(getStockMove({ path: { key: moveKey } })),
    refetchOnMount: "always",
  });
  const [copy, setCopy] = useState<{ round: number; data: StockMoveDetail } | null>(null);
  // Không dựng form từ bản cũ trong bộ đệm.
  if (copy === null && move.isFetchedAfterMount && move.isSuccess) setCopy({ round: 0, data: move.data });

  const reload = async () => {
    const r = await move.refetch();
    if (r.data !== undefined && !r.isError) setCopy((c) => ({ round: (c?.round ?? 0) + 1, data: r.data }));
    else failToast("Chưa tải lại được phiếu", r.error);
  };

  const data = copy?.data;
  if (
    data?.documentId !== undefined &&
    data.version !== undefined &&
    moveActions(data, { post: canPost }).includes("edit")
  ) {
    return (
      <DocForm
        key={copy?.round}
        direction={data.direction}
        initial={{ warehouseId: data.warehouseId, party: data.source === "supplier" ? "supplier" : "other" }}
        edit={{ ...data, documentId: data.documentId, version: data.version }}
        onClose={onClose}
        onNew={onClose}
        onView={onClose}
        onReload={() => void reload()}
      />
    );
  }
  const gone = move.error instanceof ApiError && move.error.status === 404;
  return (
    <FullDialog title="Sửa phiếu" text="Sửa các dòng của một phiếu kho" onClose={onClose}>
      <div className="min-h-0 flex-1 overflow-y-auto p-4 md:px-6">
        {data !== undefined || gone ? (
          <EmptyBlock
            title={gone ? "Không tìm thấy phiếu" : "Phiếu này không sửa được"}
            text={
              gone
                ? "Phiếu đã bị xóa hoặc đường link sai."
                : canPost
                  ? "Chỉ phiếu nhập, xuất lập tay mới sửa được."
                  : "Tài khoản của bạn không có quyền sửa phiếu kho."
            }
            action={
              <Button variant="outline" onClick={onClose}>
                Đóng
              </Button>
            }
          />
        ) : move.isError ? (
          <ErrorBlock error={move.error} what="phiếu này" onRetry={() => void move.refetch()} />
        ) : (
          <LoadingLines n={8} />
        )}
      </div>
    </FullDialog>
  );
}
