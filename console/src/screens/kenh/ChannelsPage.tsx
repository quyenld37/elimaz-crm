// Kênh kết nối /settings/channels (kế hoạch M4 Task 178; mockup docs/mockups/m4/ket-noi-page.html; rà UI 29/11 Task 563,
// mockup ux-2911 index.html HV1, HV3). Mỗi dòng là một Page gọn: ảnh, tên, trạng thái, một dòng tóm tắt, nút Chi tiết.
// Công tắc Chỉ xem (tắt phải xác nhận), Human Agent (chỉ bật khi Meta đã cấp), kiểm tra, ngắt (hỏi lại), webhook nằm
// trong khung Chi tiết bên phải; Page có lỗi giữ nút "Kết nối lại" ở ngoài. "Kết nối bằng mã system user" nằm trong
// nút ⋯ (HV1). "Kết nối Page Facebook" mở Facebook trong cùng tab (startFacebookOAuth → window.location.assign).
import { CheckIcon } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router";
import {
  disconnectChannel,
  runChannelHealthCheck,
  setChannelHumanAgent,
  setChannelSendMode,
  connectZaloOa,
  startFacebookOAuth,
  startZaloOAuth,
  type ChannelAccount,
  type ChannelSendMode,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { fullTime } from "../../app/time";
import {
  ActionMenu,
  Button,
  Drawer,
  InfoList,
  Notice,
  PageHeader,
  PageState,
  StatusChip,
  Switch,
  statusTone,
  Card,
  Tip,
} from "../../ui";
import { RefusalBox } from "../staff/staffData";
import { ConfirmDialog } from "./settingsKit";
import { CHANNELS_KEY, useChannels } from "./kenhData";
import {
  FEATURE_LABELS,
  WEBHOOK_FIELDS_TOTAL,
  channelKind,
  featuresOf,
  isFacebookAuthorizeUrl,
  isZaloAuthorizeUrl,
  zaloReturn,
} from "./kenhRules";
import { PageAvatar } from "./PageAvatar";
import { SystemTokenForm } from "./SystemTokenForm";
import "./kenh.css";

export const TEXT_BAD_AUTHORIZE_URL = "Địa chỉ đăng nhập Facebook không hợp lệ. Thử lại sau ít phút";
/** Chờ kết quả kiểm tra kết nối (báo hiệu channel.status) tối đa chừng này. */
export const HEALTH_WAIT_MS = 60_000;

/** Bắt đầu đăng nhập rồi chuyển cả tab sang trang của kênh khi địa chỉ máy chủ trả đúng máy của kênh (ok). */
function useStartOAuth(
  start: (key: string) => Promise<{ authorizeUrl: string }>,
  ok: (raw: string) => boolean,
  badText: string,
) {
  const begin = useWriteAction(start);
  const [badUrl, setBadUrl] = useState(false);
  const run = async () => {
    setBadUrl(false);
    const r = await begin.run(null);
    if (!r.ok) return;
    if (!ok(r.data.authorizeUrl)) {
      setBadUrl(true);
      return;
    }
    window.location.assign(r.data.authorizeUrl);
  };
  const message = badUrl ? badText : begin.message;
  return { run, pending: begin.pending, message };
}

/** Bắt đầu đăng nhập Facebook rồi chuyển cả tab sang Facebook (HV35). */
export function useStartFacebookOAuth() {
  return useStartOAuth(
    (key) => unwrap(startFacebookOAuth({ headers: { "Idempotency-Key": key } })),
    isFacebookAuthorizeUrl,
    TEXT_BAD_AUTHORIZE_URL,
  );
}

/** Đường màn Kênh mà Callback Url của Zalo chuyển trình duyệt về (ZALO_OAUTH_CONSOLE_URL của ingest). */
export const ZALO_RETURN_PATH = "/settings/channels";
export const TEXT_BAD_ZALO_URL = "Địa chỉ xin quyền Zalo không hợp lệ. Thử lại sau ít phút";
export const TEXT_ZALO_DENIED = "Zalo chưa cấp quyền cho CRM (đã hủy ở trang Zalo). Bấm Kết nối Zalo OA để thử lại";

/** Bắt đầu kết nối Zalo OA rồi chuyển cả tab sang trang xin quyền của Zalo (mockup zalo-0412 mục 1, Task 673). */
export function useStartZaloOAuth() {
  return useStartOAuth(
    (key) => unwrap(startZaloOAuth({ headers: { "Idempotency-Key": key } })),
    isZaloAuthorizeUrl,
    TEXT_BAD_ZALO_URL,
  );
}

/**
 * Quay về từ Zalo (Callback Url trên ingest chuyển tiếp code, oa_id, state về màn Kênh): gọi connectZaloOA đúng một lần,
 * xóa tham số khỏi địa chỉ; nối xong → onConnected (thanh "Đã nối … · đang chỉ xem"); lỗi → message.
 */
function useZaloReturn(onConnected: (a: ChannelAccount) => void) {
  const location = useLocation();
  const navigate = useNavigate();
  // Chỉ đúng trang Kênh (Callback Url của Zalo chuyển về đây); trang quay về của Facebook cũng dựng ChannelsPage với
  // code, state riêng của Facebook.
  const [ret] = useState(() =>
    location.pathname.replace(/\/$/, "") === ZALO_RETURN_PATH ? zaloReturn(location.search) : null,
  );
  const started = useRef(false);
  const connect = useWriteAction((key, b: { code: string; state: string; oaId?: string }) =>
    unwrap(connectZaloOa({ body: b, headers: { "Idempotency-Key": key } })),
  );
  useEffect(() => {
    if (ret === null || started.current) return;
    started.current = true;
    void navigate(location.pathname, { replace: true });
    if ("error" in ret) return;
    void connect.run(ret).then((r) => {
      if (r.ok) onConnected(r.data);
    });
  }, [ret, connect, navigate, location.pathname, onConnected]);
  if (ret !== null && "error" in ret) return { pending: false, message: TEXT_ZALO_DENIED };
  return { pending: connect.pending, message: connect.message };
}

/** Page mất quyền (không tính bị Meta chặn): cần quản trị Page kết nối lại. */
export const isLostAccess = (a: ChannelAccount) =>
  a.status === "degraded" && degradedText(a.statusReason).chip === "Mất quyền";

/**
 * L8: thanh đỏ đầu trang Kênh kết nối và đầu Cài đặt hộp chat khi có Page mất quyền; "Kết nối lại" làm đúng việc của
 * nút cùng tên trên dòng Page (đăng nhập Facebook lại).
 */
const LOST_SHOWN = 3;
const LOST_NAME_MAX = 40;
/** Tên Page trong câu báo: tối đa 3 tên, mỗi tên cắt ở 40 ký tự, còn lại ghi "và N Page khác" (đủ tên ở các dòng bên dưới). */
function lostNames(lost: readonly ChannelAccount[]): string {
  const cut = (n: string) => (n.length > LOST_NAME_MAX ? `${n.slice(0, LOST_NAME_MAX - 1)}…` : n);
  const shown = lost.slice(0, LOST_SHOWN).map((a) => cut(a.name));
  const more = lost.length - shown.length;
  return more > 0 ? `${shown.join(", ")} và ${String(more)} Page khác` : shown.join(", ");
}

export function LostAccessBar({
  accounts,
  withAction = true,
}: {
  accounts: readonly ChannelAccount[];
  /** Nút "Kết nối lại" trong khung báo; trang Kênh kết nối tắt vì nút đã nằm trên dòng Page (ux-0312 điểm 6). */
  withAction?: boolean;
}) {
  const fb = useStartFacebookOAuth();
  const zl = useStartZaloOAuth();
  const lost = accounts.filter(isLostAccess);
  if (lost.length === 0) return null;
  // Chỉ OA Zalo mất quyền (mockup zalo-0412 mục 4): gọi đúng tên, "Kết nối lại" mở trang xin quyền của Zalo.
  const allZalo = lost.every((a) => a.channel === "zalo");
  const oauth = allZalo ? zl : fb;
  return (
    <>
      <Notice
        tone="err"
        title={
          allZalo
            ? `Zalo OA ${lostNames(lost)} mất kết nối.`
            : `${String(lost.length)} Page mất quyền: ${lostNames(lost)}.`
        }
        {...(withAction
          ? {
              action: {
                label: oauth.pending ? (allZalo ? "Đang mở Zalo…" : "Đang mở Facebook…") : "Kết nối lại",
                onClick: () => void oauth.run(),
              },
            }
          : {})}
      >
        {allZalo
          ? "Tin gửi cho khách Zalo đang chờ."
          : "Vẫn nhận tin, comment nhưng không gửi được; quản trị Page cần kết nối lại."}
      </Notice>
      {oauth.message !== null && <Notice tone="err" title={oauth.message} />}
    </>
  );
}

/** Câu giải thích lý do `degraded` (Task 150 quyết định 7). */
function degradedText(reason: string | undefined): { chip: string; title: string; detail: string } {
  if (reason?.startsWith("meta_policy") === true) {
    return {
      chip: "Bị Meta chặn",
      title: "Meta đang chặn một thao tác của Page.",
      detail: "CRM vẫn nhận và lưu tin, comment mới. Chặn được gỡ khi Meta báo hết hạn chế.",
    };
  }
  const why: Readonly<Record<string, string>> = {
    token_invalid: "Mã truy cập không còn hiệu lực (quản trị Page đổi mật khẩu hoặc gỡ quyền app).",
    auth_failed: "Mã truy cập không còn hiệu lực (quản trị Page đổi mật khẩu hoặc gỡ quyền app).",
    missing_permissions: "Tài khoản đã kết nối không còn đủ quyền nhắn tin và kiểm duyệt comment.",
    subscribe_failed: "CRM chưa đăng ký nhận tin với Facebook được.",
  };
  return {
    chip: "Mất quyền",
    title: "Page mất quyền.",
    detail: `${reason !== undefined && Object.hasOwn(why, reason) ? `${why[reason] ?? ""} ` : ""}CRM vẫn nhận và lưu tin, comment mới nhưng không gửi được. Cần một quản trị của Page kết nối lại.`,
  };
}

/** Câu của trạng thái degraded theo kênh: OA Zalo dùng "Mất kết nối" (mockup zalo-0412 mục 4), Page giữ câu cũ. */
function degradedFor(a: ChannelAccount): { chip: string; title: string; detail: string } {
  const d = degradedText(a.statusReason);
  if (a.channel !== "zalo" || d.chip !== "Mất quyền") return d;
  return {
    chip: "Mất kết nối",
    title: "Zalo OA mất kết nối.",
    detail:
      "Zalo không còn nhận mã truy cập của OA (mã làm mới hết hạn hoặc app bị gỡ quyền). CRM vẫn nhận tin mới nhưng không gửi được. Cần kết nối lại Zalo OA.",
  };
}

type Ask = "enable-send" | "disconnect" | null;

/** Một dòng tóm tắt: tính năng chính của kênh, hoặc việc cần làm khi Page lỗi. */
function summaryOf(a: ChannelAccount): string {
  if (a.status === "degraded")
    return a.channel === "zalo" ? "Zalo OA · cần kết nối lại" : "Cần quản trị Page kết nối lại";
  if (a.status === "disconnected") return "Đã ngắt, kết nối lại để nhận tin";
  const f = featuresOf(a);
  const short: [boolean, string][] = [
    [f.messages, "nhắn tin"],
    [f.comments, "comment"],
    [f.liveComments, "Live"],
  ];
  const on = short.filter(([yes]) => yes).map(([, t]) => t);
  return `${channelKind(a.channel)}${on.length > 0 ? ` · ${on.join(", ")}` : ""}`;
}

function ChannelRow({
  a,
  fresh,
  enableRequested,
  onEnableHandled,
  onReconnect,
  reconnecting,
}: {
  a: ChannelAccount;
  /** Vừa nối xong: dòng tô nhạt vài giây (CSS). */
  fresh: boolean;
  /** Thanh "Bật gửi thật" ở đầu trang đã bấm cho Page này: mở hộp xác nhận. */
  enableRequested: boolean;
  onEnableHandled: () => void;
  onReconnect: () => void;
  reconnecting: boolean;
}) {
  const qc = useQueryClient();
  const reload = () => {
    void qc.invalidateQueries({ queryKey: CHANNELS_KEY });
  };
  const done = (x: ChannelAccount) => {
    qc.setQueryData(CHANNELS_KEY, (old: { items: ChannelAccount[] } | undefined) =>
      old === undefined ? old : { items: old.items.map((i) => (i.id === x.id ? x : i)) },
    );
    reload();
  };
  const sendMode = useWriteAction((key, b: { id: string; mode: ChannelSendMode; expectedVersion: number }) =>
    unwrap(
      setChannelSendMode({
        path: { id: b.id },
        body: { mode: b.mode, expectedVersion: b.expectedVersion },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const humanAgent = useWriteAction((key, b: { id: string; enabled: boolean; expectedVersion: number }) =>
    unwrap(
      setChannelHumanAgent({
        path: { id: b.id },
        body: { enabled: b.enabled, expectedVersion: b.expectedVersion },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const disconnect = useWriteAction((key, b: { id: string }) =>
    unwrap(disconnectChannel({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  const health = useWriteAction((key, b: { id: string; nonce: number }) =>
    unwrap(runChannelHealthCheck({ path: { id: b.id }, headers: { "Idempotency-Key": key } })),
  );
  const [askLocal, setAskLocal] = useState<Ask>(null);
  const ask: Ask = askLocal ?? (enableRequested ? "enable-send" : null);
  const setAsk = (v: Ask) => {
    setAskLocal(v);
    if (v === null) onEnableHandled();
  };
  const [detail, setDetail] = useState(false);
  // Kiểm tra kết nối: nhớ tokenCheckedAt (giờ máy chủ) lúc bấm; xong khi máy chủ ghi một lần kiểm khác (kết quả về
  // qua báo hiệu channel.status) hoặc hết giờ chờ. Không so với giờ máy nhân viên (hai đồng hồ lệch nhau).
  const [checkFrom, setCheckFrom] = useState<{ before: string | undefined } | null>(null);
  const [checkTimedOut, setCheckTimedOut] = useState(false);
  const checkDone = checkFrom !== null && a.tokenCheckedAt !== undefined && a.tokenCheckedAt !== checkFrom.before;
  const checking = checkFrom !== null && !checkDone && !checkTimedOut;
  useEffect(() => {
    if (!checking) return;
    const t = setTimeout(() => {
      setCheckTimedOut(true);
    }, HEALTH_WAIT_MS);
    return () => {
      clearTimeout(t);
    };
  }, [checking]);

  const readOnly = a.sendMode === "read_only";
  const connected = a.status !== "disconnected";
  const f = featuresOf(a);
  const lastError = [sendMode, humanAgent, disconnect, health].find((w) => w.error !== null);
  const deg = a.status === "degraded" ? degradedFor(a) : null;
  const chip = a.status === "active" ? "Đang hoạt động" : a.status === "disconnected" ? "Đã ngắt" : degradedFor(a).chip;

  const setMode = async (mode: ChannelSendMode) => {
    const r = await sendMode.run({ id: a.id, mode, expectedVersion: a.version });
    setAsk(null);
    if (r.ok) done(r.data);
  };

  return (
    <div className={fresh ? "chrow is-fresh" : "chrow"}>
      <PageAvatar name={a.name} url={a.pictureUrl} channel={a.channel} />
      <div className="stack-sm">
        <div className="row">
          <Tip text={a.name}>
            <b className="ellip">{a.name}</b>
          </Tip>
          {a.status !== "active" && (
            <StatusChip
              tone={
                isLostAccess(a)
                  ? "danger"
                  : a.status === "disconnected"
                    ? "off"
                    : statusTone("channelAccount", a.status)
              }
            >
              {chip}
            </StatusChip>
          )}
          {connected &&
            (readOnly ? (
              <StatusChip tone="off">Chỉ xem</StatusChip>
            ) : (
              <StatusChip tone="current">Đang gửi thật</StatusChip>
            ))}
        </div>
        <span className="small muted">{summaryOf(a)}</span>
      </div>
      <div className="row c-end">
        {!connected || a.status === "degraded" ? (
          <Button size="sm" disabled={reconnecting} onClick={onReconnect}>
            Kết nối lại
          </Button>
        ) : null}
        <Button
          size="sm"
          aria-label={`Chi tiết ${a.name}`}
          onClick={() => {
            setDetail(true);
          }}
        >
          Chi tiết
        </Button>
      </div>
      <Drawer
        open={detail}
        title={a.name}
        onClose={() => {
          setDetail(false);
        }}
      >
        <div className="stack">
          {deg !== null && (
            <Notice tone="err" title={deg.title}>
              {deg.detail}
            </Notice>
          )}
          <InfoList
            items={[
              {
                label: "Loại",
                value: `${channelKind(a.channel)} · ${a.channel === "zalo" ? "OA ID" : "Page ID"} ${a.externalId}`,
              },
              {
                label: "Lần kiểm gần nhất",
                value:
                  a.tokenCheckedAt === undefined
                    ? "Chưa kiểm"
                    : `${fullTime(a.tokenCheckedAt)} · ${a.status === "active" ? "mã truy cập còn hiệu lực · đủ quyền" : "có lỗi"}`,
              },
              {
                label: a.channel === "zalo" ? "Nhận tin" : "Webhook",
                value:
                  a.channel === "zalo"
                    ? "Webhook đặt trong trang app Zalo; mã truy cập CRM tự làm mới"
                    : `Đã đăng ký ${String(a.subscribedFields.length)}/${String(WEBHOOK_FIELDS_TOTAL)} trường`,
              },
              ...(a.channel === "zalo"
                ? [
                    {
                      label: "Gửi tin",
                      value:
                        "Miễn phí trong 48 giờ sau tin cuối của khách; 48 giờ–7 ngày trừ hạn mức tháng của OA; quá 7 ngày trả lời trong OA Manager",
                    },
                  ]
                : []),
            ]}
          />
          <div className="feats" aria-label="Tính năng kênh hỗ trợ">
            {FEATURE_LABELS.filter((x) => f[x.key]).map((x) => (
              <StatusChip key={x.key} tone="off">
                <CheckIcon aria-hidden="true" className="inline size-4 align-[-3px]" /> {x.label}
              </StatusChip>
            ))}
          </div>
          {checkDone && a.status === "active" && (
            <Notice
              tone="ok"
              title={`${a.name} ổn · ${a.tokenCheckedAt === undefined ? "" : fullTime(a.tokenCheckedAt)}`}
            >
              Mã truy cập còn hiệu lực, đủ quyền, {String(a.subscribedFields.length)}/{String(WEBHOOK_FIELDS_TOTAL)}{" "}
              trường webhook.
            </Notice>
          )}
          {checkTimedOut && !checkDone && (
            <Notice tone="info">
              Chưa có kết quả kiểm tra sau 60 giây. CRM tự kiểm mỗi giờ; tải lại trang để xem kết quả mới.
            </Notice>
          )}
          {lastError !== undefined && (
            <RefusalBox
              error={lastError.error}
              message={lastError.message}
              conflictTitle="Có người vừa đổi cài đặt Page này, tải lại"
              onReload={reload}
            />
          )}
          {connected && (
            <>
              <Switch
                label="Chỉ xem (CRM nhận tin, không gửi gì ra Facebook)"
                checked={readOnly}
                busy={sendMode.pending}
                onChange={(on) => {
                  if (on) void setMode("read_only");
                  else setAsk("enable-send");
                }}
              />
              {f.humanAgent && (
                <div className="act">
                  <Switch
                    label="Human Agent"
                    checked={a.humanAgentEnabled}
                    busy={humanAgent.pending}
                    onChange={(on) => {
                      void humanAgent.run({ id: a.id, enabled: on, expectedVersion: a.version }).then((r) => {
                        if (r.ok) done(r.data);
                      });
                    }}
                  />
                  <span className="reason">
                    Chỉ bật khi Meta đã cấp. Bật: trả lời được tới 7 ngày sau tin cuối của khách.
                  </span>
                </div>
              )}
              <div className="row">
                <Button
                  loading={checking || health.pending}
                  onClick={() => {
                    const before = a.tokenCheckedAt;
                    setCheckTimedOut(false);
                    setCheckFrom(null);
                    // nonce: mỗi lần bấm là một thao tác mới (khóa chống trùng mới).
                    void health.run({ id: a.id, nonce: Date.now() }).then((r) => {
                      if (r.ok) {
                        setCheckFrom({ before });
                        reload();
                      }
                    });
                  }}
                >
                  {checking || health.pending ? "Đang kiểm tra…" : "Kiểm tra kết nối"}
                </Button>
                <Button
                  variant="danger-line"
                  onClick={() => {
                    setAsk("disconnect");
                  }}
                >
                  Ngắt kết nối
                </Button>
              </div>
            </>
          )}
        </div>
      </Drawer>
      {ask === "enable-send" && (
        <ConfirmDialog
          title={`Bật gửi thật cho Page ${a.name}?`}
          confirmLabel="Bật gửi thật"
          pending={sendMode.pending}
          onCancel={() => {
            setAsk(null);
          }}
          onConfirm={() => {
            void setMode("enabled");
          }}
        >
          <p>Khách sẽ nhận tin từ CRM.</p>
          <p className="small muted">
            Quy tắc tự động đang bật (tự ẩn, tự trả lời comment, tin chào) chạy với tin và comment mới từ lúc này, không
            chạy lại cho tin cũ.
          </p>
        </ConfirmDialog>
      )}
      {ask === "disconnect" && (
        <ConfirmDialog
          title={`Ngắt kết nối Page ${a.name}?`}
          confirmLabel="Ngắt kết nối"
          danger
          pending={disconnect.pending}
          onCancel={() => {
            setAsk(null);
          }}
          onConfirm={() => {
            void disconnect.run({ id: a.id }).then((r) => {
              setAsk(null);
              if (r.ok) done(r.data);
            });
          }}
        >
          <p className="small">
            CRM hủy đăng ký nhận tin với Facebook rồi xóa mã truy cập của Page. Hội thoại, tin và comment đã nhận vẫn
            giữ. Kết nối lại bất cứ lúc nào.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

/** Dữ liệu FacebookCallback gửi theo lần chuyển trang sau khi nối xong (location.state). */
interface JustConnected {
  id: string;
  name: string;
}
function readJustConnected(state: unknown): JustConnected | null {
  if (typeof state !== "object" || state === null) return null;
  const c: unknown = Reflect.get(state, "connected");
  if (typeof c !== "object" || c === null) return null;
  const id: unknown = Reflect.get(c, "id");
  const name: unknown = Reflect.get(c, "name");
  return typeof id === "string" && typeof name === "string" ? { id, name } : null;
}

/**
 * Trang Kênh kết nối. `top` là chỗ báo lỗi ngay dưới tiêu đề (lỗi quay về từ Facebook); `children` là phần vẽ thêm
 * trên trang (hộp chọn Page của callback Facebook).
 */
export function ChannelsPage({ top, children }: { top?: ReactNode; children?: ReactNode }) {
  const channels = useChannels();
  const oauth = useStartFacebookOAuth();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();
  const [systemUser, setSystemUser] = useState(false);
  // Đọc một lần lúc dựng trang rồi xóa khỏi lịch sử trình duyệt (tải lại trang không hiện lại thanh báo).
  const [justConnected, setJustConnected] = useState(() => readJustConnected(location.state));
  const [enableFor, setEnableFor] = useState<string | null>(null);
  useEffect(() => {
    if (readJustConnected(location.state) !== null) void navigate(location.pathname, { replace: true, state: null });
  }, [location.pathname, location.state, navigate]);
  const connectNow = () => {
    void oauth.run();
  };
  const zaloOAuth = useStartZaloOAuth();
  const connectZalo = () => {
    void zaloOAuth.run();
  };
  const qcz = useQueryClient();
  const zaloBack = useZaloReturn((a) => {
    setJustConnected({ id: a.id, name: `${a.name} (Zalo OA)` });
    void qcz.invalidateQueries({ queryKey: CHANNELS_KEY });
  });
  return (
    <div className="chat-set">
      <PageHeader
        title="Kênh kết nối"
        crumbs={[{ label: "Cài đặt", to: "/settings" }, { label: "Kênh kết nối" }]}
        actions={
          <>
            <Button
              variant="primary"
              loading={oauth.pending}
              onClick={connectNow}
              {...(oauth.pending ? {} : { "aria-label": "Kết nối Page Facebook" })}
            >
              {oauth.pending ? "Đang mở Facebook…" : "Thêm Page"}
            </Button>
            <span className="zalo-connect">
              <Button loading={zaloOAuth.pending} onClick={connectZalo}>
                {zaloOAuth.pending ? "Đang mở Zalo…" : "Kết nối Zalo OA"}
              </Button>
            </span>
            <ActionMenu
              label="Thêm cách kết nối"
              items={[
                { label: "Kết nối Zalo OA", onSelect: connectZalo },
                {
                  label: "Kết nối bằng mã system user",
                  onSelect: () => {
                    setSystemUser(true);
                  },
                },
              ]}
            />
          </>
        }
        meta="Mỗi dòng là một tài khoản kênh nhắn tin đổ tin vào Hộp chat: Facebook Page, Zalo OA."
      />
      {top}
      <LostAccessBar accounts={channels.data?.items ?? []} withAction={false} />
      {oauth.message !== null && <Notice tone="err" title={oauth.message} />}
      {zaloOAuth.message !== null && <Notice tone="err" title={zaloOAuth.message} />}
      {zaloBack.pending && <Notice tone="info" title="Đang nối Zalo OA…" />}
      {zaloBack.message !== null && <Notice tone="err" title={zaloBack.message} />}
      {justConnected !== null && (
        <Notice
          tone="ok"
          title={`Đã nối ${justConnected.name} · đang chỉ xem`}
          action={{
            label: "Bật gửi thật",
            onClick: () => {
              setEnableFor(justConnected.id);
            },
          }}
          secondaryAction={{
            label: "Đóng",
            onClick: () => {
              setJustConnected(null);
            },
          }}
        />
      )}
      <PageState
        query={channels}
        label="Đang tải kênh kết nối"
        what="tải kênh kết nối"
        skeleton={{ kind: "lines", rows: 3 }}
        isEmpty={(d) => d.items.length === 0}
        empty={{
          title: "Chưa nối kênh nào",
          text: "Nối Page Facebook để tin nhắn và comment đổ về Hộp chat. Cần tài khoản Facebook là quản trị của Page.",
          action: { label: "Kết nối Page Facebook", onClick: connectNow },
        }}
      >
        {(d) => (
          <Card className="chlist">
            {d.items.map((a) => (
              <ChannelRow
                key={a.id}
                a={a}
                fresh={justConnected?.id === a.id}
                enableRequested={enableFor === a.id}
                onEnableHandled={() => {
                  setEnableFor(null);
                }}
                reconnecting={a.channel === "zalo" ? zaloOAuth.pending : oauth.pending}
                onReconnect={a.channel === "zalo" ? connectZalo : connectNow}
              />
            ))}
          </Card>
        )}
      </PageState>
      {children}
      {systemUser && (
        <SystemTokenForm
          onClose={() => {
            setSystemUser(false);
          }}
          onConnected={() => {
            setSystemUser(false);
            void qc.invalidateQueries({ queryKey: CHANNELS_KEY });
          }}
        />
      )}
    </div>
  );
}
