// Màn Hệ thống — Tệp bị mất (kế hoạch M1 Task 331, ca TP12; mockup đã duyệt docs/mockups/m1/tep-bi-mat.html, trạng
// thái A, B, C). Danh sách tệp lost (listLostFiles) có mã mẫu và nút mở mẫu để tải lại ảnh; "Kiểm lại toàn bộ tệp"
// gọi verifyFiles (useWriteAction: khóa chống trùng, gửi lại cùng khóa). API chỉ trả jobId, không có API hỏi việc đã
// xong: sau khi máy chủ nhận, màn hiện "Đang kiểm" tới khi rời trang; danh sách tự tải lại theo báo hiệu files.file và
// lưới an toàn 20 s của khung (docs/tasks/task-331.md, Quyết định 4).
import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { listLostFiles, verifyFiles, type LostFile } from "../../api";
import { errorMessage, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { TOPICS, queryKey } from "../../app/queryClient";
import { Button, DataTable, EmptyState, Notice, PageHeader, Stack, type DataColumn, Tip } from "../../ui";
import { lostAtText, purposeLabel } from "./lostFilesRules";
import "./lost-files.css";

export const PAGE_SIZE = 50;
export const TEXT_VERIFY = "Kiểm lại toàn bộ tệp";

export function LostFilesPage() {
  const [checking, setChecking] = useState(false);
  const verify = useWriteAction((key: string) => unwrap(verifyFiles({ headers: { "Idempotency-Key": key } })));

  const lost = useInfiniteQuery({
    queryKey: queryKey(TOPICS.file, "lost"),
    // "" là trang đầu (không gửi cursor).
    initialPageParam: "",
    queryFn: ({ pageParam }) =>
      unwrap(listLostFiles({ query: { limit: PAGE_SIZE, ...(pageParam !== "" && { cursor: pageParam }) } })),
    getNextPageParam: (last) => last.nextCursor,
    placeholderData: keepPreviousData,
  });
  const rows = lost.data?.pages.flatMap((p) => p.items) ?? [];

  const start = async () => {
    const r = await verify.run(null);
    if (r.ok) setChecking(true);
  };

  return (
    <Stack gap="lg">
      <PageHeader
        title="Tệp bị mất"
        crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Tệp bị mất" }]}
        meta="Tệp có trong CRM nhưng kho tệp không còn (thường sau khi dựng lại kho tệp). Tải lại ảnh ở mẫu là hết mất."
        actions={
          <Button variant="primary" disabled={checking || verify.pending} onClick={() => void start()}>
            {TEXT_VERIFY}
          </Button>
        }
      />

      {verify.message !== null && <Notice tone="err">{verify.message}</Notice>}
      {checking && (
        <Notice tone="info" title="Đang kiểm toàn bộ tệp…">
          Chạy nền, vài phút với vài nghìn tệp. Có thể rời trang; danh sách tự cập nhật khi xong.
        </Notice>
      )}

      {lost.isPending && <p className="muted">Đang tải…</p>}
      {lost.isError && <Notice tone="err">{errorMessage(lost.error)}</Notice>}
      {lost.isSuccess && rows.length === 0 && (
        <EmptyState
          title="Không có tệp nào bị mất"
          text={`Bấm "${TEXT_VERIFY}" để kiểm ngay; nên kiểm mỗi lần dựng lại kho tệp.`}
        />
      )}

      {rows.length > 0 && (
        <Stack gap="ms">
          <DataTable caption="Tệp bị mất" columns={COLUMNS} rows={rows} rowKey={(f) => f.fileId} />
          {lost.hasNextPage && (
            <div className="more">
              <span>{`Đang hiện ${String(rows.length)} tệp đầu.`}</span>
              <Button variant="text" disabled={lost.isFetchingNextPage} onClick={() => void lost.fetchNextPage()}>
                {`Tải thêm ${String(PAGE_SIZE)}`}
              </Button>
            </div>
          )}
        </Stack>
      )}
    </Stack>
  );
}

function productHref(f: LostFile): string | null {
  return f.productId === undefined ? null : `/san-pham/${f.productId}`;
}

const COLUMNS: readonly DataColumn<LostFile>[] = [
  { key: "purpose", header: "Tệp", phone: "title", cell: (f) => <b>{purposeLabel(f.purpose)}</b> },
  {
    key: "owner",
    header: "Thuộc về",
    phone: "meta",
    cell: (f) => {
      const href = productHref(f);
      return href === null ? (
        "—"
      ) : (
        <Tip text={f.productCode ?? f.productId}>
          <Link className="lf-link" to={href}>
            <span>{f.productCode ?? f.productId}</span>
          </Link>
        </Tip>
      );
    },
  },
  {
    key: "lostAt",
    header: "Phát hiện",
    phone: "value",
    cell: (f) => <span className="num nowrap">{lostAtText(f.lostAt)}</span>,
  },
  {
    key: "action",
    header: <span className="sr-only">Việc cần làm</span>,
    phone: "badge",
    cell: (f) => {
      const href = productHref(f);
      return href === null ? null : <Button to={href}>Mở mẫu để tải lại</Button>;
    },
  },
];
