// Màn Góp ý /khach/gop-y (kế hoạch M5 Task 461, M5-49; mockup docs/mockups/m5/feedback.html trạng thái A, C; HV22).
// Máy chủ trả mới nhất trước, lọc một trạng thái, một chủ đề, một khách (?khach=<mã khách>, từ khối Góp ý của hồ sơ).
// Số trên nhãn đếm cả shop (countFeedback, Task 486); liên kết hồ sơ ghi mã KH. API không trả lý do không gắn hồ sơ:
// màn không vẽ chữ đó (Task 461 Quyết định 3). Nội dung khách gõ hiện bằng chữ thuần (React tự thoát), không ghi log.
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  countFeedback,
  listFeedback,
  type Feedback,
  type FeedbackPage,
  type FeedbackState,
  type FeedbackTopic,
} from "../../api";
import { ApiError, unwrap } from "../../app/errors";
import { shortTime } from "../../app/time";
import {
  type DataColumn,
  DataTable,
  Drawer,
  EmptyState,
  ErrorState,
  PageHeader,
  RemovableChip,
  Select,
  ShadButton,
  Stack,
  StatusChip,
  type TabItem,
  Tabs,
} from "../../ui";
import { usePerms } from "../don/orderData";
import { FeedbackPanel } from "./FeedbackPanel";
import { PAGE, countsKey, listKey } from "./feedbackData";
import { STATES, STATE_TEXT, STATE_TONE, TOPICS, TOPIC_TEXT, asTopic, moodText } from "./feedbackRules";
import "../don/don.css";
import "../khach/khach.css";
import "./feedback.css";

export const TEXT_NO_PERMISSION = "Bạn không có quyền xem góp ý của khách.";

const isForbidden = (e: unknown) => e instanceof ApiError && e.status === 403;

function Sender({ f, canCustomer }: { f: Feedback; canCustomer: boolean }) {
  const who = [f.name, f.contact].filter((x) => x !== undefined && x !== "").join(" · ");
  if (who === "" && f.customerId === undefined) return <span className="muted">Không để lại</span>;
  const profile = `Hồ sơ ${f.customerCode ?? f.customerName ?? "khách"}`;
  return (
    <div className="fb-who">
      {who !== "" && (
        <span className="fb-name" title={who}>
          {who}
        </span>
      )}
      {f.customerId === undefined ? (
        <span className="small muted">Không gắn hồ sơ</span>
      ) : canCustomer ? (
        <Link className="cell-a small" to={`/khach/${f.customerId}`}>
          {profile}
        </Link>
      ) : (
        <span className="small">{profile}</span>
      )}
    </div>
  );
}

export function FeedbackList() {
  const perms = usePerms();
  const [params, setParams] = useSearchParams();
  const customerId = params.get("khach") ?? "";
  // K13: "Tất cả" là thẻ đầu và là thẻ mặc định.
  const [state, setState] = useState<FeedbackState | "">("");
  const [topic, setTopic] = useState<FeedbackTopic | "">("");
  const [open, setOpen] = useState<string | null>(null);
  const query = {
    ...(state === "" ? {} : { state }),
    ...(topic === "" ? {} : { topic }),
    ...(customerId === "" ? {} : { customerId }),
    limit: PAGE,
  };
  const list = useInfiniteQuery({
    queryKey: listKey(query),
    // "" là trang đầu (chưa có con trỏ).
    initialPageParam: "",
    getNextPageParam: (last: FeedbackPage) => last.nextCursor,
    queryFn: ({ pageParam }) =>
      unwrap(listFeedback({ query: { ...query, ...(pageParam === "" ? {} : { cursor: pageParam }) } })),
  });
  const rows = list.data?.pages.flatMap((p) => p.items);
  const openRow = rows?.find((f) => f.id === open);
  const counts = useQuery({ queryKey: countsKey, queryFn: () => unwrap(countFeedback()) });
  const filtered = state !== "" || topic !== "" || customerId !== "";
  const canManage = perms.can("customer.feedback.manage");
  const canCustomer = perms.can("customer.read");

  const clearCustomer = () => {
    setParams({}, { replace: true });
  };
  const showAll = () => {
    setState("");
    setTopic("");
    clearCustomer();
  };
  const countOf = (value: FeedbackState | "") => {
    const c = counts.data;
    return c === undefined ? undefined : value === "" ? c.total : c.states.find((x) => x.state === value)?.count;
  };
  const tabs: TabItem[] = [
    { key: "all", label: "Tất cả", count: countOf("") },
    ...STATES.map((s) => ({ key: s, label: STATE_TEXT[s], count: countOf(s) })),
  ];

  const columns: DataColumn<Feedback>[] = [
    {
      key: "at",
      header: "Lúc",
      kind: "date",
      phone: "value",
      cell: (f) => <span className="num small">{shortTime(f.createdAt)}</span>,
    },
    { key: "topic", header: "Chủ đề", phone: "meta", cell: (f) => TOPIC_TEXT[f.topic] },
    {
      key: "mood",
      header: "Mức",
      phone: "hide",
      cell: (f) => <span className={f.mood === undefined ? "muted" : "small"}>{moodText(f.mood)}</span>,
    },
    {
      key: "body",
      header: "Nội dung",
      phone: "title",
      // K12: bấm dòng mở khung bên phải; nút phủ cả dòng (ui/DataTable chưa có onRowClick).
      cell: (f) => (
        <ShadButton
          variant="ghost"
          type="button"
          className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent fb-open clamp2 wrap-any"
          aria-haspopup="dialog"
          onClick={() => {
            setOpen(f.id);
          }}
        >
          {f.body}
        </ShadButton>
      ),
    },
    { key: "from", header: "Người gửi", phone: "hide", cell: (f) => <Sender f={f} canCustomer={canCustomer} /> },
    {
      key: "state",
      header: "Trạng thái",
      phone: "badge",
      cell: (f) => <StatusChip tone={STATE_TONE[f.state]}>{STATE_TEXT[f.state]}</StatusChip>,
    },
  ];

  return (
    <div className="fb-page">
      <Stack gap="lg">
        <PageHeader
          title="Góp ý của khách"
          crumbs={[{ label: "Khách hàng", to: "/khach" }, { label: "Góp ý" }]}
          meta="Khách gửi từ trang “Góp ý cho ELIMAZ” trên website."
        />
        <Stack gap="md">
          <Tabs
            label="Lọc theo trạng thái"
            tabs={tabs}
            value={state === "" ? "all" : state}
            onChange={(k) => {
              setState(STATES.find((s) => s === k) ?? "");
            }}
          />
          <div className="fb-bar">
            <div className="fb-sel">
              <Select
                label="Chủ đề"
                placeholder="Mọi chủ đề"
                value={topic}
                onChange={(v) => {
                  setTopic(asTopic(v));
                }}
                options={TOPICS.map((t) => ({ value: t, label: TOPIC_TEXT[t] }))}
              />
            </div>
            {customerId !== "" && (
              <RemovableChip onRemove={clearCustomer} removeLabel="Bỏ lọc khách">
                Góp ý của một khách
              </RemovableChip>
            )}
          </div>

          {list.isError && isForbidden(list.error) ? (
            <EmptyState title={TEXT_NO_PERMISSION} text="Nhờ Chủ shop cấp quyền xem góp ý cho vai trò của bạn." />
          ) : list.isError ? (
            <ErrorState
              title="Chưa tải được danh sách góp ý."
              error={list.error}
              onRetry={() => {
                void list.refetch();
              }}
            />
          ) : (
            <DataTable
              caption="Góp ý của khách"
              columns={columns}
              rows={rows}
              rowKey={(f) => f.id}
              rowClass={(f) => (f.id === open ? "k-row is-open" : "k-row")}
              loading={list.isPending}
              loadingLabel="Đang tải danh sách góp ý"
              empty={{
                title: filtered ? "Chưa có góp ý nào trong mục này" : "Chưa có góp ý nào",
                text: filtered ? "Đổi bộ lọc trạng thái hoặc chủ đề." : "Góp ý khách gửi từ website sẽ hiện ở đây.",
                ...(filtered ? { action: { label: "Xem tất cả góp ý", onClick: showAll } } : {}),
              }}
              more={
                rows === undefined
                  ? undefined
                  : {
                      shown: rows.length,
                      hasMore: list.hasNextPage,
                      noun: "góp ý",
                      step: PAGE,
                      onMore: () => void list.fetchNextPage(),
                      loading: list.isFetchingNextPage,
                    }
              }
            />
          )}
        </Stack>
      </Stack>

      {openRow !== undefined && (
        <Drawer
          open
          title={`${TOPIC_TEXT[openRow.topic]} · ${moodText(openRow.mood)} · ${shortTime(openRow.createdAt)}`}
          onClose={() => {
            setOpen(null);
          }}
        >
          <div className="stack-sm">
            <p>
              <StatusChip tone={STATE_TONE[openRow.state]}>{STATE_TEXT[openRow.state]}</StatusChip>
            </p>
            <Sender f={openRow} canCustomer={canCustomer} />
            <FeedbackPanel key={openRow.id} f={openRow} canManage={canManage} />
          </div>
        </Drawer>
      )}
    </div>
  );
}
