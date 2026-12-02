// Chọn phiên live (mockup docs/mockups/m4/live.html trạng thái A, D; HV48): mỗi phiên một nút, phiên đang live có chip
// "Đang live"; "+ Thêm phiên bằng link video" khi CRM chưa tự nhận (startLiveSessionManually, Task 170, cần live.operate
// trên Page). Phiên lấy từ listLiveSessions (since = đầu ngày giờ Việt Nam).
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router";
import { endLiveSessionManually, startLiveSessionManually, type ChannelAccount, type LiveSession } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { ActionMenu, Button, Dialog, Notice, Select, confirm, type ActionMenuItem } from "../../ui";
import { hourMinute, sessionTitle } from "./liveRules";

/** Khóa truy vấn danh sách phiên (không có chủ đề realtime riêng: resync 20 s tải lại). */
export const SESSIONS_KEY = "live.sessions";

export interface SessionPickerProps {
  sessions: readonly LiveSession[];
  selectedId: string | null;
  pageName: (pageId: string) => string;
  /** Page người dùng thêm phiên được (có live.operate). */
  pages: readonly ChannelAccount[];
  canStart: boolean;
  onPick: (sessionId: string) => void;
}

export function sessionWhen(s: LiveSession): string {
  if (s.status === "live") return `từ ${hourMinute(s.startedAt)}`;
  return s.endedAt === undefined ? hourMinute(s.startedAt) : `${hourMinute(s.startedAt)}–${hourMinute(s.endedAt)}`;
}

export function SessionPicker({ sessions, selectedId, pageName, pages, canStart, onPick }: SessionPickerProps) {
  const [adding, setAdding] = useState(false);
  const qc = useQueryClient();
  const selected = sessions.find((x) => x.id === selectedId);
  const end = useWriteAction((key, id: string) =>
    unwrap(endLiveSessionManually({ path: { id }, headers: { "Idempotency-Key": key } })),
  );
  const endSession = async (target: LiveSession) => {
    const ok = await confirm({
      title: `Kết thúc theo dõi "${sessionTitle(target)}"?`,
      body: "CRM ngừng nhận comment mới của phiên này. Comment, đơn nháp đã có vẫn giữ. Dùng khi Page đã tắt live mà CRM chưa tự nhận ra.",
      confirmLabel: "Kết thúc theo dõi",
      cancelLabel: "Không",
    });
    if (!ok) return;
    const r = await end.run(target.id);
    if (r.ok) void qc.invalidateQueries({ queryKey: [SESSIONS_KEY] });
  };
  const items: ActionMenuItem[] = [
    {
      label: "Thêm phiên bằng link video",
      onSelect: () => {
        setAdding(true);
      },
    },
    ...(selected?.status === "live"
      ? [{ label: "Kết thúc theo dõi phiên…", onSelect: () => void endSession(selected), danger: true }]
      : []),
  ];
  return (
    <div className="sess-bar">
      <Select
        label="Phiên"
        value={selectedId ?? ""}
        placeholder="Chọn phiên"
        options={sessions.map((x) => ({
          value: x.id,
          label: `${x.status === "live" ? "Đang live" : "Đã kết thúc"} · ${sessionTitle(x)}`,
          meta: `${pageName(x.pageId)} · ${sessionWhen(x)}`,
        }))}
        onChange={onPick}
      />
      {canStart && <ActionMenu label="Thao tác phiên" items={items} disabled={end.pending} />}
      {end.message !== null && <Notice tone="err">{end.message}</Notice>}
      {adding && (
        <AddSessionDialog
          pages={pages}
          onClose={() => {
            setAdding(false);
          }}
        />
      )}
    </div>
  );
}

interface StartBody {
  pageId: string;
  videoIdOrUrl: string;
}

/** Hộp "Thêm phiên live" (trạng thái D của mockup). Thêm xong mở phiên vừa thêm. */
export function AddSessionDialog({ pages, onClose }: { pages: readonly ChannelAccount[]; onClose: () => void }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [picked, setPicked] = useState("");
  // Page chọn; chưa chọn thì Page đầu (danh sách Page có thể tải xong sau khi mở hộp).
  const pageId = picked !== "" ? picked : (pages[0]?.id ?? "");
  const [video, setVideo] = useState("");
  const [done, setDone] = useState<LiveSession | null>(null);
  const write = useWriteAction((key, b: StartBody) =>
    unwrap(
      startLiveSessionManually({
        path: { id: b.pageId },
        body: { videoIdOrUrl: b.videoIdOrUrl },
        headers: { "Idempotency-Key": key },
      }),
    ),
  );
  const v = video.trim();
  const submit = async () => {
    const r = await write.run({ pageId, videoIdOrUrl: v });
    if (!r.ok) return;
    void qc.invalidateQueries({ queryKey: [SESSIONS_KEY] });
    setDone(r.data);
  };
  return (
    <Dialog
      open
      title="Thêm phiên live"
      closeButton
      busy={write.pending}
      dirty={v !== "" && done === null}
      onClose={onClose}
      footer={
        done === null ? (
          <>
            <Button variant="text" disabled={write.pending} onClick={onClose}>
              Hủy
            </Button>
            <Button
              variant="primary"
              loading={write.pending}
              disabled={v === "" || pageId === ""}
              onClick={() => void submit()}
            >
              Thêm phiên
            </Button>
          </>
        ) : (
          <Button
            variant="primary"
            onClick={() => {
              onClose();
              void navigate(`/live/${done.id}`);
            }}
          >
            Mở phiên
          </Button>
        )
      }
    >
      {done !== null ? (
        <div className="box box-ok small">{`Đã thêm phiên ${sessionTitle(done)}. CRM mở luồng comment trong ít giây.`}</div>
      ) : (
        <>
          <label className="field">
            <span>Page</span>
            <span className="select-wrap">
              <select
                value={pageId}
                onChange={(e) => {
                  setPicked(e.target.value);
                }}
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <label className="field">
            <span>Link hoặc mã video *</span>
            <input
              className="input"
              placeholder="VD: https://facebook.com/page/videos/123456789"
              maxLength={500}
              value={video}
              onChange={(e) => {
                setVideo(e.target.value);
              }}
            />
          </label>
          <p className="hint">Dùng khi CRM chưa tự nhận phiên. CRM lấy mã video từ link.</p>
          {write.message !== null && <p className="field-err">{write.message}</p>}
        </>
      )}
    </Dialog>
  );
}
