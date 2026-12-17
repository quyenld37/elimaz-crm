// Thanh thao tác hàng loạt (Task 569, mockup mục 4; sửa ở Task 684 theo docs/mockups/ux-1212 a-chon-nhieu, b-gui-hang):
// hiện khi có dòng được chọn, nói số đã chọn, các việc chạy cho nhóm, Bỏ chọn. Chỉ hiện nút làm được: màn không đưa
// việc người xem không có quyền; việc có `count` = 0 (không mục nào làm được) không hiện; `count` nhỏ hơn số đã chọn
// thì nút ghi "k/n". Việc ít dùng (`more`) vào ⋯. Không còn chữ lý do dưới nút (lý do nói trong khung làm việc).
// Điện thoại < 760 px: thanh nổi ở đáy (trên tab bar), dòng 1 số đã chọn + Bỏ chọn, dòng 2 các nút; khoảng đệm cùng
// cao để thanh không che dòng cuối. Điện thoại chỉ giữ 2 nút chính, phần còn lại vào ⋯ (sửa 12/12).
import { cn } from "./cn";
import { ActionMenu } from "./ActionMenu";
import { Button } from "./Button";

export interface BulkAction {
  label: string;
  onClick: () => void;
  /** Số mục đã chọn làm được việc này; 0 thì không hiện, nhỏ hơn số đã chọn thì ghi "k/n". Bỏ trống: cả nhóm. */
  count?: number;
  /** Việc ít dùng: vào menu ⋯. */
  more?: boolean;
  variant?: "primary" | "secondary" | "danger-line";
}

export interface BulkBarProps {
  count: number;
  /** Loại đang chọn: "mẫu", "đơn"… */
  noun: string;
  actions: readonly BulkAction[];
  onClear: () => void;
  /** Đang chạy một thao tác: khóa mọi nút. */
  busy?: boolean;
}

/** Chữ k/n của việc a khi chọn n mục; rỗng khi làm được cả nhóm. */
const share = (a: BulkAction, n: number) =>
  a.count === undefined || a.count >= n ? "" : `${String(a.count)}/${String(n)}`;

export function BulkBar({ count, noun, actions, onClear, busy = false }: BulkBarProps) {
  if (count <= 0) return null;
  const doable = actions.filter((a) => a.count === undefined || a.count > 0);
  const main = doable.filter((a) => a.more !== true);
  const rest = doable.filter((a) => a.more === true);
  const menu = (list: readonly BulkAction[]) =>
    list.map((a) => {
      const k = share(a, count);
      return {
        label: k === "" ? a.label : `${a.label} ${k}`,
        onSelect: a.onClick,
        danger: a.variant === "danger-line",
      };
    });
  return (
    <>
      <section
        className={cn(
          "ui-bulk sticky top-0 z-2 flex min-h-14 flex-wrap items-center gap-2 rounded-box border border-primary bg-paper px-4 py-2",
          "max-md:fixed max-md:inset-x-2 max-md:top-auto max-md:bottom-[calc(64px+env(safe-area-inset-bottom,0px))] max-md:z-11 max-md:grid max-md:grid-cols-[minmax(0,1fr)] max-md:gap-y-1 max-md:shadow-pop",
          "[.ui-gallery-bulk_&]:static [.ui-gallery-bulk_&]:shadow-none",
        )}
        aria-label="Thao tác hàng loạt"
      >
        <div className="ui-bulk-top contents max-md:flex max-md:items-center max-md:gap-1 [&>.ui-btn]:order-3 [&>.ui-btn]:ml-auto max-md:[&>.ui-btn]:ml-0">
          <b
            aria-live="polite"
            className="order-0 mr-2 whitespace-nowrap max-md:mr-auto"
          >{`${String(count)} ${noun} đã chọn`}</b>
          {rest.length > 0 && (
            <span className={cn("ui-bulk-more order-2", main.length > 2 && "ui-bulk-more-wide max-md:hidden")}>
              <ActionMenu label={`Thao tác khác cho ${String(count)} ${noun}`} disabled={busy} items={menu(rest)} />
            </span>
          )}
          {/* Điện thoại: nút chính thứ 3 trở đi (ẩn bằng CSS) vào ⋯ cùng việc ít dùng. */}
          {main.length > 2 && (
            <span className="ui-bulk-more ui-bulk-more-phone order-2 hidden max-md:inline-flex">
              <ActionMenu
                label={`Thêm việc cho ${String(count)} ${noun}`}
                disabled={busy}
                items={menu([...main.slice(2), ...rest])}
              />
            </span>
          )}
          <Button size="sm" variant="text" disabled={busy} onClick={onClear}>
            Bỏ chọn
          </Button>
        </div>
        <div className="ui-bulk-acts order-1 flex flex-wrap gap-2 [&>.ui-btn]:whitespace-nowrap max-md:[&>.ui-btn]:flex-auto max-md:[&>.ui-btn:nth-child(n+3)]:hidden">
          {main.map((a) => {
            const k = share(a, count);
            return (
              <Button key={a.label} size="sm" variant={a.variant ?? "secondary"} disabled={busy} onClick={a.onClick}>
                {a.label}
                {k !== "" && (
                  <>
                    {" "}
                    <span className="ui-bulk-k num font-normal text-muted-foreground">{k}</span>
                  </>
                )}
              </Button>
            );
          })}
        </div>
      </section>
      <div className="ui-bulk-pad hidden" aria-hidden="true" />
    </>
  );
}
