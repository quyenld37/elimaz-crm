// Khối "Việc cần làm ngay" của Tổng quan (HV12, Task 574, API Task 576 getTodo; Task 700 theo mockup
// docs/mockups/ux-1612/src/tong-quan.html): mỗi việc một ô lớn có biểu tượng, tên, dòng phụ và số; màu theo mức gấp (đỏ:
// tin chưa trả lời, đơn kẹt; vàng: đơn chờ xác nhận, gọi lại; còn lại trắng), bấm mở đúng danh sách. Máy chủ chỉ trả
// mục người gọi có quyền (theo kho, Page được gán), nên màn không tự lọc theo quyền; mục số 0 không hiện. Hai mục ghép ở
// màn từ số đang có của menu (không đổi getTodo): "Đơn chờ xác nhận" là nhãn Mới của countOrders (order.read), "Sinh
// nhật cần nhắn" là số của tab Cần nhắn ở Quà sinh nhật (listBirthdayTodo, promotion.read). Số hiện tại, không theo kỳ;
// tải lại mỗi 60 giây.
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router";
import { countOrders, getTodo, listBirthdayTodo, type Todo } from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import type { MenuKey } from "../../app/menu";
import { Icon } from "../../shell/icons";
import { ErrorState, LoadingState } from "../../ui";
import { count } from "./format";
import { useReportAccess } from "./reportAccess";

export const TODO_REFRESH_MS = 60_000;
/** Số quà đọc tối đa để đếm "Sinh nhật cần nhắn" (giới hạn của listBirthdayTodo); đủ thì hiện "500+". */
export const BIRTHDAY_LIMIT = 500;

type Kind = Todo["items"][number]["kind"] | "pending_confirm" | "birthday_manual";
type Tone = "hot" | "warm" | "plain";

interface KindInfo {
  label: string;
  to: string;
  icon: MenuKey;
  tone: Tone;
  /** Dòng phụ cố định (không có thì không có dòng phụ, trừ gọi lại quá hạn). */
  sub?: string;
}

/** Tên việc, màn làm việc đó (route có thật trong src/screens), biểu tượng và mức gấp; thứ tự là thứ tự hiện. */
export const TODO_KINDS: Readonly<Record<Kind, KindInfo>> = {
  unread_conversations: { label: "Tin nhắn chưa trả lời", to: "/inbox", icon: "chat", tone: "hot" },
  pending_confirm: { label: "Đơn chờ xác nhận", to: "/don?nhom=confirm", icon: "orders", tone: "warm" },
  awaiting_shipment: { label: "Đơn chờ gửi hãng", to: "/don?nhom=pack", icon: "stock", tone: "plain" },
  stuck_shipments: { label: "Đơn kẹt ở hãng", to: "/ops/stuck", icon: "delivery", tone: "hot" },
  callbacks: { label: "Gọi lại khách", to: "/ops/callbacks", icon: "customers", tone: "warm" },
  birthday_manual: {
    label: "Sinh nhật cần nhắn",
    to: "/khuyen-mai/qua-sinh-nhat",
    icon: "promo",
    tone: "plain",
    sub: "mã chưa gửi tự động được",
  },
  review_shipments: { label: "Vận đơn cần soát", to: "/ops/review", icon: "delivery", tone: "plain" },
  discount_approval: { label: "Đơn chờ duyệt giảm giá", to: "/don?nhom=confirm", icon: "orders", tone: "plain" },
  low_stock: { label: "Mẫu sắp hết hàng", to: "/kho/ton", icon: "stock", tone: "plain" },
};

const ORDER: readonly Kind[] = [
  "unread_conversations",
  "pending_confirm",
  "awaiting_shipment",
  "stuck_shipments",
  "callbacks",
  "birthday_manual",
  "review_shipments",
  "discount_approval",
  "low_stock",
];

interface Item {
  kind: Kind;
  count: number;
  overdue?: number;
  /** Đếm chạm giới hạn đọc (chỉ sinh nhật): hiện "500+". */
  capped?: boolean;
}

function subOf(i: Item): string | undefined {
  if (i.kind === "callbacks" && i.overdue !== undefined && i.overdue > 0) return `${count(i.overdue)} lịch đã quá giờ`;
  return TODO_KINDS[i.kind].sub;
}

function TodoTile({ i }: { i: Item }) {
  const k = TODO_KINDS[i.kind];
  const n = i.capped === true ? `${count(i.count)}+` : count(i.count);
  const sub = subOf(i);
  return (
    <li>
      <Link
        className={`todo-tile is-${k.tone}`}
        to={k.to}
        aria-label={`Mở ${k.label}: ${n}${sub === undefined ? "" : `, ${sub}`}`}
      >
        <span className="todo-ic" aria-hidden="true">
          <Icon name={k.icon} size={18} />
        </span>
        <span className="todo-t" aria-hidden="true">
          <span className="todo-l">{k.label}</span>
          {sub !== undefined && <span className="xs muted">{sub}</span>}
        </span>
        <span className="todo-n num" aria-hidden="true">
          {n}
        </span>
      </Link>
    </li>
  );
}

export function TodoBlock() {
  const access = useReportAccess();
  const q = useQuery({
    queryKey: queryKey("report.todo"),
    queryFn: () => unwrap(getTodo()),
    refetchInterval: TODO_REFRESH_MS,
  });
  const canOrders = access.known && access.can("order.read");
  const orders = useQuery({
    queryKey: queryKey("report.todo.orders"),
    queryFn: () => unwrap(countOrders()),
    refetchInterval: TODO_REFRESH_MS,
    enabled: canOrders,
  });
  const canBirthday = access.known && access.can("promotion.read");
  const bd = useQuery({
    queryKey: queryKey("report.todo.birthday"),
    queryFn: () => unwrap(listBirthdayTodo({ query: { limit: BIRTHDAY_LIMIT } })),
    refetchInterval: TODO_REFRESH_MS,
    enabled: canBirthday,
  });
  const items: Item[] = [...(q.data?.items ?? [])];
  const fresh = orders.data?.labels.find((l) => l.label === "new");
  if (canOrders && fresh !== undefined) items.push({ kind: "pending_confirm", count: fresh.count });
  if (canBirthday && bd.data !== undefined) {
    const n = bd.data.items.length;
    items.push({ kind: "birthday_manual", count: n, capped: n >= BIRTHDAY_LIMIT });
  }
  const shown = items.filter((i) => i.count > 0).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  // Ba lần đọc ghép một khối: lần nào đang tải hay lỗi thì nói rõ, không vẽ như "không có việc" (reviewer Task 700).
  const parts = [q, ...(canOrders ? [orders] : []), ...(canBirthday ? [bd] : [])];
  const loading = parts.some((x) => x.isPending);
  const failed = parts.filter((x) => x.isError);
  return (
    <section className="todo stack-sm" aria-label="Việc cần làm ngay">
      <div className="row-between">
        <h3 className="todo-h">Việc cần làm ngay</h3>
        {shown.length > 0 && <span className="xs muted">bấm để mở đúng danh sách</span>}
      </div>
      {loading && <LoadingState active label="Đang tải việc cần làm" kind="lines" rows={1} />}
      {failed.length > 0 && (
        <ErrorState
          error={failed[0]?.error}
          title={shown.length > 0 ? "Chưa tải được một số việc cần làm" : "Không tải được việc cần làm"}
          onRetry={() => {
            for (const x of failed) void x.refetch();
          }}
        />
      )}
      {!loading && failed.length === 0 && shown.length === 0 && (
        <span className="small muted">Không có việc nào cần làm ngay</span>
      )}
      {shown.length > 0 && (
        <ul className="todo-grid">
          {shown.map((i) => (
            <TodoTile key={i.kind} i={i} />
          ))}
        </ul>
      )}
    </section>
  );
}
