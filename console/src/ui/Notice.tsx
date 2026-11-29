// Thông báo trong trang và băng đầu trang (Task 562, mockup bộ component mục 5). Hộp (Notice) cho một việc ở trong
// trang; băng (Banner) chỉ cho tình trạng cả hệ thống (mạng, kênh hỏng, bảo trì), không dùng cho lỗi một thao tác.
import type { ReactNode } from "react";

export type NoticeTone = "info" | "ok" | "warn" | "err";

export interface NoticeAction {
  label: string;
  onClick: () => void;
}

const ICON: Readonly<Record<NoticeTone, string>> = { info: "i", ok: "✓", warn: "!", err: "!" };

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
    <div className={`ui-notice ui-notice-${tone}`} role={tone === "err" ? "alert" : "status"}>
      <span className="ui-notice-ic" aria-hidden="true">
        {ICON[tone]}
      </span>
      <div>
        {title !== undefined && <b>{title}</b>}
        {title !== undefined && children !== undefined && " "}
        {children}
      </div>
      {(action !== undefined || secondaryAction !== undefined) && (
        <div className="ui-notice-acts">
          {action !== undefined && (
            <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={action.onClick}>
              {action.label}
            </button>
          )}
          {secondaryAction !== undefined && (
            <button type="button" className="ui-btn ui-btn-text ui-btn-sm" onClick={secondaryAction.onClick}>
              {secondaryAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Băng đầu trang, nền xám đậm: tình trạng cả hệ thống. */
export function Banner({ children, action }: { children: ReactNode; action?: NoticeAction }) {
  return (
    <div className="ui-banner" role="status">
      <span>{children}</span>
      {action !== undefined && (
        <button type="button" className="ui-btn ui-btn-text ui-btn-sm ui-banner-act" onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}
