// Màn Sự kiện lỗi (kế hoạch M1 Task 330; mockup đã duyệt docs/mockups/m1/su-kien-loi.html, trạng thái A, B). 10 loại
// lỗi nhiều nhất 24 giờ qua từ phần `errors` của GET /api/v1/platform/health (máy chủ gộp theo dấu vân tay, xếp nhiều
// lần nhất trước, nội dung đã che dữ liệu cá nhân). Tự tải lại mỗi 20 s (ADR-42); resync của realtime tải lại mọi
// truy vấn đang mở (app/queryClient.ts).
import { Button as ShadButton } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getPlatformHealth, type ErrorSummary } from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { shortTime } from "../../app/time";
import { Button, DataTable, EmptyState, Notice, PageHeader, Stack, toast, type DataColumn } from "../../ui";
import { clockTime, copyText, countText, errorCopyText, shortId } from "./errorsRules";
import "./errors.css";

/** Chu kỳ tự tải lại (ADR-42). */
export const REFRESH_MS = 20_000;

export const TEXT_EMPTY = "Không có lỗi nào trong 24 giờ qua";
export const TEXT_NO_ACCESS = "Không có quyền";

export function ErrorsPage() {
  const health = useQuery({
    queryKey: queryKey("platform.health"),
    queryFn: () => unwrap(getPlatformHealth()),
    refetchInterval: REFRESH_MS,
  });
  const forbidden = health.error instanceof ApiError && health.error.status === 403;
  // Bị thu quyền khi đang mở (lần tải lại trả 403): không hiện tiếp dữ liệu cũ.
  const rows = forbidden ? [] : (health.data?.errors ?? []);

  return (
    <Stack gap="lg">
      <PageHeader
        title="Sự kiện lỗi"
        crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Sự kiện lỗi" }]}
        meta="10 loại lỗi nhiều nhất 24 giờ qua; lỗi cùng chỗ gộp một dòng. Nội dung đã che SĐT, email."
        actions={
          forbidden ? undefined : (
            <Button
              onClick={() => {
                void health.refetch();
              }}
            >
              Tải lại
            </Button>
          )
        }
      />

      {health.isPending && <p className="muted">Đang tải…</p>}

      {forbidden && (
        <EmptyState
          title={TEXT_NO_ACCESS}
          text="Tài khoản của bạn không được xem Sự kiện lỗi. Cần thì nhờ Chủ shop cấp quyền."
        />
      )}
      {health.isError && !forbidden && <Notice tone="err">{errorMessage(health.error)}</Notice>}

      {health.isSuccess && rows.length === 0 && (
        <EmptyState title={TEXT_EMPTY} text={`Lần kiểm ${clockTime(health.dataUpdatedAt)}.`} />
      )}

      {rows.length > 0 && (
        <DataTable caption="Sự kiện lỗi" columns={COLUMNS} rows={rows} rowKey={(e) => e.fingerprint} />
      )}
    </Stack>
  );
}

/** Nội dung lỗi: cắt 2 dòng, bấm thì mở đủ kèm nút chép. Nút chỉ dựng khi mở (nút trong khung đóng không bấm được, kiểu
 * kiểm bố cục thấy nó như nút ẩn bị đè). */
function ErrorMessage({ e }: { e: ErrorSummary }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible className="err-msg mt-1 max-w-160" open={open} onOpenChange={setOpen}>
      {!open && (
        <CollapsibleTrigger asChild>
          <ShadButton
            variant="ghost"
            className="h-auto min-h-tap justify-start gap-1 px-0 hover:bg-transparent aria-expanded:bg-transparent active:not-aria-[haspopup]:translate-y-0 w-full font-normal text-muted-foreground hover:text-muted-foreground"
          >
            <span className="clamp2 small text-left whitespace-normal">{e.message}</span>
          </ShadButton>
        </CollapsibleTrigger>
      )}
      <CollapsibleContent>
        {open && (
          <>
            <p className="small wrap-any">{e.message}</p>
            <Button
              size="sm"
              variant="text"
              onClick={() => {
                void copyText(errorCopyText(e)).then((ok) => {
                  toast(ok ? "Đã chép mã và nội dung lỗi." : "Chưa chép được: trình duyệt không cho phép.");
                });
              }}
            >
              Chép mã và nội dung
            </Button>
          </>
        )}
      </CollapsibleContent>
    </Collapsible>
  );
}

const COLUMNS: readonly DataColumn<ErrorSummary>[] = [
  {
    key: "error",
    header: "Lỗi",
    phone: "title",
    grow: true,
    cell: (e) => (
      <>
        <b className="wrap-any">{e.name}</b>
        <span className="xs muted"> · {shortId(e.fingerprint)}</span>
        {e.message !== "" && <ErrorMessage e={e} />}
      </>
    ),
  },
  { key: "role", header: "Tiến trình", phone: "meta", cell: (e) => e.role },
  {
    key: "count",
    header: "Số lần",
    kind: "number",
    // Điện thoại: dòng "Số lần · N" (có nhãn), không số trơn bên phải.
    cell: (e) => <b className="num">{countText(e.count)}</b>,
  },
  {
    key: "first",
    header: "Lần đầu",
    kind: "date",
    phone: "hide",
    cell: (e) => <span className="num nowrap">{shortTime(e.firstSeenAt)}</span>,
  },
  {
    key: "last",
    header: "Lần cuối",
    kind: "date",
    cell: (e) => <span className="num nowrap">{shortTime(e.lastSeenAt)}</span>,
  },
];
