// Tab "Cần nhắn" của màn Quà sinh nhật (mockup trạng thái A): mã chưa gửi tự động (khách không đồng ý Zalo, email, hay
// gửi lỗi), sinh nhật gần nhất trước. Chép tin (đúng mẫu tin của website), mở Zalo với số đầy đủ, "Đã nhắn" một hay
// nhiều mã (markBirthdayMessaged). Bảng chỉ hiện số che giữa.
import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useState } from "react";
import { markBirthdayMessaged, type BirthdayGift, type BirthdayGiftList } from "../../api";
import { unwrap } from "../../app/errors";
import { useWriteAction } from "../../app/idempotency";
import { Button, DataTable, Notice } from "../../ui";
import { ErrorBox, Who } from "./BirthdayParts";
import { TODO_LIMIT, headers, reloadBirthday } from "./birthdayData";
import { birthdayInText, giftMessage, lastDay, maskPhone, zaloLink } from "./birthdayRules";

const two = (n: number) => String(n).padStart(2, "0");

export function TodoTab(o: {
  todo: UseQueryResult<BirthdayGiftList>;
  canManage: boolean;
  onToast: (t: string | null) => void;
}) {
  const qc = useQueryClient();
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const mark = useWriteAction((key: string, codes: string[]) =>
    unwrap(markBirthdayMessaged({ body: { codes }, headers: headers(key) })),
  );
  if (o.todo.isError) return <ErrorBox error={o.todo.error} />;
  const items = o.todo.data?.items;
  if (items === undefined) return null;
  if (items.length === 0)
    return (
      <div className="empty">
        <h2>Không có mã nào cần nhắn tay</h2>
        <p className="muted">Mã mới đều đã được website gửi tự động.</p>
      </div>
    );
  const shown = new Set(items.map((g) => g.code));
  const sel = [...picked].filter((c) => shown.has(c));

  const copy = (g: BirthdayGift) => {
    navigator.clipboard.writeText(giftMessage(g)).then(
      () => {
        o.onToast(`Đã chép tin cho ${g.fullName}. Dán vào Zalo rồi bấm "Đã nhắn".`);
      },
      () => {
        o.onToast("Trình duyệt không cho chép tin. Cho phép trang chép vào bộ nhớ tạm rồi bấm lại.");
      },
    );
  };
  const markCodes = (codes: string[]) => {
    o.onToast(null);
    void mark.run(codes).then((r) => {
      if (!r.ok) return;
      const done = r.data.marked.length;
      const before = codes.length - done;
      o.onToast(
        before > 0
          ? `Đã ghi đã nhắn ${String(done)} mã; ${String(before)} mã đã được ghi trước đó.`
          : `Đã ghi đã nhắn ${String(done)} mã.`,
      );
      setPicked(new Set());
      reloadBirthday(qc);
    });
  };

  return (
    <>
      {o.canManage && sel.length > 0 && (
        <div className="selbar">
          <span className="grow">{`Đã chọn ${String(sel.length)} khách`}</span>
          <Button
            onClick={() => {
              setPicked(new Set());
            }}
          >
            Bỏ chọn
          </Button>
          <Button
            variant="primary"
            loading={mark.pending}
            onClick={() => {
              markCodes(sel);
            }}
          >
            Đánh dấu đã nhắn
          </Button>
        </div>
      )}
      {mark.message !== null && <Notice tone="err">{mark.message}</Notice>}
      <DataTable
        caption="Mã cần nhắn tay"
        rows={items}
        rowKey={(g) => g.code}
        selection={
          o.canManage
            ? {
                selected: picked,
                onChange: (next) => {
                  setPicked(next);
                },
                rowLabel: (g) => `Chọn ${g.fullName}`,
              }
            : undefined
        }
        columns={[
          { key: "who", header: "Khách", cell: (g) => <Who name={g.fullName} phone={maskPhone(g.phone)} /> },
          {
            key: "bd",
            header: "Sinh nhật",
            cell: (g) => (
              <>
                <span className="num">{`${two(g.day)}/${two(g.month)}`}</span>
                {" · "}
                <span className={g.birthdayIn === 0 ? "small err-text" : "small muted"}>
                  {birthdayInText(g.birthdayIn)}
                </span>
              </>
            ),
          },
          { key: "code", header: "Mã quà", cell: (g) => <span className="code">{g.code}</span> },
          { key: "to", header: "Hạn dùng", cell: (g) => <span className="num small">{lastDay(g.validTo)}</span> },
          {
            key: "act",
            header: "Thao tác",
            cell: (g) => (
              <div className="row bg-act">
                <Button
                  size="sm"
                  variant="text"
                  onClick={() => {
                    copy(g);
                  }}
                >
                  Chép tin
                </Button>
                <Button size="sm" variant="text" href={zaloLink(g.phone)} target="_blank">
                  Mở Zalo ↗
                </Button>
                {o.canManage && (
                  <Button
                    size="sm"
                    disabled={mark.pending}
                    onClick={() => {
                      markCodes([g.code]);
                    }}
                  >
                    Đã nhắn
                  </Button>
                )}
              </div>
            ),
          },
        ]}
      />
      {items.length >= TODO_LIMIT && (
        <p className="hint">{`Đang hiện ${String(TODO_LIMIT)} mã đầu; đánh dấu xong sẽ hiện tiếp các mã còn lại.`}</p>
      )}
      <p className="hint">"Mở Zalo" mở cuộc trò chuyện với số đầy đủ của khách; danh sách chỉ hiện số che giữa.</p>
    </>
  );
}
