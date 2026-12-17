// Tệp đính kèm của một tin (Task 175; mockup hoi-thoai.html trạng thái A; HV13; TP04). Không nạp gì khi chưa bấm: bấm
// mới xin đường có hạn 5 phút (getAttachmentUrl). Ảnh hiện trong trang, cao tối đa 360 px, có liên kết xem cỡ thật; tệp
// khác là MỘT dòng: loại tệp, tên, loại, biểu tượng tải về (ux-0312 C-f; API chưa trả cỡ tệp nên chưa ghi cỡ). Tên tệp từ khách hiện dạng chữ.
import { useState } from "react";
import { getAttachmentUrl, type ChatAttachment } from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { Button, ShadButton } from "../../../ui";

type Loaded =
  { state: "idle" } | { state: "loading" } | { state: "ready"; url: string } | { state: "error"; text: string };

function useAttachmentUrl(conversationId: string, fileId: string | undefined) {
  const [s, setS] = useState<Loaded>({ state: "idle" });
  const load = () => {
    if (fileId === undefined || s.state === "loading") return;
    setS({ state: "loading" });
    unwrap(getAttachmentUrl({ path: { id: conversationId, fileId } })).then(
      (r) => {
        setS({ state: "ready", url: r.url });
      },
      (e: unknown) => {
        setS({ state: "error", text: errorMessage(e) });
      },
    );
  };
  return { s, load };
}

const KIND_TEXT: Readonly<Record<string, string>> = {
  video: "Video",
  audio: "Âm thanh",
  sticker: "Nhãn dán",
  file: "Tệp",
};

/** Tệp chưa có ở kho CRM (status của mục đính kèm, Task 155): đang tải về, hay không lấy được (lý do). */
const BROKEN: Readonly<Record<string, string>> = {
  pending: "Đang tải tệp về CRM",
  blocked: "Không lấy được tệp: địa chỉ không thuộc máy chủ của kênh",
  unavailable: "Không lấy được tệp: kênh báo tệp không còn",
  too_large: "Không lấy được tệp: quá 25 MB",
  failed: "Không lấy được tệp từ kênh",
  expired: "Không lấy được tệp: quá hạn tải về",
};
const notReady = (a: ChatAttachment) => a.fileId === undefined || a.status in BROKEN;
const brokenText = (a: ChatAttachment) => BROKEN[a.status] ?? "Không lấy được tệp từ kênh";

function ImageAttachment({
  conversationId,
  a,
  outgoing,
}: {
  conversationId: string;
  a: ChatAttachment;
  outgoing: boolean;
}) {
  const { s, load } = useAttachmentUrl(conversationId, a.fileId);
  const label = outgoing ? "Ảnh shop gửi" : "Ảnh khách gửi";
  if (s.state === "ready")
    return (
      <div className="att-view">
        <img className="att-img" src={s.url} alt={label} />
        <Button variant="text" href={s.url} target="_blank" rel="noreferrer noopener">
          Xem cỡ thật
        </Button>
      </div>
    );
  return (
    <div className="att-view">
      <ShadButton
        variant="ghost"
        type="button"
        className="inline-block h-auto min-h-0 shrink gap-0 rounded-none border-0 p-0 [font:inherit] text-left text-inherit whitespace-normal hover:bg-transparent hover:text-inherit aria-expanded:bg-transparent att-img is-tall att-btn"
        aria-label={`${label}, bấm để xem`}
        disabled={notReady(a) || s.state === "loading"}
        onClick={load}
      >
        {notReady(a) ? brokenText(a) : s.state === "loading" ? "Đang mở ảnh…" : "Bấm để xem ảnh"}
      </ShadButton>
      {s.state === "error" && <span className="small err-text">{s.text}</span>}
    </div>
  );
}

function FileAttachment({ conversationId, a }: { conversationId: string; a: ChatAttachment }) {
  const { s, load } = useAttachmentUrl(conversationId, a.fileId);
  const name = a.name ?? KIND_TEXT[a.type] ?? "Tệp";
  const ext =
    /\.([A-Za-z0-9]{1,4})$/.exec(name)?.[1]?.toUpperCase() ?? (KIND_TEXT[a.type] ?? "Tệp").slice(0, 4).toUpperCase();
  return (
    <div className="att-file">
      <span className="att-ext" aria-hidden="true">
        {ext}
      </span>
      <div className="grow">
        <b className="ellip" title={name}>
          {name}
        </b>
        <span className="xs muted ellip">
          {notReady(a)
            ? brokenText(a)
            : s.state === "ready"
              ? "Liên kết tải có hạn 5 phút"
              : (KIND_TEXT[a.type] ?? "Tệp")}
        </span>
        {s.state === "error" && <span className="small err-text">{s.text}</span>}
      </div>
      {s.state === "ready" ? (
        <Button variant="text" href={s.url} download={name} aria-label="Tải về">
          ⤓
        </Button>
      ) : (
        <Button variant="text" aria-label="Tải về" disabled={notReady(a) || s.state === "loading"} onClick={load}>
          ⤓
        </Button>
      )}
    </div>
  );
}

/** Chỉ hiện link https của kênh (không javascript:, data:, http:). */
const safeLink = (u: string | undefined) => (u?.startsWith("https://") === true ? u : undefined);

const GONE_TEXT: Readonly<Record<string, string>> = {
  image: "Ảnh đã hết hạn",
  sticker: "Nhãn dán đã hết hạn",
  video: "Video đã hết hạn",
};

/**
 * Tệp CRM không lưu, chỉ giữ link của kênh (status link, kênh Pancake; chủ shop 16/12/2026, mockup ux-1612): ảnh, nhãn
 * dán, video hiện thẳng từ link; link hết hạn (ảnh lỗi) → "… đã hết hạn · Mở trên Pancake". Tệp khác là một liên kết.
 */
function LinkAttachment({ a, outgoing }: { a: ChatAttachment; outgoing: boolean }) {
  const [gone, setGone] = useState(false);
  const url = safeLink(a.url);
  const label = `${a.type === "sticker" ? "Nhãn dán" : a.type === "video" ? "Video" : "Ảnh"} ${outgoing ? "shop gửi" : "khách gửi"}`;
  if (url === undefined || gone)
    return (
      <div className="att-gone" role="note">
        <b>{GONE_TEXT[a.type] ?? "Tệp đã hết hạn"}</b>
        <span className="small muted">Kênh không còn giữ tệp này.</span>
        <Button variant="text" href="https://pancake.vn" target="_blank" rel="noreferrer noopener">
          Mở trên Pancake
        </Button>
      </div>
    );
  const onError = () => {
    setGone(true);
  };
  if (a.type === "image" || a.type === "sticker")
    return (
      <div className="att-view">
        <img
          className={a.type === "sticker" ? "att-sticker" : "att-img"}
          src={url}
          alt={label}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={onError}
        />
      </div>
    );
  if (a.type === "video" || a.type === "audio")
    return (
      <div className="att-view">
        {a.type === "video" ? (
          <video className="att-img" src={url} controls preload="metadata" aria-label={label} onError={onError} />
        ) : (
          <audio src={url} controls preload="metadata" aria-label={label} onError={onError} />
        )}
      </div>
    );
  return (
    <Button variant="text" href={url} target="_blank" rel="noreferrer noopener">
      {a.name ?? "Mở tệp"}
    </Button>
  );
}

export function AttachmentView({
  conversationId,
  attachments,
  outgoing,
}: {
  conversationId: string;
  attachments: readonly ChatAttachment[];
  outgoing: boolean;
}) {
  return (
    <>
      {attachments.map((a, i) =>
        a.status === "link" ? (
          <LinkAttachment key={`l${String(i)}`} a={a} outgoing={outgoing} />
        ) : a.type === "image" ? (
          <ImageAttachment key={a.fileId ?? i} conversationId={conversationId} a={a} outgoing={outgoing} />
        ) : (
          <FileAttachment key={a.fileId ?? i} conversationId={conversationId} a={a} />
        ),
      )}
    </>
  );
}
