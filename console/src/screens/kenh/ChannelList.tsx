// Cài đặt → Kênh kết nối (docs/plan/hop-chat.md, việc 7): mỗi trang một dòng, bấm dòng mở popup chi tiết. Mọi thao tác ghi
// nằm ở đây (không ở popup) để bấm lại sau khi mất mạng vẫn giữ khóa chống trùng.
import { useQueryClient, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Cable, Plus } from "lucide-react";
import { toast } from "sonner";
import {
  disconnectChannel,
  goLivePage,
  listChannelAccounts,
  runChannelHealthCheck,
  setChannelSendMode,
  getMe,
  type ChannelAccount,
  type ChannelAccountList,
} from "../../api";
import { ApiError, errorMessage, unwrap } from "../../app/errors";
import { outcomeUnknown, useWriteAction } from "../../app/idempotency";
import { queryKey } from "../../app/queryClient";
import { useIsMobile } from "@/hooks/use-mobile";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  ColumnMenu,
  ColumnRows,
  ColumnTable,
  EmptyBlock,
  ListPending,
  PageHeader,
  columnHeads,
  failToast,
  useColumns,
} from "../../shared/khung";
import { PlatformIcon } from "../../shared/PlatformIcon";
import { PLATFORM_LABEL, platformOf } from "../../shared/platform";
import { AddPage } from "./AddPage";
import { CHANNEL_COLUMNS, CHANNEL_COLUMNS_KEY, type ChannelColumnId } from "./channelColumns";
import { ChannelDetail, Chip, DisconnectConfirm, EnableConfirm, checkedText } from "./ChannelDetail";
import { actionsOf, checkResult, modeChip, statusChip } from "./channelRules";

/** Chung khóa với ô chọn trang ở Hộp chat và mẫu trả lời. */
const channelsKey = queryKey("channel.accounts");
/** Kết quả kiểm chạy nền, trang tốt thì máy chủ không báo hiệu: hỏi lại tới khi mốc kiểm đổi. */
const CHECK_EVERY_MS = 2_000;
const CHECK_GIVE_UP_MS = 30_000;
const ALIGN: Partial<Record<ChannelColumnId, string>> = { name: "pl-4" };

interface CheckState {
  id: string;
  before: string | undefined;
  /** Hết giờ chờ mà chưa thấy kết quả. */
  late: boolean;
}

function PageName({ page }: { page: ChannelAccount }) {
  return (
    <>
      <Avatar className="size-9 shrink-0">
        <AvatarImage src={page.pictureUrl} alt="" referrerPolicy="no-referrer" />
        <AvatarFallback className="font-semibold">{page.name.trim().slice(0, 1).toUpperCase()}</AvatarFallback>
      </Avatar>
      <span className="min-w-0 truncate font-semibold" title={page.name}>
        {page.name}
      </span>
    </>
  );
}

export function ChannelList() {
  const qc = useQueryClient();
  const [check, setCheck] = useState<CheckState>();
  const waiting = check !== undefined && !check.late;
  const channels = useQuery({
    queryKey: channelsKey,
    queryFn: () => unwrap(listChannelAccounts()),
    refetchInterval: waiting ? CHECK_EVERY_MS : false,
  });
  const grants = useQuery({ queryKey: queryKey("identity.me"), queryFn: () => unwrap(getMe()) }).data?.grants ?? [];
  const phone = useIsMobile();
  const [adding, setAdding] = useState(false);
  const canAdd = grants.some((g) => g.permission === "channel.manage");
  const columns = useColumns(CHANNEL_COLUMNS_KEY, CHANNEL_COLUMNS);
  const [openId, setOpenId] = useState<string>();
  // Giữ cả trang lúc bấm: danh sách đổi thứ tự hay tải lại thì lệnh vẫn vào đúng trang.
  const [asking, setAsking] = useState<{ what: "enable" | "disconnect"; page: ChannelAccount }>();
  const [doubt, setDoubt] = useState<{ id: string; what: "mode" | "status"; since: number }>();

  const goLive = useWriteAction((key, b: { id: string }) =>
    unwrap(
      goLivePage({
        path: { id: b.id },
        // Màn này không bật quy tắc tự động nào; hộp hỏi lại đã bắt tích "đã tắt tự trả lời bên Pancake".
        body: { ruleKinds: [], oldToolAutomationsOff: true },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const readOnly = useWriteAction((key, b: { id: string; version: number }) =>
    unwrap(
      setChannelSendMode({
        path: { id: b.id },
        body: { mode: "read_only", expectedVersion: b.version },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const drop = useWriteAction((key, b: { id: string }) =>
    unwrap(disconnectChannel({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  const health = useWriteAction((key, b: { id: string }) =>
    unwrap(runChannelHealthCheck({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  const busy = goLive.pending || readOnly.pending || drop.pending || health.pending;

  const pages = channels.data?.items;
  const checking = pages?.find((p) => p.id === check?.id);
  const result = check === undefined || checking === undefined ? null : checkResult(check.before, checking);

  useEffect(() => {
    if (check === undefined || check.late || result !== null) return;
    const t = setTimeout(() => {
      setCheck({ ...check, late: true });
    }, CHECK_GIVE_UP_MS);
    return () => {
      clearTimeout(t);
    };
  }, [check, result]);
  const resultText = result?.text;
  const resultOk = result?.ok;
  useEffect(() => {
    if (resultText === undefined) return;
    if (resultOk === true) toast.success(resultText);
    else toast.error(resultText);
  }, [resultText, resultOk]);

  const forbidden = channels.error instanceof ApiError && channels.error.status === 403;
  if (pages === undefined || forbidden) return <ListPending list={channels} what="kênh kết nối" />;

  const reload = () => qc.invalidateQueries({ queryKey: channelsKey });
  /** Vẽ ngay trang máy chủ vừa trả, rồi tải lại. */
  const put = (account: ChannelAccount) => {
    qc.setQueryData<ChannelAccountList>(
      channelsKey,
      (old) => old && { items: old.items.map((p) => (p.id === account.id ? { ...p, ...account } : p)) },
      { updatedAt: channels.dataUpdatedAt },
    );
    void reload();
  };
  const failed = (error: unknown, id: string, what: "mode" | "status", title: string) => {
    if (outcomeUnknown(error)) {
      setDoubt({ id, what, since: Date.now() });
      toast.warning(`${title}: chưa rõ máy chủ đã làm chưa. Đang tải lại trạng thái.`);
    } else failToast(title, error);
    void reload();
  };
  const unsure = (id: string, what: "mode" | "status") =>
    doubt?.id === id && doubt.what === what && channels.dataUpdatedAt <= doubt.since;

  const enable = async (page: ChannelAccount) => {
    const r = await goLive.run({ id: page.id });
    if (r.ok) {
      put(r.data.account);
      toast.success(`Đã bật gửi thật cho ${page.name}`);
    } else failed(r.error, page.id, "mode", "Chưa bật được gửi thật");
    setAsking(undefined);
  };
  const disable = async (page: ChannelAccount) => {
    const r = await readOnly.run({ id: page.id, version: page.version });
    if (r.ok) {
      put(r.data);
      toast.success(`Đã tắt gửi thật cho ${page.name}`);
    } else failed(r.error, page.id, "mode", "Chưa tắt được gửi thật");
  };
  const disconnect = async (page: ChannelAccount) => {
    const r = await drop.run({ id: page.id });
    if (r.ok) {
      put(r.data);
      toast.success(`Đã ngắt kết nối ${page.name}`);
    } else failed(r.error, page.id, "status", "Chưa ngắt được kết nối");
    setAsking(undefined);
  };
  const test = async (page: ChannelAccount) => {
    setCheck(undefined);
    const r = await health.run({ id: page.id });
    if (r.ok) setCheck({ id: page.id, before: r.data.tokenCheckedAt, late: false });
    else failToast("Chưa kiểm tra được", r.error);
  };

  const open = (page: ChannelAccount) => {
    setOpenId(page.id);
  };
  const opened = pages.find((p) => p.id === openId);
  const status = (p: ChannelAccount) => <Chip chip={statusChip(p.status)} unsure={unsure(p.id, "status")} />;
  const mode = (p: ChannelAccount) => <Chip chip={modeChip(p.sendMode)} unsure={unsure(p.id, "mode")} />;
  const cell = (id: ChannelColumnId, p: ChannelAccount) => {
    switch (id) {
      case "name":
        return (
          <Button variant="ghost" className="h-auto w-full min-w-0 justify-start gap-3 px-0 py-0 hover:bg-transparent">
            <PageName page={p} />
          </Button>
        );
      case "platform":
        return (
          <span className="flex items-center gap-2">
            <PlatformIcon platform={platformOf(p)} decorative /> {PLATFORM_LABEL[platformOf(p)]}
          </span>
        );
      case "status":
        return status(p);
      case "mode":
        return mode(p);
      case "checked":
        return <span className="tabular-nums">{checkedText(p)}</span>;
    }
  };

  return (
    <div className="flex flex-col gap-4 p-4 md:px-6 md:pt-5">
      <PageHeader
        title="Kênh kết nối"
        sub="Trang chat nối qua Pancake"
        actions={
          canAdd && (
            <Button
              size="lg"
              className="max-md:h-11"
              onClick={() => {
                setAdding(true);
              }}
            >
              <Plus /> Thêm trang
            </Button>
          )
        }
      />
      {channels.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-lg bg-st-amber-bg px-3 py-2 text-st-amber-fg"
        >
          <p className="mr-auto">Chưa tải lại được, trạng thái dưới đây có thể đã cũ. {errorMessage(channels.error)}</p>
          <Button variant="outline" size="sm" className="max-md:h-11" onClick={() => void reload()}>
            Tải lại
          </Button>
        </div>
      )}
      <Card className="gap-0 py-0">
        {pages.length === 0 ? (
          <EmptyBlock
            icon={Cable}
            title="Chưa nối trang nào"
            text={
              canAdd
                ? "Bấm Thêm trang để nối một trang đang có trong Pancake."
                : "Người có quyền quản lý kênh sẽ nối trang ở đây."
            }
          />
        ) : phone ? (
          <ul className="divide-y divide-input">
            {pages.map((p) => (
              <li key={p.id}>
                <Button
                  variant="ghost"
                  className="h-auto w-full flex-col items-start gap-2 rounded-none px-4 py-3 text-left font-normal whitespace-normal"
                  onClick={() => {
                    open(p);
                  }}
                >
                  <span className="flex w-full min-w-0 items-center gap-3">
                    <PageName page={p} />
                  </span>
                  <span className="flex flex-wrap items-center gap-2">
                    {status(p)}
                    {mode(p)}
                  </span>
                  <span className="flex items-center gap-1.5 text-xs text-foreground-mid tabular-nums">
                    <PlatformIcon platform={platformOf(p)} decorative className="size-4" />
                    {PLATFORM_LABEL[platformOf(p)]} · Kiểm lần cuối: {checkedText(p)}
                  </span>
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <>
            <div className="flex items-center gap-3 border-b p-3">
              <p className="mr-auto text-small text-muted-foreground tabular-nums">{pages.length} trang</p>
              <ColumnMenu c={columns} />
            </div>
            <ColumnTable measure={columns.measure} width={columns.total} head={columnHeads(columns.shown, ALIGN)}>
              <ColumnRows rows={pages} shown={columns.shown} align={ALIGN} cell={cell} onRow={open} />
            </ColumnTable>
          </>
        )}
      </Card>
      {opened !== undefined && (
        <ChannelDetail
          page={opened}
          actions={actionsOf(opened, grants)}
          unsure={{ mode: unsure(opened.id, "mode"), status: unsure(opened.id, "status") }}
          busy={busy}
          checking={health.pending}
          check={check?.id === opened.id ? { late: check.late, result } : undefined}
          onReload={() => void reload()}
          onCheck={() => void test(opened)}
          onDisable={() => void disable(opened)}
          onAsk={(what) => {
            setAsking({ what, page: opened });
          }}
          onClose={() => {
            setOpenId(undefined);
            // Đã xem kết quả kiểm thì bỏ; còn đang chờ thì giữ để báo sau.
            if (result !== null || check?.late === true) setCheck(undefined);
          }}
        />
      )}
      {adding && (
        <AddPage
          pages={pages}
          onReload={() => void reload()}
          onDone={(page) => {
            put(page);
            setAdding(false);
          }}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
      {asking?.what === "enable" && (
        <EnableConfirm
          page={asking.page}
          busy={goLive.pending}
          onConfirm={() => void enable(asking.page)}
          onClose={() => {
            setAsking(undefined);
          }}
        />
      )}
      {asking?.what === "disconnect" && (
        <DisconnectConfirm
          page={asking.page}
          busy={drop.pending}
          onConfirm={() => void disconnect(asking.page)}
          onClose={() => {
            setAsking(undefined);
          }}
        />
      )}
    </div>
  );
}
