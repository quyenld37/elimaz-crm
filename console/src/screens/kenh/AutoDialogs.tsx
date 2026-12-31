// Bốn popup sửa việc tự động của một trang: tin chào, trả lời bình luận, nhắn lại khách im lặng, chia hội thoại.
import { useInfiniteQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Hand, MessageCircleReply, Plus, Timer, Trash2, Users } from "lucide-react";
import {
  listPagePosts,
  type AssignableUser,
  type AutoReplyCommentConfig,
  type AutomationRuleConfig,
  type ChannelAccount,
  type FollowUpConfig,
  type GreetingConfig,
  type PageSettings,
  type ReplyTemplate,
} from "../../api";
import { unwrap } from "../../app/errors";
import { queryKey } from "../../app/queryClient";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "cn";
import {
  ErrorBlock,
  INPUT,
  LoadingLines,
  PickField,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  PopupReload,
} from "../../shared/khung";
import {
  ONCE_PER_POST_HOURS,
  POST_IDS_MAX,
  greetingError,
  needsOrder,
  previewAuto,
  privateTextError,
  publicReplyError,
} from "./autoRules";
import { GREETING_MAX_CHARS, REPLIES_MAX, counter } from "./kenhRules";

/** Phần chung của bốn popup. */
export interface AutoDialogProps {
  page: ChannelAccount;
  /** "Lưu" khi đang bật hay chưa bật được (trang chỉ xem), "Lưu và bật" khi đang tắt. */
  confirm: string;
  busy: boolean;
  /** Câu lỗi của lần lưu vừa rồi. */
  error: string | null;
  /** Người khác vừa sửa: chỉ còn tải lại. */
  conflict: boolean;
  onReload: () => void;
  onClose: () => void;
}

const Head = ({ children }: { children: ReactNode }) => (
  <span className="text-small font-semibold text-foreground-mid">{children}</span>
);

function Seen({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <Head>Khách sẽ thấy</Head>
      <div className="flex flex-col items-end gap-2 rounded-lg bg-page p-3">{children}</div>
    </div>
  );
}
const Bubble = ({ children }: { children: ReactNode }) => (
  <p className="max-w-[85%] rounded-lg bg-st-sky-bg px-3 py-2 wrap-break-word whitespace-pre-line">{children}</p>
);

function Failed({ p }: { p: AutoDialogProps }) {
  if (p.error === null) return null;
  return (
    <>
      <PopupError>{p.error}</PopupError>
      {p.conflict && <PopupReload onReload={p.onReload} onClose={p.onClose} />}
    </>
  );
}

export function GreetingDialog({
  config,
  onSave,
  ...p
}: AutoDialogProps & { config: GreetingConfig; onSave: (c: AutomationRuleConfig) => void }) {
  const [text, setText] = useState(config.text);
  const problem = greetingError(text);
  const count = counter(text, GREETING_MAX_CHARS);
  return (
    <Popup
      icon={Hand}
      title="Tin chào khách mới"
      text={`${p.page.name} · gửi một lần khi khách nhắn lần đầu`}
      size="md"
      busy={p.busy}
      dirty={text !== config.text}
      onClose={p.onClose}
    >
      <PopupBody>
        <Field className="gap-1.5" data-invalid={problem !== null}>
          <FieldLabel htmlFor="chao-noi-dung">Nội dung</FieldLabel>
          <Textarea
            id="chao-noi-dung"
            className="min-h-24 resize-none"
            disabled={p.busy}
            aria-invalid={problem !== null}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
            }}
          />
          <span
            className={cn("text-right text-xs tabular-nums", count.over ? "text-destructive" : "text-foreground-mid")}
          >
            {count.text}
          </span>
          {problem !== null && <FieldError>{problem}</FieldError>}
        </Field>
        {text.trim() !== "" && (
          <Seen>
            <Bubble>{previewAuto(text, p.page.name)}</Bubble>
          </Seen>
        )}
        <Failed p={p} />
      </PopupBody>
      <PopupFooter
        confirm={p.confirm}
        busy={p.busy}
        disabled={problem !== null || p.conflict}
        onCancel={p.onClose}
        onConfirm={() => {
          onSave({ ...config, text });
        }}
      />
    </Popup>
  );
}

const DEFAULT_PRIVATE =
  "Dạ chào {ten_khach}, em thấy mình hỏi mẫu trên bài viết. Mình cho em xin chiều cao, cân nặng để em tư vấn size ạ";

export function CommentReplyDialog({
  config,
  fresh,
  templates,
  onSave,
  ...p
}: AutoDialogProps & {
  config: AutoReplyCommentConfig;
  /** Chưa lưu lần nào: gợi ý nhắn riêng luôn, vì câu mẫu dưới bài báo khách xem hộp thư. */
  fresh: boolean;
  templates: readonly ReplyTemplate[];
  onSave: (c: AutomationRuleConfig) => void;
}) {
  const [base] = useState(() => {
    const m = config.privateMessage;
    return {
      lines: config.replies.map((text, i) => ({ key: i, text })),
      secret: fresh || m !== undefined,
      text: m?.text ?? templates.find((t) => t.id === m?.templateId)?.body ?? DEFAULT_PRIVATE,
      some: config.postIds.length > 0,
      posts: config.postIds,
    };
  });
  const [d, setD] = useState(base);
  const [tried, setTried] = useState(false);
  const set = (patch: Partial<typeof base>) => {
    setD((old) => ({ ...old, ...patch }));
  };
  const secretProblem = d.secret ? privateTextError(d.text) : null;
  const postProblem = d.some && d.posts.length === 0 ? "Chọn ít nhất một bài." : null;
  const bad = d.lines.some((l) => publicReplyError(l.text) !== null) || secretProblem !== null || postProblem !== null;

  const save = () => {
    setTried(true);
    if (bad) return;
    onSave({
      kind: config.kind,
      exceptPostIds: config.exceptPostIds,
      includeLive: config.includeLive,
      replies: d.lines.map((l) => l.text.trim()),
      ...(d.secret ? { privateMessage: { text: d.text } } : {}),
      postIds: d.some ? d.posts : [],
      perUserPerPostHours: ONCE_PER_POST_HOURS,
    });
  };

  return (
    <Popup
      icon={MessageCircleReply}
      title="Tự trả lời bình luận"
      text={`${p.page.name} · mỗi khách một lần trên một bài`}
      size="md"
      busy={p.busy}
      dirty={d !== base}
      onClose={p.onClose}
    >
      <PopupBody>
        <div className="flex flex-col gap-2">
          <Head>Câu trả lời dưới bài viết</Head>
          {d.lines.map((l, i) => {
            const problem = tried || l.text !== "" ? publicReplyError(l.text) : null;
            return (
              <Field key={l.key} className="gap-1" data-invalid={problem !== null}>
                <div className="flex gap-2">
                  <Input
                    className={INPUT}
                    aria-label={`Câu ${String(i + 1)}`}
                    aria-invalid={problem !== null}
                    disabled={p.busy}
                    value={l.text}
                    onChange={(e) => {
                      set({ lines: d.lines.map((x) => (x.key === l.key ? { ...x, text: e.target.value } : x)) });
                    }}
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="max-md:size-11"
                    aria-label={`Xóa câu ${String(i + 1)}`}
                    disabled={p.busy || d.lines.length === 1}
                    onClick={() => {
                      set({ lines: d.lines.filter((x) => x.key !== l.key) });
                    }}
                  >
                    <Trash2 />
                  </Button>
                </div>
                {problem !== null && <FieldError>{problem}</FieldError>}
              </Field>
            );
          })}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button
              variant="outline"
              size="sm"
              className="max-md:h-11"
              disabled={p.busy || d.lines.length >= REPLIES_MAX}
              onClick={() => {
                set({ lines: [...d.lines, { key: Math.max(...d.lines.map((l) => l.key)) + 1, text: "" }] });
              }}
            >
              <Plus /> Thêm câu
            </Button>
            <span className="text-xs text-foreground-mid">
              Tối đa 5 câu, gửi thay phiên để Facebook không coi là spam
            </span>
          </div>
        </div>
        <Field className="gap-1.5" data-invalid={secretProblem !== null}>
          <div className="flex items-center gap-2">
            <Switch
              id="bl-nhan-rieng"
              checked={d.secret}
              disabled={p.busy}
              onCheckedChange={(secret) => {
                set({ secret });
              }}
            />
            <FieldLabel htmlFor="bl-nhan-rieng">Nhắn riêng cho khách</FieldLabel>
          </div>
          {d.secret && (
            <Textarea
              aria-label="Tin nhắn riêng"
              className="min-h-20 resize-none"
              disabled={p.busy}
              aria-invalid={secretProblem !== null}
              value={d.text}
              onChange={(e) => {
                set({ text: e.target.value });
              }}
            />
          )}
          {secretProblem !== null && <FieldError>{secretProblem}</FieldError>}
        </Field>
        <PickField
          label="Áp cho"
          empty=""
          value={d.some ? "some" : "all"}
          options={[
            { id: "all", name: "Mọi bài viết" },
            { id: "some", name: "Chỉ các bài đã chọn" },
          ]}
          disabled={p.busy}
          onChange={(v) => {
            set({ some: v === "some" });
          }}
        />
        {d.some && (
          <PostPicker
            pageId={p.page.id}
            picked={d.posts}
            disabled={p.busy}
            onChange={(posts) => {
              set({ posts });
            }}
          />
        )}
        {tried && postProblem !== null && <FieldError>{postProblem}</FieldError>}
        <Failed p={p} />
      </PopupBody>
      <PopupFooter confirm={p.confirm} busy={p.busy} disabled={p.conflict} onCancel={p.onClose} onConfirm={save} />
    </Popup>
  );
}

const postDay = new Intl.DateTimeFormat("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" });

function PostPicker({
  pageId,
  picked,
  disabled,
  onChange,
}: {
  pageId: string;
  picked: readonly string[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
}) {
  const posts = useInfiniteQuery({
    queryKey: queryKey("conversation.posts", pageId),
    queryFn: ({ pageParam }) =>
      unwrap(
        listPagePosts({
          path: { id: pageId },
          query: { limit: 20, ...(pageParam === "" ? {} : { cursor: pageParam }) },
        }),
      ),
    initialPageParam: "",
    getNextPageParam: (last) => last.nextCursor,
  });
  if (posts.data === undefined)
    return posts.isError ? (
      <ErrorBlock error={posts.error} what="bài viết" onRetry={() => void posts.refetch()} />
    ) : (
      <LoadingLines />
    );
  const items = posts.data.pages.flatMap((x) => x.items);
  return (
    <div className="flex flex-col gap-2">
      <Head>Bài đã chọn ({picked.length})</Head>
      {items.length === 0 ? (
        <p className="text-small text-foreground-mid">Chưa có bài nào. Bài hiện ở đây khi có khách bình luận.</p>
      ) : (
        <ul className="max-h-56 divide-y divide-input overflow-y-auto rounded-lg border">
          {items.map((x) => (
            <li key={x.id}>
              <Label className="gap-3 px-3 py-2.5 font-normal max-md:py-3">
                <Checkbox
                  checked={picked.includes(x.externalId)}
                  disabled={disabled || (picked.length >= POST_IDS_MAX && !picked.includes(x.externalId))}
                  onCheckedChange={(on) => {
                    onChange(on === true ? [...picked, x.externalId] : picked.filter((id) => id !== x.externalId));
                  }}
                />
                <span className="min-w-0 flex-1 truncate leading-normal">{x.snippet ?? "Bài không có chữ"}</span>
                {x.postedAt !== undefined && (
                  <span className="text-small text-foreground-mid tabular-nums">
                    {postDay.format(new Date(x.postedAt))}
                  </span>
                )}
              </Label>
            </li>
          ))}
        </ul>
      )}
      {posts.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          className="self-start max-md:h-11"
          disabled={posts.isFetchingNextPage}
          onClick={() => void posts.fetchNextPage()}
        >
          {posts.isFetchingNextPage && <Spinner />} Xem thêm bài
        </Button>
      )}
    </div>
  );
}

const HOURS = Array.from({ length: 23 }, (_, i) => ({ id: String(i + 1), name: `${String(i + 1)} giờ` }));

export function FollowUpDialog({
  config,
  templates,
  onSave,
  ...p
}: AutoDialogProps & {
  config: FollowUpConfig;
  templates: readonly ReplyTemplate[];
  onSave: (c: AutomationRuleConfig) => void;
}) {
  const [hours, setHours] = useState(String(config.afterHours));
  const [templateId, setTemplateId] = useState(config.templateId);
  const template = templates.find((t) => t.id === templateId);
  return (
    <Popup
      icon={Timer}
      title="Tự nhắn lại khách im lặng"
      text={`${p.page.name} · mỗi lần khách im nhắc một lần`}
      size="md"
      busy={p.busy}
      dirty={hours !== String(config.afterHours) || templateId !== config.templateId}
      onClose={p.onClose}
    >
      <PopupBody>
        <div className="grid gap-4 sm:grid-cols-2">
          <PickField
            label="Khách im sau tin của shop"
            empty=""
            value={hours}
            options={HOURS}
            disabled={p.busy}
            onChange={setHours}
          />
          <PickField
            label="Gửi mẫu"
            empty="Chọn mẫu"
            value={template?.id ?? ""}
            options={templates.map((t) => ({ id: t.id, name: `/${t.shortcut} · ${t.title}` }))}
            disabled={p.busy || templates.length === 0}
            onChange={setTemplateId}
          />
        </div>
        {templates.length === 0 && (
          <p className="text-small text-foreground-mid">Chưa có mẫu nào. Thêm mẫu ở tab Mẫu trả lời rồi quay lại.</p>
        )}
        {template !== undefined && (
          <Seen>
            {(template.images ?? []).some((x) => x.url !== undefined) && (
              <div className="flex flex-wrap justify-end gap-2">
                {(template.images ?? []).map(
                  (x) =>
                    x.url !== undefined && (
                      <img key={x.fileId} src={x.url} alt="" className="size-20 rounded-lg border object-cover" />
                    ),
                )}
              </div>
            )}
            <Bubble>{previewAuto(template.body, p.page.name)}</Bubble>
          </Seen>
        )}
        {template !== undefined && needsOrder(template.body) && (
          <p className="rounded-lg bg-st-amber-bg px-3 py-2 text-small text-st-amber-fg">
            Mẫu này có mã đơn, khách chưa có đơn sẽ không được nhắn.
          </p>
        )}
        <div className="flex flex-col gap-1.5 rounded-lg bg-muted px-3 py-2.5 text-small text-foreground-mid">
          <span className="font-semibold text-foreground">Không gửi khi</span>
          <span>Khách đã lên đơn từ hội thoại này</span>
          <span>Hết giờ Facebook cho nhắn (24 giờ), Zalo OA (48 giờ)</span>
          <span>Nhân viên đang soạn đơn hay đã đặt nhắc việc</span>
        </div>
        <p className="text-small text-foreground-mid">Vừa bật thì khách đang im quá số giờ trên cũng được nhắn ngay.</p>
        <Failed p={p} />
      </PopupBody>
      <PopupFooter
        confirm={p.confirm}
        busy={p.busy}
        disabled={template === undefined || p.conflict}
        onCancel={p.onClose}
        onConfirm={() => {
          if (template !== undefined) onSave({ kind: "follow_up", afterHours: Number(hours), templateId: template.id });
        }}
      />
    </Popup>
  );
}

const initials = (name: string) =>
  name
    .trim()
    .split(/\s+/u)
    .slice(-2)
    .map((w) => w.slice(0, 1))
    .join("")
    .toUpperCase();

export function ShareDialog({
  settings,
  staff,
  onSave,
  ...p
}: AutoDialogProps & {
  settings: PageSettings;
  staff: readonly AssignableUser[];
  onSave: (next: Pick<PageSettings, "roundRobinUserIds" | "roundRobinOnlineOnly">) => void;
}) {
  const [base] = useState(() => ({
    // Người đã nghỉ hay mất quyền trên trang thì bỏ, máy chủ không nhận.
    ids: settings.roundRobinUserIds.filter((id) => staff.some((u) => u.id === id)),
    // Chưa đặt lần nào thì gợi ý chỉ chia cho người đang mở CRM.
    online: settings.roundRobinUserIds.length === 0 || settings.roundRobinOnlineOnly,
  }));
  const [d, setD] = useState(base);
  return (
    <Popup
      icon={Users}
      title="Chia đều hội thoại cho nhân viên"
      text={`${p.page.name} · chia lần lượt từng người`}
      size="md"
      busy={p.busy}
      dirty={d !== base}
      onClose={p.onClose}
    >
      <PopupBody>
        <div className="flex flex-col gap-2">
          <Head>Người nhận ({d.ids.length})</Head>
          <ul className="max-h-72 divide-y divide-input overflow-y-auto rounded-lg border">
            {staff.map((u) => (
              <li key={u.id}>
                <Label className="gap-3 px-3 py-2.5 font-normal">
                  <Checkbox
                    checked={d.ids.includes(u.id)}
                    disabled={p.busy}
                    onCheckedChange={(on) => {
                      setD({ ...d, ids: on === true ? [...d.ids, u.id] : d.ids.filter((id) => id !== u.id) });
                    }}
                  />
                  <Avatar className="size-8">
                    <AvatarFallback className="text-xs font-semibold">{initials(u.name)}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 truncate leading-normal font-semibold">{u.name}</span>
                  {u.roleName !== undefined && (
                    <span className="max-w-[45%] truncate text-small leading-normal text-foreground-mid">
                      {u.roleName}
                    </span>
                  )}
                </Label>
              </li>
            ))}
          </ul>
        </div>
        <RadioGroup
          aria-label="Chia cho ai"
          className="gap-3"
          disabled={p.busy}
          value={d.online ? "online" : "all"}
          onValueChange={(v) => {
            setD({ ...d, online: v === "online" });
          }}
        >
          <Head>Chia cho ai</Head>
          <Label className="font-normal max-md:min-h-9">
            <RadioGroupItem value="online" /> Chỉ người đang mở CRM (có dùng trong 10 phút qua)
          </Label>
          <Label className="font-normal max-md:min-h-9">
            <RadioGroupItem value="all" /> Mọi người đã chọn, kể cả đang nghỉ
          </Label>
        </RadioGroup>
        <p className="text-small text-foreground-mid">
          Khách cũ quay lại thì về đúng người đã phụ trách.
          {d.online && " Không ai mở CRM thì hội thoại chờ nhân viên bấm Nhận xử lý."}
        </p>
        <Failed p={p} />
      </PopupBody>
      <PopupFooter
        confirm={p.confirm}
        busy={p.busy}
        disabled={d.ids.length === 0 || p.conflict}
        onCancel={p.onClose}
        onConfirm={() => {
          onSave({ roundRobinUserIds: d.ids, roundRobinOnlineOnly: d.online });
        }}
      />
    </Popup>
  );
}
