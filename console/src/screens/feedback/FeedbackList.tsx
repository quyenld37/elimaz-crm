// Màn Góp ý của khách (menu Khách hàng, /khach/gop-y): bảng góp ý, bấm một dòng thì khung phải hiện nội dung đủ, đổi
// trạng thái, ghi chú nội bộ (dựng trên ListDetail như các màn khác). Đọc cần customer.feedback.read; đổi trạng thái, ghi
// chú cần customer.feedback.manage. ?khach=<id>: chỉ góp ý của một khách (từ hồ sơ khách). Máy chủ không báo hiệu
// realtime cho góp ý: màn tự tải lại sau lệnh ghi. Nội dung, liên lạc không ghi log.
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import {
  countFeedback,
  listFeedback,
  updateFeedback,
  type Feedback,
  type FeedbackState,
  type UpdateFeedbackRequest,
} from "../../api";
import { ApiError, listState, unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  DataTable,
  EmptyBlock,
  FilterBar,
  ListDetail,
  LongText,
  Num,
  OneLine,
  PageHeader,
  Section,
  StatusBadge,
  formatDateTime,
  useOpenParam,
  useCursorPages,
  type Column,
} from "../../shared/khung";
import { usePerms } from "../don/orderData";
import { countsKey, headers, listKey, putFeedback, reloadFeedback } from "./feedbackData";
import {
  asTopic,
  moodText,
  nextStates,
  STATE_ACTION,
  STATE_TEXT,
  STATE_TONE,
  STATES,
  TOPIC_TEXT,
  TOPICS,
} from "./feedbackRules";

const MAX_NOTE = 1000;
const ALL = "tat-ca";
const TEXT_CONFLICT = "Góp ý vừa được người khác sửa. Đã tải lại; chữ bạn đang gõ vẫn giữ, bấm Lưu lại.";

const sender = (f: Feedback) => f.customerName ?? f.name ?? "Khách chưa để tên";

export function FeedbackList() {
  const { can } = usePerms();
  const [sp, setSp] = useSearchParams();
  const customerId = sp.get("khach") ?? "";
  const [state, setState] = useState<FeedbackState | "">("");
  const [topic, setTopic] = useState(asTopic(""));
  const [openId, setOpen] = useOpenParam();
  const pages = useCursorPages("gop-y");
  const { size } = pages;
  const [dirty, setDirty] = useState(false);
  const resetPage = pages.reset;

  const counts = useQuery({ queryKey: countsKey, queryFn: () => unwrap(countFeedback()) });
  const query = {
    ...(state === "" ? {} : { state }),
    ...(topic === "" ? {} : { topic }),
    ...(customerId === "" ? {} : { customerId }),
    limit: size,
    ...pages.cursorQuery,
  };
  const list = useQuery({
    queryKey: listKey(query),
    placeholderData: keepPreviousData,
    queryFn: () => unwrap(listFeedback({ query })),
  });
  const rows = list.data?.items ?? [];
  const countOf = (s: FeedbackState | "") =>
    s === "" ? counts.data?.total : (counts.data?.states.find((x) => x.state === s)?.count ?? 0);
  const filtered = topic !== "" || customerId !== "";

  const err = list.error;

  const tabs = (
    <Tabs
      value={state === "" ? ALL : state}
      onValueChange={(v) => {
        setState(STATES.find((s) => s === v) ?? "");
        resetPage();
      }}
    >
      <TabsList
        aria-label="Trạng thái"
        className="max-w-full flex-wrap justify-start group-data-horizontal/tabs:h-auto"
      >
        {(["", ...STATES] as const).map((s) => (
          <TabsTrigger key={s === "" ? ALL : s} value={s === "" ? ALL : s} className="h-7 flex-none gap-1.5 px-2.5">
            {s === "" ? "Tất cả" : STATE_TEXT[s]}
            {countOf(s) !== undefined && (
              <Num
                value={countOf(s) ?? 0}
                className={cn("text-xs", s === state ? "text-primary" : "text-muted-foreground")}
              />
            )}
          </TabsTrigger>
        ))}
      </TabsList>
    </Tabs>
  );

  const filters = (
    <FilterBar>
      <Select
        value={topic === "" ? ALL : topic}
        onValueChange={(v) => {
          setTopic(asTopic(v));
          resetPage();
        }}
      >
        <SelectTrigger className="w-44" aria-label="Chủ đề">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={ALL}>Mọi chủ đề</SelectItem>
          {TOPICS.map((t) => (
            <SelectItem key={t} value={t}>
              {TOPIC_TEXT[t]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {customerId !== "" && (
        <StatusBadge hue="blue" className="h-8 gap-1 pr-1">
          Của một khách
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label="Bỏ lọc theo khách"
            onClick={() => {
              const next = new URLSearchParams(sp);
              next.delete("khach");
              setSp(next, { replace: true });
              resetPage();
            }}
          >
            <X />
          </Button>
        </StatusBadge>
      )}
    </FilterBar>
  );

  const columns: Column<Feedback>[] = [
    {
      key: "luc",
      header: "Lúc",
      width: "w-32",
      className: "text-muted-foreground tabular-nums",
      cell: (f) => <OneLine text={formatDateTime(f.createdAt)} />,
    },
    { key: "cd", header: "Chủ đề", width: "w-36", cell: (f) => <OneLine text={TOPIC_TEXT[f.topic]} /> },
    {
      key: "hl",
      header: "Hài lòng",
      width: "w-44",
      hideBelow: "xl",
      className: "text-muted-foreground",
      cell: (f) => <OneLine text={moodText(f.mood)} />,
    },
    { key: "nd", header: "Nội dung", cell: (f) => <OneLine text={f.body} /> },
    { key: "ng", header: "Người gửi", width: "w-44", cell: (f) => <OneLine text={sender(f)} /> },
    {
      key: "tt",
      header: "Trạng thái",
      width: "w-32",
      cell: (f) => <StatusBadge hue={STATE_TONE[f.state]}>{STATE_TEXT[f.state]}</StatusBadge>,
    },
  ];

  const card = (f: Feedback) => (
    <div className="flex min-w-0 flex-col gap-1.5 rounded-lg border bg-card p-3 text-sm">
      <div className="flex min-w-0 items-center gap-2">
        <span className="font-medium">{TOPIC_TEXT[f.topic]}</span>
        <span className="text-xs text-muted-foreground">{formatDateTime(f.createdAt)}</span>
        <StatusBadge hue={STATE_TONE[f.state]} className="ml-auto">
          {STATE_TEXT[f.state]}
        </StatusBadge>
      </div>
      <OneLine text={f.body} />
      <OneLine text={sender(f)} className="text-xs text-muted-foreground" />
    </div>
  );

  return (
    <ListDetail
      rows={rows}
      rowId={(f) => f.id}
      openId={openId}
      onOpen={(id) => {
        setDirty(false);
        setOpen(id);
      }}
      noun="Góp ý"
      dirty={dirty}
      wide={
        <>
          <PageHeader
            title="Góp ý của khách"
            aside={counts.data === undefined ? "Đang tải" : `${String(counts.data.total)} góp ý`}
          />
          {tabs}
          {filters}
          <DataTable
            columns={columns}
            rows={rows}
            rowId={(f) => f.id}
            noun="góp ý"
            state={listState(list)}
            onRetry={() => void list.refetch()}
            requestId={err instanceof ApiError ? err.requestId : undefined}
            empty={
              filtered || state !== ""
                ? { title: "Không có góp ý nào khớp bộ lọc" }
                : { title: "Chưa có góp ý nào", text: "Góp ý khách gửi từ trang web hiện ở đây." }
            }
            card={card}
            pager={pages.pager(list, rows.length, state === "" && !filtered ? counts.data?.total : undefined)}
          />
        </>
      }
      compactHead={
        <div className="flex shrink-0 flex-col gap-2 border-b p-3">
          <h1 className="text-lg font-semibold max-md:sr-only">Góp ý của khách</h1>
          {tabs}
        </div>
      }
      compactRow={(f) => (
        <div className="flex min-w-0 flex-col gap-1 px-3 py-2.5 text-sm">
          <div className="flex min-w-0 items-center gap-2">
            <OneLine text={TOPIC_TEXT[f.topic]} className="font-medium" />
            <StatusBadge hue={STATE_TONE[f.state]} className="ml-auto">
              {STATE_TEXT[f.state]}
            </StatusBadge>
          </div>
          <OneLine text={f.body} className="text-xs text-muted-foreground" />
        </div>
      )}
      detail={(id, row) =>
        row === undefined ? (
          <div className="p-5">
            <EmptyBlock title="Góp ý không có trên trang đang xem" text="Đổi bộ lọc hoặc trang để tìm góp ý này." />
          </div>
        ) : (
          <FeedbackPanel
            key={id}
            f={row}
            canManage={can("customer.feedback.manage")}
            canCustomer={can("customer.read")}
            onDirty={setDirty}
          />
        )
      }
    />
  );
}

const sendUpdate = (key: string, r: { id: string; body: UpdateFeedbackRequest }) =>
  unwrap(updateFeedback({ path: { id: r.id }, body: r.body, headers: headers(key) }));

function FeedbackPanel({
  f,
  canManage,
  canCustomer,
  onDirty,
}: {
  f: Feedback;
  canManage: boolean;
  canCustomer: boolean;
  onDirty: (d: boolean) => void;
}) {
  const qc = useQueryClient();
  const [note, setNote] = useState(f.note ?? "");
  const [conflict, setConflict] = useState(false);
  const act = useWriteAction(sendUpdate);
  const noteDirty = note !== (f.note ?? "");

  const run = async (body: Omit<UpdateFeedbackRequest, "version">) => {
    setConflict(false);
    const r = await act.run({ id: f.id, body: { version: f.version, ...body } });
    if (r.ok) {
      putFeedback(qc, r.data);
      if (body.note !== undefined) onDirty(false);
    } else if (r.error instanceof ApiError && r.error.code === "version_conflict") {
      setConflict(true);
      void reloadFeedback(qc);
    }
  };

  const rows: [string, string][] = [
    ["Mức hài lòng", moodText(f.mood)],
    ["Liên hệ", f.contact ?? "—"],
    ["Mã đơn", f.orderRef ?? "—"],
    ["Trang", f.page ?? "—"],
    ["Thiết bị", f.device ?? "—"],
    ["Gửi lúc", formatDateTime(f.createdAt)],
  ];

  return (
    <div className="flex min-w-0 flex-col gap-4 p-4 md:p-5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <h2 className="min-w-0 flex-1 text-xl font-semibold">{TOPIC_TEXT[f.topic]}</h2>
        <StatusBadge hue={STATE_TONE[f.state]}>{STATE_TEXT[f.state]}</StatusBadge>
      </div>
      {canManage && (
        <div className="flex flex-wrap gap-2">
          {nextStates(f.state).map((s) => (
            <Button
              key={s}
              variant={s === "answered" ? "default" : "outline"}
              className="h-ctl"
              disabled={act.pending}
              onClick={() => void run({ state: s })}
            >
              {STATE_ACTION[s]}
            </Button>
          ))}
        </div>
      )}
      {(conflict || act.message !== null) && (
        <Alert variant="destructive">
          <AlertDescription>{conflict ? TEXT_CONFLICT : act.message}</AlertDescription>
        </Alert>
      )}
      <Section title="Nội dung">
        <LongText text={f.body} />
      </Section>
      <Section title="Người gửi">
        <div className="flex min-w-0 flex-col gap-3 text-sm">
          {f.customerId !== undefined && canCustomer ? (
            <Link className="font-medium text-primary wrap-anywhere" to={`/khach?mo=${f.customerId}`}>
              {sender(f)}
              {f.customerCode !== undefined && ` · ${f.customerCode}`}
            </Link>
          ) : (
            <span className="font-medium wrap-anywhere">{sender(f)}</span>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            {rows.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="min-w-0 wrap-anywhere">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Section>
      <Section
        title="Ghi chú nội bộ"
        aside={
          f.updatedByName !== undefined && (
            <span className="text-xs text-muted-foreground">
              Sửa {formatDateTime(f.updatedAt)} · {f.updatedByName}
            </span>
          )
        }
      >
        {canManage ? (
          <div className="flex min-w-0 flex-col gap-2">
            <Textarea
              aria-label="Ghi chú nội bộ"
              maxLength={MAX_NOTE}
              placeholder="Chỉ nhân viên thấy, khách không thấy"
              value={note}
              onChange={(e) => {
                setNote(e.target.value);
                onDirty(e.target.value !== (f.note ?? ""));
              }}
            />
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">
                {note.length}/{MAX_NOTE}
              </span>
              <Button
                size="sm"
                className="ml-auto"
                disabled={!noteDirty || act.pending}
                onClick={() => void run({ note })}
              >
                {act.pending ? "Đang lưu…" : "Lưu ghi chú"}
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm wrap-anywhere text-muted-foreground">{f.note ?? "Chưa có ghi chú."}</p>
        )}
      </Section>
    </div>
  );
}
