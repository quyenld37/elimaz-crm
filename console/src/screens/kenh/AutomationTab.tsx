// Tab Tự động của Cài đặt hộp chat (docs/plan/hop-chat.md, việc 11): chọn trang, mỗi việc một dòng có công tắc và nút Sửa.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  EyeOff,
  Hand,
  Lock,
  MessageCircleReply,
  Pencil,
  Timer,
  TriangleAlert,
  Users,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  getPageSettings,
  listAssignableUsers,
  listAutomationRules,
  updateAutomationRule,
  updatePageSettings,
  type AutomationRule,
  type AutomationRuleConfig,
  type ChannelAccount,
  type Grant,
  type PageSettings,
  type UpdatePageSettingsRequest,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { EmptyBlock, ErrorBlock, LoadingLines, PickField, failToast, isConflict } from "../../shared/khung";
import { platformOf } from "../../shared/platform";
import { CommentReplyDialog, FollowUpDialog, GreetingDialog, ShareDialog } from "./AutoDialogs";
import { useChannels, useTemplates } from "./TemplateTable";
import {
  followUpText,
  greetingText,
  readyFollowUp,
  readyGreeting,
  readyReply,
  replyText,
  shareRequest,
  shareText,
  splitRules,
  templatesFor,
} from "./autoRules";
import { hasOnPage } from "./kenhRules";

export function AutomationTab({ grants }: { grants: readonly Grant[] }) {
  const channels = useChannels();
  const [picked, setPicked] = useState("");
  if (channels.data === undefined)
    return channels.isError ? (
      <ErrorBlock error={channels.error} what="danh sách trang" onRetry={() => void channels.refetch()} />
    ) : (
      <LoadingLines />
    );
  const pages = channels.data.items.filter(
    (p) => p.status !== "disconnected" && hasOnPage(grants, "conversation.settings", p.id),
  );
  const page = pages.find((p) => p.id === picked) ?? pages[0];
  if (page === undefined)
    return (
      <EmptyBlock icon={MessageCircleReply} title="Chưa có trang nào để đặt" text="Nối trang ở Kênh kết nối trước" />
    );
  return (
    <div className="flex flex-col gap-4">
      <div className="w-full max-w-sm">
        <PickField
          label="Đặt cho trang"
          empty=""
          value={page.id}
          options={pages.map((p) => ({ id: p.id, name: p.name }))}
          disabled={false}
          onChange={setPicked}
        />
      </div>
      <Notice>Việc nào bật ở đây thì tắt việc đó bên Pancake trước, nếu không khách nhận hai tin.</Notice>
      <PageRules key={page.id} page={page} />
    </div>
  );
}

function Notice({ children }: { children: string }) {
  return (
    <div className="flex max-w-4xl items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-small text-st-amber-fg">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" />
      <p>{children}</p>
    </div>
  );
}

type Editing = "greeting" | "reply" | "followUp" | "share";

function PageRules({ page }: { page: ChannelAccount }) {
  const qc = useQueryClient();
  const rulesKey = queryKey("conversation.automation", page.id);
  const settingsKey = queryKey("conversation.page-settings", page.id);
  const path = { id: page.id };
  const rules = useQuery({ queryKey: rulesKey, queryFn: () => unwrap(listAutomationRules({ path })) });
  const settings = useQuery({ queryKey: settingsKey, queryFn: () => unwrap(getPageSettings({ path })) });
  const staff = useQuery({
    queryKey: queryKey("conversation.assignable", page.id),
    queryFn: () => unwrap(listAssignableUsers({ path })),
  });
  const templates = useTemplates();
  const [editing, setEditing] = useState<Editing>();

  const writeRule = useWriteAction((key, b: { rule: AutomationRule; enabled: boolean; config: AutomationRuleConfig }) =>
    unwrap(
      updateAutomationRule({
        path: { id: page.id, kind: b.rule.kind },
        body: { enabled: b.enabled, config: b.config, expectedVersion: b.rule.version },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const writeSettings = useWriteAction((key, body: UpdatePageSettingsRequest) =>
    unwrap(updatePageSettings({ path, body, headers: { "Idempotency-Key": key } })),
  );
  const busy = writeRule.pending || writeSettings.pending;

  const failed = [rules, settings, staff, templates].find((q) => q.data === undefined && q.isError);
  if (failed !== undefined)
    return <ErrorBlock error={failed.error} what="việc tự động" onRetry={() => void failed.refetch()} />;
  if (
    rules.data === undefined ||
    settings.data === undefined ||
    staff.data === undefined ||
    templates.data === undefined
  )
    return <LoadingLines />;
  const all = splitRules(rules.data.items);
  if (all === undefined) return null; // máy chủ luôn trả đủ loại

  const { greeting, reply, followUp } = all;
  const s = settings.data;
  const usable = templatesFor(templates.data.items, page.id);
  const people = staff.data.items;
  const receivers = s.roundRobinUserIds.filter((id) => people.some((u) => u.id === id));
  const readOnly = page.sendMode !== "enabled";
  const platform = platformOf(page);
  const comments = platform === "facebook" || platform === "instagram";

  const reload = () => {
    void qc.invalidateQueries({ queryKey: rulesKey });
    void qc.invalidateQueries({ queryKey: settingsKey });
  };
  const open = (what: Editing) => {
    writeRule.reset();
    writeSettings.reset();
    setEditing(what);
  };
  const done = (name: string, was: boolean, on: boolean) => {
    toast.success(was === on ? `Đã lưu ${name}` : on ? `Đã bật ${name}` : `Đã tắt ${name}`);
    setEditing(undefined);
  };
  const fail = (error: unknown, quiet: boolean) => {
    if (quiet) return; // popup tự hiện câu lỗi
    failToast("Chưa đổi được", error);
    if (isConflict(error)) reload();
  };
  const saveRule = async (
    name: string,
    rule: AutomationRule,
    enabled: boolean,
    config: AutomationRuleConfig,
    inPopup: boolean,
  ) => {
    const r = await writeRule.run({ rule, enabled, config });
    if (!r.ok) {
      fail(r.error, inPopup);
      return;
    }
    await qc.invalidateQueries({ queryKey: rulesKey });
    done(name, rule.enabled, enabled);
  };
  const saveShare = async (
    next: Pick<PageSettings, "roundRobinEnabled" | "roundRobinUserIds" | "roundRobinOnlineOnly">,
    inPopup: boolean,
  ) => {
    const r = await writeSettings.run(shareRequest(s, next));
    if (!r.ok) {
      fail(r.error, inPopup);
      return;
    }
    qc.setQueryData(settingsKey, r.data);
    done("chia hội thoại", s.roundRobinEnabled, next.roundRobinEnabled);
  };
  /** Trang chỉ xem: lưu được nội dung, chưa bật được. */
  const confirm = (rule: AutomationRule) => (rule.enabled || readOnly ? "Lưu" : "Lưu và bật");
  const enabledAfter = (rule: AutomationRule) => rule.enabled || !readOnly;
  const popup = (w: { message: string | null; error: unknown }) => ({
    page,
    busy,
    error: w.message,
    conflict: isConflict(w.error),
    onReload: reload,
    onClose: () => {
      setEditing(undefined);
    },
  });

  return (
    <>
      {readOnly && (
        <Notice>
          Trang đang ở chế độ Chỉ xem nên chưa bật được việc gửi tin. Bấm Bật gửi thật ở Kênh kết nối trước.
        </Notice>
      )}
      <Card className="max-w-4xl gap-0 py-0">
        <ul className="divide-y divide-input">
          <Rule
            icon={Hand}
            title="Tin chào khách mới"
            text={greetingText(greeting.config, greeting.rule.enabled)}
            on={greeting.rule.enabled}
            canEnable={!readOnly}
            busy={busy}
            onEdit={() => {
              open("greeting");
            }}
            onSwitch={(on) => {
              if (on && !readyGreeting(greeting)) open("greeting");
              else void saveRule("tin chào", greeting.rule, on, greeting.config, false);
            }}
          />
          {comments ? (
            <Rule
              icon={MessageCircleReply}
              title="Tự trả lời bình luận"
              text={replyText(reply.config, reply.rule.enabled)}
              on={reply.rule.enabled}
              canEnable={!readOnly}
              busy={busy}
              onEdit={() => {
                open("reply");
              }}
              onSwitch={(on) => {
                if (on && !readyReply(reply)) open("reply");
                else void saveRule("tự trả lời bình luận", reply.rule, on, reply.config, false);
              }}
            />
          ) : (
            <LockedRule
              icon={MessageCircleReply}
              title="Tự trả lời bình luận"
              text="Trang này không có bình luận để trả lời"
            />
          )}
          <Rule
            icon={Timer}
            title="Tự nhắn lại khách im lặng"
            text={followUpText(
              followUp.config,
              followUp.rule.enabled,
              usable.find((t) => t.id === followUp.config.templateId),
            )}
            on={followUp.rule.enabled}
            canEnable={!readOnly}
            busy={busy}
            onEdit={() => {
              open("followUp");
            }}
            onSwitch={(on) => {
              if (on && !readyFollowUp(followUp, usable)) open("followUp");
              else void saveRule("tự nhắn lại", followUp.rule, on, followUp.config, false);
            }}
          />
          <Rule
            icon={Users}
            title="Chia đều hội thoại cho nhân viên"
            text={shareText(s, receivers.length)}
            on={s.roundRobinEnabled}
            canEnable
            busy={busy}
            onEdit={() => {
              open("share");
            }}
            onSwitch={(on) => {
              if (on && receivers.length === 0) open("share");
              else
                void saveShare(
                  {
                    roundRobinEnabled: on,
                    roundRobinUserIds: receivers,
                    roundRobinOnlineOnly: s.roundRobinOnlineOnly,
                  },
                  false,
                );
            }}
          />
          <LockedRule
            icon={EyeOff}
            title="Tự ẩn bình luận"
            text="Pancake chưa có lệnh ẩn cho CRM. Đặt việc này ở Pancake"
          />
        </ul>
      </Card>
      {editing === "greeting" && (
        <GreetingDialog
          {...popup(writeRule)}
          confirm={confirm(greeting.rule)}
          config={greeting.config}
          onSave={(c) => void saveRule("tin chào", greeting.rule, enabledAfter(greeting.rule), c, true)}
        />
      )}
      {editing === "reply" && (
        <CommentReplyDialog
          {...popup(writeRule)}
          confirm={confirm(reply.rule)}
          config={reply.config}
          fresh={reply.rule.version === 0}
          templates={usable}
          onSave={(c) => void saveRule("tự trả lời bình luận", reply.rule, enabledAfter(reply.rule), c, true)}
        />
      )}
      {editing === "followUp" && (
        <FollowUpDialog
          {...popup(writeRule)}
          confirm={confirm(followUp.rule)}
          config={followUp.config}
          templates={usable}
          onSave={(c) => void saveRule("tự nhắn lại", followUp.rule, enabledAfter(followUp.rule), c, true)}
        />
      )}
      {editing === "share" && (
        <ShareDialog
          {...popup(writeSettings)}
          confirm={s.roundRobinEnabled ? "Lưu" : "Lưu và bật"}
          settings={s}
          staff={people}
          onSave={(next) => void saveShare({ ...next, roundRobinEnabled: true }, true)}
        />
      )}
    </>
  );
}

function RuleHead({ icon: Icon, title, text, on }: { icon: LucideIcon; title: string; text: string; on: boolean }) {
  return (
    <>
      <span
        className={`grid size-10 shrink-0 place-items-center rounded-lg ${on ? "bg-primary-soft text-primary-strong" : "bg-muted text-muted-foreground"}`}
      >
        <Icon className="size-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-semibold">{title}</p>
        <p className="line-clamp-2 text-small text-foreground-mid">{text}</p>
      </div>
    </>
  );
}

const ROW = "flex items-center gap-4 px-4 py-4 max-md:gap-3";

function Rule({
  canEnable,
  busy,
  onEdit,
  onSwitch,
  ...head
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  on: boolean;
  /** false: trang chỉ xem, tắt được nhưng chưa bật được. */
  canEnable: boolean;
  busy: boolean;
  onEdit: () => void;
  onSwitch: (on: boolean) => void;
}) {
  return (
    <li className={ROW}>
      <RuleHead {...head} />
      <Button
        variant="outline"
        size="sm"
        className="max-md:size-11 max-md:px-0"
        aria-label={`Sửa ${head.title}`}
        disabled={busy}
        onClick={onEdit}
      >
        <Pencil />
        <span className="max-md:sr-only">Sửa</span>
      </Button>
      <Switch
        checked={head.on}
        aria-label={head.title}
        disabled={busy || (!head.on && !canEnable)}
        onCheckedChange={onSwitch}
      />
    </li>
  );
}

function LockedRule(head: { icon: LucideIcon; title: string; text: string }) {
  return (
    <li className={`${ROW} text-muted-foreground`}>
      <RuleHead {...head} on={false} />
      <Lock className="size-4 shrink-0" aria-label="Đang khóa" />
    </li>
  );
}
