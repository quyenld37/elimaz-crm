// Trạng thái của cả trang (Task 562, mockup bộ component mục 7; gộp khuôn U4): đang tải (khung xương, chỉ hiện sau
// 0,3 giây), trống lần đầu, lỗi tải (có Thử lại và mã lỗi), không có quyền, không tìm thấy, mất mạng. `PageState` nối
// thẳng một truy vấn TanStack: màn chỉ khai nhãn, cách đếm trống và nội dung khi có dữ liệu.
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "./cn";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, NetworkError, errorMessage } from "../app/errors";
import { Button } from "./Button";
import { Banner, Notice } from "./Notice";

/** Dưới ngưỡng này khung xương không hiện, để màn tải nhanh không nháy. */
// Khung xương đang tải và các trạng thái cả trang (Task 704: kiểu bằng lớp Tailwind theo theme của app, src/app.css).
const SK = "ui-sk h-2.5 rounded-lg bg-surface-strong motion-reduce:animate-none";
const STATE =
  "ui-state grid justify-items-center gap-2 rounded-box border border-dashed border-edge px-6 py-10 text-center [&_h2]:text-md [&_p]:max-w-[48ch]";
const STATE_ERR = "ui-state-err border-buy bg-soft-sale";
const ACTS = "ui-state-acts flex flex-wrap justify-center gap-2";

export const SKELETON_DELAY_MS = 300;

/** true khi `active` đã liên tục đủ `delayMs`; `active` tắt là về false ngay. */
function useAfterDelay(active: boolean, delayMs: number): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (!active) return;
    const t = setTimeout(() => {
      setShown(true);
    }, delayMs);
    return () => {
      clearTimeout(t);
      setShown(false);
    };
  }, [active, delayMs]);
  return active && shown;
}

const WIDTHS = ["50%", "80%", "35%", "65%", "45%", "70%"];

export interface LoadingStateProps {
  /** Đang tải (thường là `query.isPending`). */
  active: boolean;
  /** Câu cho trình đọc màn hình, vd. "Đang tải tồn kho". Không hiện ra mắt. */
  label: string;
  /** table: đúng hình bảng; cards: thẻ; lines: vài dòng chữ. */
  kind?: "table" | "cards" | "lines";
  rows?: number;
  cols?: number;
  delayMs?: number;
}

export function LoadingState({
  active,
  label,
  kind = "table",
  rows = 4,
  cols = 4,
  delayMs = SKELETON_DELAY_MS,
}: LoadingStateProps) {
  const show = useAfterDelay(active, delayMs);
  if (!show) return null;
  return (
    <div role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {kind === "table" && (
        <div className="ui-sk-table grid gap-2" aria-hidden="true">
          {Array.from({ length: rows }, (_, r) => (
            <div
              className="ui-sk-row grid gap-4 border-b border-rule py-2"
              key={r}
              style={{ gridTemplateColumns: `repeat(${String(cols)}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: cols }, (_, c) => (
                <Skeleton className={SK} key={c} style={{ width: WIDTHS[(r + c) % WIDTHS.length] }} />
              ))}
            </div>
          ))}
        </div>
      )}
      {kind === "cards" && (
        <div className="ui-sk-cards grid gap-2" aria-hidden="true">
          {Array.from({ length: rows }, (_, r) => (
            <div className="ui-sk-card grid gap-2 rounded-box border border-rule p-4" key={r}>
              <Skeleton className={SK} style={{ width: WIDTHS[r % WIDTHS.length] }} />
              <Skeleton className={SK} style={{ width: "30%" }} />
            </div>
          ))}
        </div>
      )}
      {kind === "lines" && (
        <div className="ui-sk-lines grid gap-2" aria-hidden="true">
          {Array.from({ length: rows }, (_, r) => (
            <Skeleton className={SK} key={r} style={{ width: WIDTHS[(r + 1) % WIDTHS.length] }} />
          ))}
        </div>
      )}
    </div>
  );
}

export interface EmptyAction {
  label: string;
  /** Có `to` thì là liên kết trong ứng dụng, không thì là nút gọi onClick. */
  to?: string;
  onClick?: () => void;
}

function StateShell({
  title,
  text,
  children,
  tone,
}: {
  title: string;
  text?: ReactNode;
  children?: ReactNode;
  tone?: "err";
}) {
  return (
    // Empty của shadcn/ui (Task 704): trạng thái trống, không quyền, không tìm thấy.
    <Empty className={cn(STATE, tone === "err" && STATE_ERR)}>
      <EmptyHeader>
        <EmptyTitle>
          <h2 className="m-0 font-heading text-md font-bold text-title">{title}</h2>
        </EmptyTitle>
        {text !== undefined && <EmptyDescription className="text-small text-muted-foreground">{text}</EmptyDescription>}
      </EmptyHeader>
      {children !== undefined && <EmptyContent className={ACTS}>{children}</EmptyContent>}
    </Empty>
  );
}

function ActionButton({ action, primary }: { action: EmptyAction; primary: boolean }) {
  const variant = primary ? "primary" : "secondary";
  return action.to !== undefined ? (
    <Button variant={variant} to={action.to}>
      {action.label}
    </Button>
  ) : (
    <Button variant={variant} onClick={action.onClick}>
      {action.label}
    </Button>
  );
}

/** Lần đầu, chưa có gì: một tiêu đề, một câu nói cần gì, tối đa hai nút (nút đầu là việc chính). */
export function EmptyState({
  title,
  text,
  action,
  secondary,
  extra,
}: {
  title: string;
  text?: ReactNode;
  action?: EmptyAction;
  secondary?: EmptyAction;
  /** Nút đã dựng sẵn của màn (vd. nút Tạo khóa mở hộp thoại) thay cho `action`. */
  extra?: ReactNode;
}) {
  const hasActs = action !== undefined || secondary !== undefined || extra !== undefined;
  return (
    <StateShell title={title} text={text}>
      {hasActs && (
        <>
          {action !== undefined && <ActionButton action={action} primary />}
          {secondary !== undefined && <ActionButton action={secondary} primary={false} />}
          {extra}
        </>
      )}
    </StateShell>
  );
}

/** Trống trong một khối (một câu, có thể kèm nút): Empty của shadcn/ui, không tiêu đề. */
export function EmptyNote({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <Empty className={STATE}>
      <EmptyDescription className="text-small text-muted-foreground">{children}</EmptyDescription>
      {extra !== undefined && <EmptyContent className={ACTS}>{extra}</EmptyContent>}
    </Empty>
  );
}

export interface ErrorStateProps {
  /** Lỗi bắt được; câu tiếng Việt lấy qua errorMessage, mã yêu cầu hiện ở dòng nhỏ để gửi kỹ thuật. */
  error?: unknown;
  /** Câu đã có sẵn (vd. báo cáo chạy nền đã đổi lỗi thành chữ): hiện thay cho `errorMessage(error)` (Task 601). */
  message?: string;
  title?: string;
  onRetry?: () => void;
  /** Đang thử lại: khóa nút, chống bấm dồn. */
  retrying?: boolean;
}

export function ErrorState({
  error,
  message,
  title = "Không tải được dữ liệu",
  onRetry,
  retrying = false,
}: ErrorStateProps) {
  const requestId = error instanceof ApiError ? error.requestId : undefined;
  return (
    <Empty className={cn(STATE, STATE_ERR)} role="alert">
      <EmptyHeader>
        <EmptyTitle>
          <h2 className="m-0 font-heading text-md font-bold text-title">{title}</h2>
        </EmptyTitle>
        <EmptyDescription className="text-small text-muted-foreground">
          {message ?? errorMessage(error)}
        </EmptyDescription>
      </EmptyHeader>
      {onRetry !== undefined && (
        <div className={ACTS}>
          <Button variant="secondary" loading={retrying} loadingLabel="Đang thử lại" onClick={onRetry}>
            Thử lại
          </Button>
        </div>
      )}
      {requestId !== undefined && (
        <p className="text-xs text-muted-foreground">Mã lỗi: {requestId} (gửi kỹ thuật nếu lặp lại)</p>
      )}
    </Empty>
  );
}

/** Không có quyền: nói quyền nào thiếu và ai cấp được. */
export function ForbiddenState({ what, permissionName }: { what: string; permissionName?: string }) {
  return (
    <StateShell
      title={`Bạn chưa có quyền ${what}`}
      text={
        permissionName === undefined
          ? "Nhờ Chủ hoặc Quản lý cấp quyền trong Cài đặt › Vai trò."
          : `Nhờ Chủ hoặc Quản lý cấp quyền "${permissionName}" trong Cài đặt › Vai trò.`
      }
    />
  );
}

/** Không tìm thấy: nói đã tìm gì và đường quay về. */
export function NotFoundState({
  title,
  text,
  back,
}: {
  title: string;
  text?: ReactNode;
  back?: { label: string; to: string };
}) {
  return (
    <StateShell title={title} text={text}>
      {back !== undefined && (
        <Button variant="secondary" to={back.to}>
          {back.label}
        </Button>
      )}
    </StateShell>
  );
}

/** true khi trình duyệt báo có mạng; cập nhật theo sự kiện online/offline. */
export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => {
      setOnline(true);
    };
    const off = () => {
      setOnline(false);
    };
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

/** Băng "Mất kết nối" khi máy mất mạng; tắt ngay khi có lại. Màn tự khóa nút lưu bằng `useOnline()`. */
export function OfflineBanner() {
  const online = useOnline();
  if (online) return null;
  return <Banner>Mất kết nối, đang nối lại… Các nút lưu tạm khóa, dữ liệu có thể cũ.</Banner>;
}

/** Phần của kết quả truy vấn TanStack mà PageState cần. */
export interface PageQuery<T> {
  data: T | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  error: unknown;
  refetch: () => unknown;
}

export interface PageStateProps<T> {
  query: PageQuery<T>;
  /** Câu cho trình đọc màn hình lúc đang tải, vd. "Đang tải tồn kho". */
  label: string;
  /** Tên việc cho câu 403 ("xem báo cáo doanh số") và nhãn ErrorState. */
  what: string;
  skeleton?: Pick<LoadingStateProps, "kind" | "rows" | "cols">;
  /** Khi có thì dữ liệu "trống" được tách ra hiện EmptyState. */
  isEmpty?: (data: T) => boolean;
  empty?: { title: string; text?: ReactNode; action?: EmptyAction; secondary?: EmptyAction };
  /** Câu cho 404 (mặc định "Không tìm thấy"). */
  notFound?: { title: string; text?: ReactNode; back?: { label: string; to: string } };
  children: (data: T) => ReactNode;
}

/**
 * Cổng của một màn đọc dữ liệu: đang tải → khung xương; 403 → không có quyền; 404 → không tìm thấy; lỗi khác → hộp lỗi
 * có Thử lại; trống → ô trống; có dữ liệu → `children`. Lỗi tải lại khi đã có dữ liệu cũ: giữ dữ liệu và hiện hộp báo
 * lỗi phía trên (không vẽ như rỗng).
 */
export function PageState<T>({ query, label, what, skeleton, isEmpty, empty, notFound, children }: PageStateProps<T>) {
  const { data } = query;
  if (data === undefined) {
    if (query.isError) {
      const err = query.error;
      if (err instanceof ApiError && err.status === 403) return <ForbiddenState what={what} />;
      if (err instanceof ApiError && err.status === 404) {
        return (
          <NotFoundState
            title={notFound?.title ?? "Không tìm thấy"}
            text={notFound?.text ?? errorMessage(err)}
            back={notFound?.back}
          />
        );
      }
      return (
        <ErrorState
          error={err}
          title={err instanceof NetworkError ? "Mất kết nối máy chủ" : `Không ${what} được`}
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      );
    }
    return <LoadingState active={query.isPending} label={label} {...skeleton} />;
  }
  const staleError = query.isError && (
    <Notice tone="err" title="Chưa làm mới được." action={{ label: "Thử lại", onClick: () => void query.refetch() }}>
      {errorMessage(query.error)} Đang hiện dữ liệu đã tải trước đó.
    </Notice>
  );
  if (isEmpty?.(data) === true && empty !== undefined) {
    return (
      <>
        {staleError}
        <EmptyState {...empty} />
      </>
    );
  }
  return (
    <>
      {staleError}
      {children(data)}
    </>
  );
}
