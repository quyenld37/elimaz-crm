// Khối "Cần nhắn tay" của màn Quà sinh nhật (mockup ux-1612 chốt 16/12): mã chưa gửi tự động (khách không đồng ý Zalo,
// email, hay gửi lỗi), sinh nhật gần nhất trước. Mỗi khách một dòng có tờ lịch ngày sinh; bấm mã để chép mã, Chép tin
// (đúng mẫu tin của website), Mở Zalo với số đầy đủ, "Đã nhắn" (markBirthdayMessaged). Chỉ hiện số che giữa.
import { CheckIcon, CopyIcon, ExternalLinkIcon } from "lucide-react";
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { markBirthdayMessaged, type BirthdayGift, type BirthdayGiftList } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button, Count, Notice } from "../../ui";
import { ErrorBox } from "./BirthdayParts";
import { TODO_LIMIT, headers, reloadBirthday } from "./birthdayData";
import { birthdayInText, giftMessage, maskPhone, zaloLink } from "./birthdayRules";

/** Vì sao mã này phải nhắn tay. */
const whyText = (g: BirthdayGift) =>
  !g.zalo && !g.mail ? "khách chưa đồng ý nhận Zalo, email" : "chưa gửi tự động được";

export function TodoTab(o: {
  todo: UseQueryResult<BirthdayGiftList>;
  canManage: boolean;
  onToast: (t: string | null) => void;
}) {
  const qc = useQueryClient();
  const mark = useWriteAction((key: string, codes: string[]) =>
    unwrap(markBirthdayMessaged({ body: { codes }, headers: headers(key) })),
  );
  const items = o.todo.data?.items;

  const toClipboard = (text: string, done: string) => {
    navigator.clipboard.writeText(text).then(
      () => {
        o.onToast(done);
      },
      () => {
        o.onToast("Trình duyệt không cho chép. Cho phép trang chép vào bộ nhớ tạm rồi bấm lại.");
      },
    );
  };
  const markCode = (code: string) => {
    o.onToast(null);
    void mark.run([code]).then((r) => {
      if (!r.ok) return;
      o.onToast(r.data.marked.length === 0 ? "Mã này đã được ghi đã nhắn trước đó." : "Đã ghi đã nhắn 1 mã.");
      reloadBirthday(qc);
    });
  };

  function body() {
    if (o.todo.isError) return <ErrorBox error={o.todo.error} />;
    if (items === undefined) return null;
    if (items.length === 0)
      return (
        <div className="empty">
          <h3>Không có mã nào cần nhắn tay</h3>
          <p className="muted">Mã mới đều đã được website gửi tự động.</p>
        </div>
      );
    return (
      <ul className="bg-todo" aria-label="Mã cần nhắn tay">
        {items.map((g) => (
          <li key={g.code} className="bg-todo-row" aria-label={g.fullName}>
            <span className={`bg-cal${g.birthdayIn === 0 ? " bg-cal-today" : ""}`} aria-hidden="true">
              <small>{`TH${String(g.month)}`}</small>
              <b className="num">{g.day}</b>
            </span>
            <span className="bg-todo-who">
              <b className="clamp2 wrap-any" title={g.fullName}>
                {g.fullName}
              </b>
              <span className="small muted">
                <span className="num">{maskPhone(g.phone)}</span>
                {" · "}
                <span>{birthdayInText(g.birthdayIn)}</span>
                {` · ${whyText(g)}`}
              </span>
            </span>
            <span className="row bg-act">
              <Button
                size="sm"
                aria-label={`Chép mã ${g.code}`}
                onClick={() => {
                  toClipboard(g.code, `Đã chép mã ${g.code}.`);
                }}
              >
                <span className="code">{g.code}</span>{" "}
                <CopyIcon aria-hidden="true" className="inline size-4 align-[-3px]" />
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  toClipboard(giftMessage(g), `Đã chép tin cho ${g.fullName}. Dán vào Zalo rồi bấm "Đã nhắn".`);
                }}
              >
                Chép tin
              </Button>
              <Button size="sm" href={zaloLink(g.phone)} target="_blank">
                Mở Zalo <ExternalLinkIcon aria-hidden="true" className="inline size-4 align-[-3px]" />
              </Button>
              {o.canManage && (
                <Button
                  size="sm"
                  disabled={mark.pending}
                  onClick={() => {
                    markCode(g.code);
                  }}
                >
                  <CheckIcon aria-hidden="true" className="inline size-4 align-[-3px]" /> Đã nhắn
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
    );
  }

  return (
    <section className="card bg-card" aria-labelledby="bg-todo-h" data-testid="bg-todo">
      <div className="row-between">
        <h2 id="bg-todo-h" className="row">
          Cần nhắn tay {items !== undefined && <Count n={items.length} />}
        </h2>
        <span className="small muted">Zalo, email không gửi được: nhắn tay bằng tin mẫu</span>
      </div>
      <div className="stack-sm">
        {mark.message !== null && <Notice tone="err">{mark.message}</Notice>}
        {body()}
        {items !== undefined && items.length >= TODO_LIMIT && (
          <p className="hint">{`Đang hiện ${String(TODO_LIMIT)} mã đầu; đánh dấu xong sẽ hiện tiếp các mã còn lại.`}</p>
        )}
      </div>
    </section>
  );
}
