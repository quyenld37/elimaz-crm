// Khối "Khách đáng chú ý" của Tổng quan (Task 700, mockup ux-1612/src/tong-quan.html; chủ shop 16/12: "VIP hay không do
// t quy định và cấu hình"): màn không tự định nghĩa VIP. Hai loại dòng, mỗi loại từ API có sẵn và chỉ khi người xem có
// quyền đọc:
// - Sinh nhật hôm nay: quà sinh nhật chưa trao có birthdayIn = 0 (listBirthdayTodo, promotion.read; cùng lần đọc với ô
//   "Sinh nhật cần nhắn" của Việc cần làm).
// - Khách nhóm "Lâu không mua" (ngưỡng ở Cài đặt nhóm của shop) đã chi nhiều nhất (listCustomers segment=lapsed,
//   sort=total_spent, customer.read).
// Đang tải, lỗi có hình riêng (không vẽ như rỗng); không có dòng nào thì câu trống; không có cả hai quyền thì không
// có khối.
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { listBirthdayTodo, listCustomers } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { EmptyState, ErrorState, LoadingState, Card, Tip } from "../../ui";
import { shortMoney } from "./HourChart";
import { BIRTHDAY_LIMIT, TODO_REFRESH_MS } from "./TodoBlock";
import { count } from "./format";

export const BIRTHDAY_SHOW = 2;
const DAY_MS = 86_400_000;

interface Props {
  canBirthday: boolean;
  canCustomers: boolean;
  /** Lúc tải số của Tổng quan (tính số ngày chưa mua). */
  at: Date;
}

export function AttentionCustomers({ canBirthday, canCustomers, at }: Props) {
  const bd = useQuery({
    queryKey: queryKey("report.todo.birthday"),
    queryFn: () => unwrap(listBirthdayTodo({ query: { limit: BIRTHDAY_LIMIT } })),
    refetchInterval: TODO_REFRESH_MS,
    enabled: canBirthday,
  });
  const lapsed = useQuery({
    queryKey: queryKey("report.attention.lapsed"),
    queryFn: () => unwrap(listCustomers({ query: { segment: "lapsed", sort: "total_spent", limit: 1 } })),
    enabled: canCustomers,
  });
  const today = (bd.data?.items ?? []).filter((g) => g.birthdayIn === 0).slice(0, BIRTHDAY_SHOW);
  const top = lapsed.data?.items.at(0);
  const loading = (canBirthday && bd.isPending) || (canCustomers && lapsed.isPending);
  const failed = bd.isError ? bd : lapsed.isError ? lapsed : null;
  const title = "Khách đáng chú ý";

  return (
    <Card as="section" className="stack-sm dash-card" aria-label={title}>
      <div className="row-between">
        <h3>{title}</h3>
        <Link to="/khach">Khách hàng</Link>
      </div>
      {loading && <LoadingState active label="Đang tải khách đáng chú ý" kind="lines" rows={2} />}
      {failed !== null && (
        <ErrorState
          error={failed.error}
          title="Không tải được khách đáng chú ý"
          onRetry={() => {
            void failed.refetch();
          }}
        />
      )}
      {!loading && failed === null && today.length === 0 && top === undefined && (
        <EmptyState title="Chưa có khách cần chú ý" text="Sinh nhật hôm nay và khách lâu không mua sẽ hiện ở đây." />
      )}
      {!loading && failed === null && (today.length > 0 || top !== undefined) && (
        <ul className="dash-list" aria-label={title}>
          {today.map((g) => (
            <li key={g.code}>
              <span className="dash-cal" aria-hidden="true">
                <small>{`TH${String(g.month)}`}</small>
                <b>{g.day}</b>
              </span>
              <span className="dash-nm">
                <Tip text={g.fullName}>
                  <Link className="nm" to={`/khach/${g.customerId}`}>
                    {g.fullName}
                  </Link>
                </Tip>
                <span className="xs muted">{`sinh nhật hôm nay · mã ${g.code}`}</span>
              </span>
            </li>
          ))}
          {top !== undefined && (
            <li>
              <span className="dash-nm">
                <Tip text={top.fullName}>
                  <Link className="nm" to={`/khach/${top.id}`}>
                    {top.fullName}
                  </Link>
                </Tip>
                <span className="xs muted">
                  {[
                    "lâu không mua",
                    top.stats.lastOrderAt === undefined
                      ? null
                      : `${count(Math.floor((at.getTime() - Date.parse(top.stats.lastOrderAt)) / DAY_MS))} ngày chưa mua`,
                    `từng chi ${shortMoney(top.stats.totalSpent)}`,
                  ]
                    .filter((x) => x !== null)
                    .join(" · ")}
                </span>
              </span>
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}
