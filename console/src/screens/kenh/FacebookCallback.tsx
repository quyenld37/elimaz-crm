// Quay về từ Facebook: /settings/channels/facebook/callback?code=…&state=… (kế hoạch M4 Task 178; mockup
// ket-noi-page.html trạng thái B, HV35; rà UI 29/11 Task 563, mockup ux-2911 HV2, HV3, HV4). Đọc code, state rồi xóa
// chúng khỏi thanh địa chỉ (history.replaceState) trước khi gọi exchangeFacebookOAuth. Hộp chọn Page mở NGAY khi quay
// về (khung xương trong lúc chờ; quá 15 giây báo Facebook chậm kèm Thử lại), mỗi Page một thẻ có ảnh; chọn → connectFacebookPage.
// Page mới luôn ở chế độ chỉ xem (Q22). Lỗi báo ở đầu trang kèm Thử lại / Đóng.
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import {
  connectFacebookPage,
  exchangeFacebookOAuth,
  type FacebookOAuthPages,
  type FacebookPageOption,
} from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction, type WriteResult } from "../../app/idempotency";
import { Button, Dialog, LoadingState, Notice, SearchField, foldVN } from "../../ui";
import { ChannelsPage, useStartFacebookOAuth } from "./ChannelsPage";
import { ConnectError } from "./connectErrors";
import { CHANNELS_KEY } from "./kenhData";
import { PageAvatar } from "./PageAvatar";

export const TEXT_NO_CODE = "Chưa nối được: Facebook không trả mã đăng nhập (có thể bạn đã hủy).";
const TEXT_NO_CODE_HELP = "Muốn nối Page thì làm lại; nhớ tích Page cần nối ở bước Facebook hỏi quyền.";
const CHANNELS_PATH = "/settings/channels";
/** Quá chừng này chưa có danh sách Page thì báo Facebook chậm và mời thử lại (HV2). */
export const SLOW_MS = 15_000;
/** Từ chừng này Page trở lên hộp chọn có ô tìm (mockup bước 3). */
export const SEARCH_FROM = 6;

/** code, state Facebook gửi về trên thanh địa chỉ; thiếu một trong hai → null. */
function readOAuthParams(): { code: string; state: string } | null {
  const q = new URLSearchParams(window.location.search);
  const code = q.get("code") ?? "";
  const state = q.get("state") ?? "";
  return code === "" || state === "" ? null : { code, state };
}

/** Xóa mọi tham số khỏi thanh địa chỉ (chỉ giữ đường dẫn), trước khi gửi mã đi đổi. */
function clearOAuthParams() {
  if (window.location.search !== "") window.history.replaceState(window.history.state, "", window.location.pathname);
}

/** Vì sao Page này chưa chọn được, kèm cách sửa; null khi chọn được. */
function unusable(p: FacebookPageOption): string | null {
  if (p.connectedElsewhere) return "Đang nối với một CRM khác.";
  if (!p.canMessage && !p.canModerate)
    return "Thiếu quyền nhắn tin và kiểm duyệt comment. Nhờ quản trị Page cấp quyền cho bạn rồi kết nối lại.";
  if (!p.canMessage) return 'Thiếu quyền nhắn tin. Nhờ quản trị Page cấp quyền "Tin nhắn" cho bạn rồi kết nối lại.';
  if (!p.canModerate) return "Thiếu quyền kiểm duyệt comment. Nhờ quản trị Page cấp quyền này cho bạn rồi kết nối lại.";
  return null;
}

const READ_ONLY_NOTE = (
  <Notice tone="info">
    <b>Page mới vào ở chế độ chỉ xem:</b> nhận tin, chưa gửi gì ra Facebook (kể cả tin tự động) cho tới khi bạn bật gửi
    thật.
  </Notice>
);

function PageCard({ p, chosen, onPick }: { p: FacebookPageOption; chosen: boolean; onPick: (id: string) => void }) {
  const why = unusable(p);
  return (
    <label className={["pg-card", chosen ? "is-chosen" : "", why === null ? "" : "is-off"].join(" ").trim()}>
      <input
        type="radio"
        className="sr-only"
        name="fb-page"
        aria-label={why === null ? p.name : `${p.name}. ${why}`}
        checked={chosen}
        disabled={why !== null}
        onChange={() => {
          onPick(p.pageId);
        }}
      />
      <PageAvatar name={p.name} url={p.pictureUrl} />
      <span className="pg-txt">
        <b className="pg-name" title={p.name}>
          {p.name}
        </b>
        {why === null ? (
          <span className="small muted num">
            {p.category !== undefined && p.category !== "" ? `${p.category} · ` : ""}ID {p.pageId}
          </span>
        ) : (
          <span className="small pg-why">{why}</span>
        )}
      </span>
    </label>
  );
}

function PickerLoading({
  onClose,
  onRetry,
  retrying,
}: {
  onClose: () => void;
  onRetry: () => void;
  retrying: boolean;
}) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setSlow(true);
    }, SLOW_MS);
    return () => {
      clearTimeout(t);
    };
  }, []);
  return (
    <Dialog
      open
      title="Chọn Page để kết nối"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Hủy
          </Button>
          <Button variant="primary" disabledReason="Đang lấy danh sách Page">
            Kết nối
          </Button>
        </>
      }
    >
      <p className="small muted" role="status">
        Đang lấy danh sách Page từ Facebook…
      </p>
      <LoadingState active label="Đang tải danh sách Page" kind="lines" rows={3} delayMs={0} />
      {slow && (
        <Notice tone="warn" action={{ label: retrying ? "Đang mở Facebook…" : "Thử lại", onClick: onRetry }}>
          Facebook đang chậm, vẫn đang chờ…
        </Notice>
      )}
    </Dialog>
  );
}

function PagePicker({
  result,
  onClose,
  onRelogin,
}: {
  result: FacebookOAuthPages;
  onClose: () => void;
  onRelogin: () => void;
}) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const sorted = useMemo(
    () => [...result.pages].sort((x, y) => Number(unusable(x) !== null) - Number(unusable(y) !== null)),
    [result.pages],
  );
  const usable = sorted.filter((p) => unusable(p) === null);
  // Chỉ có đúng một Page dùng được thì chọn sẵn (mockup bước 3).
  const [pageId, setPageId] = useState(usable.length === 1 ? (usable[0]?.pageId ?? "") : "");
  const [query, setQuery] = useState("");
  // Tên Page lúc lỗi xảy ra: chọn Page khác sau đó không làm lỗi cũ đổi tên.
  const [failedName, setFailedName] = useState<string | null>(null);
  const connect = useWriteAction((key, b: { pageId: string; sessionId: string }) =>
    unwrap(connectFacebookPage({ body: b, headers: { "Idempotency-Key": key } })),
  );
  const chosen = sorted.find((p) => p.pageId === pageId);
  const shown = query.trim() === "" ? sorted : sorted.filter((p) => foldVN(p.name).includes(foldVN(query.trim())));
  const empty = result.pages.length === 0;
  const label = chosen === undefined ? "Kết nối" : `Kết nối ${chosen.name}`;
  return (
    <Dialog
      open
      title="Chọn Page để kết nối"
      onClose={onClose}
      busy={connect.pending}
      footer={
        <>
          <Button variant="secondary" disabled={connect.pending} onClick={onClose}>
            Hủy
          </Button>
          {!empty && (
            <Button
              variant="primary"
              disabled={chosen === undefined}
              loading={connect.pending}
              onClick={() => {
                void connect.run({ pageId, sessionId: result.sessionId }).then((r) => {
                  if (!r.ok) {
                    setFailedName(chosen?.name ?? pageId);
                    return;
                  }
                  void qc.invalidateQueries({ queryKey: CHANNELS_KEY });
                  void navigate(CHANNELS_PATH, {
                    replace: true,
                    state: { connected: { id: r.data.id, name: r.data.name } },
                  });
                });
              }}
            >
              {connect.pending ? "Đang kết nối…" : label}
            </Button>
          )}
        </>
      }
    >
      {empty ? (
        <div className="stack">
          <p className="small">Tài khoản này không quản trị Page nào.</p>
          <div>
            <Button onClick={onRelogin}>Đăng nhập tài khoản Facebook khác</Button>
          </div>
        </div>
      ) : (
        <div className="stack">
          {result.pages.length >= SEARCH_FROM && (
            <SearchField label="Tìm Page" placeholder="Tìm Page" onSearch={setQuery} />
          )}
          <p className="small muted">
            Facebook cho CRM thấy {String(result.pages.length)} Page bạn quản trị. Chọn một Page.
          </p>
          <div className="pg-list" role="radiogroup" aria-label="Page">
            {shown.map((p) => (
              <PageCard key={p.pageId} p={p} chosen={p.pageId === pageId} onPick={setPageId} />
            ))}
            {shown.length === 0 && <p className="small muted">Không có Page nào khớp "{query.trim()}".</p>}
          </div>
          {READ_ONLY_NOTE}
        </div>
      )}
      {connect.error !== null && (
        <ConnectError error={connect.error} pageName={`Page "${failedName ?? chosen?.name ?? pageId}"`} />
      )}
    </Dialog>
  );
}

export function FacebookCallback() {
  const navigate = useNavigate();
  const oauth = useStartFacebookOAuth();
  const exchange = useWriteAction((key, b: { code: string; state: string }) =>
    unwrap(exchangeFacebookOAuth({ body: b, headers: { "Idempotency-Key": key } })),
  );
  const [result, setResult] = useState<FacebookOAuthPages | null>(null);
  // Đọc một lần lúc dựng trang (không đổi thanh địa chỉ ở đây); hiệu ứng dưới xóa chúng rồi mới gọi API.
  const [params] = useState(readOAuthParams);
  const missing = params === null;
  const started = useRef(false);
  const runRef = useRef<((b: { code: string; state: string }) => Promise<WriteResult<FacebookOAuthPages>>) | null>(
    null,
  );
  useEffect(() => {
    runRef.current = (b) => exchange.run(b);
  });
  useEffect(() => {
    // Một lần cho mỗi lần quay về (StrictMode chạy hiệu ứng hai lần; mã đăng nhập chỉ dùng được một lần).
    if (started.current) return;
    started.current = true;
    clearOAuthParams();
    if (params === null || runRef.current === null) return;
    void runRef.current(params).then((r) => {
      if (r.ok) setResult(r.data);
    });
  }, [params]);

  const close = () => {
    void navigate(CHANNELS_PATH, { replace: true });
  };
  const retry = () => {
    void oauth.run();
  };
  const failed = missing || exchange.error !== null;
  const waiting = !failed && result === null;
  const again = { label: oauth.pending ? "Đang mở Facebook…" : "Thử lại", onClick: retry };
  const dismiss = { label: "Đóng", onClick: close };
  return (
    <ChannelsPage
      top={
        failed &&
        (missing ? (
          <Notice tone="err" title={TEXT_NO_CODE} action={again} secondaryAction={dismiss}>
            {TEXT_NO_CODE_HELP}
          </Notice>
        ) : (
          <ConnectError error={exchange.error} pageName="Page" action={again} secondaryAction={dismiss} />
        ))
      }
    >
      {oauth.message !== null && <Notice tone="err" title={oauth.message} />}
      {waiting && <PickerLoading onClose={close} onRetry={retry} retrying={oauth.pending} />}
      {result !== null && <PagePicker result={result} onClose={close} onRelogin={retry} />}
    </ChannelsPage>
  );
}
