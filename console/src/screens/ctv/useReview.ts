// Bốn nhóm của Cần xem (plan việc 4, 11): đơn máy giữ, đề nghị chờ người thứ hai duyệt, hoa hồng chưa có quy tắc, sổ lệch. Sổ hoa hồng cũng đọc để đếm.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { listAffiliateAttributions, listAffiliateCommissions, listAffiliateReconcileRuns } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { useOpenRequests } from "./ChangeRequests";

const PAGE = 20;

export function useReview() {
  const held = useInfiniteQuery({
    queryKey: queryKey("affiliate", "attributions", "held"),
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      unwrap(
        listAffiliateAttributions({
          query: { reviewStatus: "held", limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
  const missing = useInfiniteQuery({
    queryKey: queryKey("affiliate", "commissions", "missing-rule"),
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      unwrap(
        listAffiliateCommissions({
          query: { missingRule: true, limit: PAGE, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor,
  });
  const requests = useOpenRequests();
  const reconcile = useQuery({
    queryKey: queryKey("affiliate", "reconcile"),
    queryFn: () => unwrap(listAffiliateReconcileRuns()),
  });

  const heldRows = held.data?.pages.flatMap((p) => p.items) ?? [];
  const missingRows = missing.data?.pages.flatMap((p) => p.items) ?? [];
  const last = reconcile.data?.items[0];
  const mismatch = last !== undefined && !last.ok ? last : null;
  // Chưa đọc đủ cả bốn thì chưa có số; còn trang sau thì số kèm dấu "+".
  const ready =
    held.data !== undefined &&
    missing.data !== undefined &&
    requests.data !== undefined &&
    reconcile.data !== undefined;
  const count =
    heldRows.length +
    missingRows.length +
    (requests.data?.total ?? 0) +
    (mismatch === null ? 0 : mismatch.findings.length);
  const more = held.hasNextPage || missing.hasNextPage;
  return {
    held,
    missing,
    requests,
    reconcile,
    heldRows,
    missingRows,
    mismatch,
    locked: reconcile.data?.payoutsLocked === true,
    badge: ready ? { count, text: `${String(count)}${more ? "+" : ""}` } : null,
  };
}

export type Review = ReturnType<typeof useReview>;
