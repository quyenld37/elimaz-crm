// Thanh thao tác hàng loạt (Task 569, mockup mục 4; sửa ở Task 684 theo docs/mockups/ux-1212 a-chon-nhieu, b-gui-hang):
// hiện khi có dòng được chọn, nói số đã chọn, các việc chạy cho nhóm, Bỏ chọn. Chỉ hiện nút làm được: màn không đưa
// việc người xem không có quyền; việc có `count` = 0 (không mục nào làm được) không hiện; `count` nhỏ hơn số đã chọn
// thì nút ghi "k/n". Việc ít dùng (`more`) vào ⋯. Không còn chữ lý do dưới nút (lý do nói trong khung làm việc).
// Điện thoại < 760 px: thanh nổi ở đáy (trên tab bar), dòng 1 số đã chọn + Bỏ chọn, dòng 2 các nút; khoảng đệm cùng
// cao để thanh không che dòng cuối. Điện thoại chỉ giữ 2 nút chính, phần còn lại vào ⋯ (sửa 12/12).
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
      <section className="ui-bulk" aria-label="Thao tác hàng loạt">
        <div className="ui-bulk-top">
          <b aria-live="polite">{`${String(count)} ${noun} đã chọn`}</b>
          {rest.length > 0 && (
            <span className={main.length > 2 ? "ui-bulk-more ui-bulk-more-wide" : "ui-bulk-more"}>
              <ActionMenu label={`Thao tác khác cho ${String(count)} ${noun}`} disabled={busy} items={menu(rest)} />
            </span>
          )}
          {/* Điện thoại: nút chính thứ 3 trở đi (ẩn bằng CSS) vào ⋯ cùng việc ít dùng. */}
          {main.length > 2 && (
            <span className="ui-bulk-more ui-bulk-more-phone">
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
        <div className="ui-bulk-acts">
          {main.map((a) => {
            const k = share(a, count);
            return (
              <Button key={a.label} size="sm" variant={a.variant ?? "secondary"} disabled={busy} onClick={a.onClick}>
                {a.label}
                {k !== "" && (
                  <>
                    {" "}
                    <span className="ui-bulk-k num">{k}</span>
                  </>
                )}
              </Button>
            );
          })}
        </div>
      </section>
      <div className="ui-bulk-pad" aria-hidden="true" />
    </>
  );
}
