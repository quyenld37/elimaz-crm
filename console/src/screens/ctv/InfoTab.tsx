// Tab Thông tin của hồ sơ CTV (plan docs/plan/ctv.md việc 2): dải 3 bước khi Chờ duyệt, thông tin, link giới thiệu.
// Hồ sơ đã xóa: chỉ đọc, không SĐT, email, kênh, link.
import type { ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import type { AffiliateDetail } from "../../api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "cn";
import { Section, displayPhone, formatCount, formatDate } from "../../shared/khung";
import { copyText } from "./copyText";
import { METHODS, METHOD_TEXT, TIER_TEXT, primaryOf, refLink, type Action, type ActionId } from "./ctvRules";

export function InfoTab({
  detail,
  actions,
  onDo,
  onPayout,
}: {
  detail: AffiliateDetail;
  actions: readonly Action[];
  onDo: (id: ActionId) => void;
  /** Sang tab Nhận tiền; không có quyền nhập thì bỏ trống. */
  onPayout: (() => void) | undefined;
}) {
  const { affiliate: a } = detail;
  const erased = a.erasedAt !== undefined;
  const method = METHODS.find((m) => m === a.identityMethod);
  return (
    <div className="flex flex-col gap-4 md:gap-6">
      {a.status === "pending" && !erased && <Steps detail={detail} actions={actions} onDo={onDo} onPayout={onPayout} />}
      <div className="grid items-start gap-4 md:gap-6 lg:grid-cols-2">
        <Section title="Thông tin">
          <dl className="grid grid-cols-[minmax(7rem,max-content)_minmax(0,1fr)] gap-x-4 gap-y-2.5">
            <Row label="Họ tên">{a.fullName}</Row>
            {a.phone !== undefined && (
              <Row label="Số điện thoại">
                <a href={`tel:${a.phone}`} className="text-primary-strong tabular-nums hover:underline">
                  {displayPhone(a.phone)}
                </a>
              </Row>
            )}
            {a.email !== undefined && <Row label="Email">{a.email}</Row>}
            <Row label="Nhóm">{TIER_TEXT[a.tier]}</Row>
            {!erased && <Row label="Kênh">{a.channels === undefined ? <Blank /> : <Channels text={a.channels} />}</Row>}
            <Row label="Ngày đăng ký">
              {formatDate(a.createdAt)} · {a.appliedVia === "web" ? "trên web" : "nhân viên nhập"}
            </Row>
            <Row label="Xác thực">
              {a.identityVerified ? (
                <>
                  {method === undefined ? "Đã xác thực" : METHOD_TEXT[method]}
                  {a.identityVerifiedAt !== undefined && ` · ${formatDate(a.identityVerifiedAt)}`}
                  {a.identityNote !== undefined && (
                    <span className="block text-xs text-foreground-mid">{a.identityNote}</span>
                  )}
                </>
              ) : (
                "Chưa xác thực"
              )}
            </Row>
            <Row label="Điều khoản">{a.termsAccepted ? "Đã chấp nhận bản đang dùng" : "Chưa chấp nhận"}</Row>
            {a.statusReason !== "" && <Row label="Lý do">{a.statusReason}</Row>}
            {a.erasedAt !== undefined && <Row label="Đã xóa ngày">{formatDate(a.erasedAt)}</Row>}
          </dl>
        </Section>
        {!erased && <Links detail={detail} />}
      </div>
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <>
    <dt className="text-small text-foreground-mid">{label}</dt>
    <dd className="min-w-0 break-words">{children}</dd>
  </>
);

const Blank = () => <span className="text-muted-foreground">Chưa có</span>;

/** Mỗi dòng một link; chỉ địa chỉ http(s) mới bấm được. */
function Channels({ text }: { text: string }) {
  return (
    <ul>
      {text.split("\n").map((line, i) => (
        <li key={i} className="break-all">
          {/^https?:\/\//iu.test(line.trim()) ? (
            <a href={line.trim()} target="_blank" rel="noreferrer" className="text-primary-strong hover:underline">
              {line.trim()}
            </a>
          ) : (
            line
          )}
        </li>
      ))}
    </ul>
  );
}

function Steps({
  detail,
  actions,
  onDo,
  onPayout,
}: {
  detail: AffiliateDetail;
  actions: readonly Action[];
  onDo: (id: ActionId) => void;
  onPayout: (() => void) | undefined;
}) {
  const main = primaryOf(actions);
  const approve = actions.find((x) => x.id === "approve");
  const steps = [
    { id: "verify" as const, text: "Xác thực danh tính", done: detail.affiliate.identityVerified },
    { id: "approve" as const, text: "Duyệt và cấp mã", done: false },
    { id: null, text: "Nhập thông tin nhận tiền", done: detail.profile.exists },
  ];
  return (
    <Card className="gap-0 py-0">
      <ol className="grid divide-y md:grid-cols-3 md:divide-x md:divide-y-0">
        {steps.map((s, i) => {
          const action = actions.find((x) => x.id === s.id);
          return (
            <li key={s.text} className="flex items-start gap-3 p-4">
              <span
                className={cn(
                  "grid size-7 shrink-0 place-items-center rounded-full border text-sm font-semibold tabular-nums",
                  s.done && "border-transparent bg-st-green-bg text-st-green-fg",
                )}
              >
                {s.done ? <Check aria-label="Đã xong" className="size-4" /> : i + 1}
              </span>
              <div className="flex min-w-0 flex-col items-start gap-2">
                <span className="pt-1 font-semibold">{s.text}</span>
                {!s.done && action !== undefined && (
                  <Button
                    variant={main?.id === action.id ? "default" : "outline"}
                    className="h-9 max-md:h-11"
                    disabled={action.locked !== undefined}
                    onClick={() => {
                      onDo(action.id);
                    }}
                  >
                    {action.id === "approve" ? "Duyệt" : "Xác thực"}
                  </Button>
                )}
                {s.id === null && !s.done && onPayout !== undefined && (
                  <Button variant="outline" className="h-9 max-md:h-11" onClick={onPayout}>
                    Nhập
                  </Button>
                )}
                {s.id === "approve" && approve?.locked !== undefined && (
                  <span className="text-xs text-foreground-mid">{approve.locked}</span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function Links({ detail }: { detail: AffiliateDetail }) {
  const { affiliate: a, links, websiteDomain } = detail;
  const code = a.code;
  const live = a.status === "active";
  return (
    <Section title="Link giới thiệu">
      {code === undefined ? (
        <p className="text-foreground-mid">Duyệt xong mới có mã và link.</p>
      ) : (
        <div className="flex flex-col gap-3">
          {!live && (
            <p className="rounded-lg bg-muted px-3 py-2 text-foreground-mid">
              {a.status === "suspended" ? "Đang tạm dừng: mã và link không dùng được." : "Mã và link đã ngừng dùng."}
            </p>
          )}
          <ul className="divide-y">
            {live && <LinkLine title="Trang chủ" url={refLink(websiteDomain, code)} copy />}
            {links.map((l) => (
              <LinkLine
                key={l.id}
                title={l.label === "" ? l.landingPath : l.label}
                url={refLink(websiteDomain, code, l.landingPath)}
                note={`${formatCount(l.clicks30d)} lượt bấm 30 ngày`}
                copy={live}
              />
            ))}
          </ul>
          {links.length === 0 && <p className="text-xs text-foreground-mid">CTV chưa tạo link riêng nào.</p>}
        </div>
      )}
    </Section>
  );
}

function LinkLine({ title, url, note, copy }: { title: string; url: string; note?: string; copy: boolean }) {
  return (
    <li className="flex items-center gap-2 py-2.5 first:pt-0 last:pb-0">
      <div className="min-w-0 flex-1">
        <div className="truncate font-semibold">{title}</div>
        <div className="text-xs break-all text-foreground-mid">{url}</div>
        {note !== undefined && <div className="text-xs text-foreground-mid tabular-nums">{note}</div>}
      </div>
      {copy && (
        <Button
          variant="outline"
          size="icon-lg"
          className="max-md:size-11"
          aria-label={`Sao chép link ${title}`}
          onClick={() => {
            copyText(url, "Đã sao chép link");
          }}
        >
          <Copy />
        </Button>
      )}
    </li>
  );
}
