// Thông báo trong trang và băng đầu trang (Task 562, mockup bộ component mục 5). Hộp (Notice) cho một việc ở trong
// trang; băng (Banner) chỉ cho tình trạng cả hệ thống (mạng, kênh hỏng, bảo trì), không dùng cho lỗi một thao tác.
import { Alert } from "@/components/ui/alert";
import { Button as ShadButton } from "@/components/ui/button";
import { Button } from "./Button";
import { cn } from "./cn";
import type { ReactNode } from "react";

export type NoticeTone = "info" | "ok" | "warn" | "err";

export interface NoticeAction {
  label: string;
  onClick: () => void;
}

const ICON: Readonly<Record<NoticeTone, string>> = { info: "i", ok: "✓", warn: "!", err: "!" };

const NOTICE: Record<NoticeTone, string> = {
  info: "bg-surface",
  ok: "bg-success-soft",
  warn: "border-warn bg-warn-soft",
  err: "border-danger-text bg-danger-soft",
};
const NOTICE_IC: Record<NoticeTone, string> = { info: "bg-label", ok: "bg-success", warn: "bg-warn", err: "bg-buy" };

export function Notice({
  tone,
  title,
  children,
  action,
  secondaryAction,
}: {
  tone: NoticeTone;
  title?: string;
  children?: ReactNode;
  action?: NoticeAction;
  /** Việc phụ cạnh việc chính (vd. "Thử lại" và "Đóng" của lỗi kết nối, Task 563). */
  secondaryAction?: NoticeAction;
}) {
  return (
    <Alert
      className={cn(
        `ui-notice ui-notice-${tone}`,
        "grid grid-cols-[20px_minmax(0,1fr)_auto] items-start gap-2 rounded-box border border-rule px-3 py-2.5 text-small wrap-anywhere text-ink",
        NOTICE[tone],
      )}
      role={tone === "err" ? "alert" : "status"}
    >
      <span
        className={cn(
          "ui-notice-ic flex size-5 items-center justify-center rounded-full font-body text-xs leading-none font-bold text-paper",
          NOTICE_IC[tone],
        )}
        aria-hidden="true"
      >
        {ICON[tone]}
      </span>
      <div>
        {title !== undefined && <b>{title}</b>}
        {title !== undefined && children !== undefined && " "}
        {children}
      </div>
      {(action !== undefined || secondaryAction !== undefined) && (
        <div className="ui-notice-acts flex flex-wrap items-center gap-1 wrap-normal max-md:col-start-2">
          {action !== undefined && (
            <Button size="sm" onClick={action.onClick}>
              {action.label}
            </Button>
          )}
          {secondaryAction !== undefined && (
            <Button variant="text" size="sm" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </Button>
          )}
        </div>
      )}
    </Alert>
  );
}

/** Băng đầu trang, nền xám đậm: tình trạng cả hệ thống. */
export function Banner({ children, action }: { children: ReactNode; action?: NoticeAction }) {
  return (
    <Alert
      className="ui-banner flex items-center gap-2.5 rounded-box border-0 bg-band px-3.5 py-2 text-small text-paper"
      role="status"
    >
      <span>{children}</span>
      {action !== undefined && (
        <ShadButton
          variant="link"
          size="sm"
          className="ui-banner-act h-auto min-h-tap px-1.5 font-semibold text-paper underline underline-offset-3"
          onClick={action.onClick}
        >
          {action.label}
        </ShadButton>
      )}
    </Alert>
  );
}
