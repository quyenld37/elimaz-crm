// Tab Nhận tiền của hồ sơ CTV (plan docs/plan/ctv.md việc 3): nhãn duyệt, 4 số cuối, nhập và sửa, duyệt, xem số đầy đủ.
// Danh sách đặt key theo mã CTV cho cả hồ sơ: sang người khác thì mọi popup, số đang hiện đều mất.
import { useCallback, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { BadgeCheck, Eye, Pencil, TriangleAlert, WalletCards } from "lucide-react";
import {
  verifyAffiliatePayoutProfile,
  type AffiliateDetail,
  type StaffPayoutProfile,
  type VerifyProfileRequest,
} from "../../api";
import { unwrap } from "../../app/errors";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  EmptyBlock,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  StatusBadge,
  formatDate,
  useLeaveGuard,
  usePerms,
} from "../../shared/khung";
import { Note, useAct } from "./AffiliateActions";
import { REASON_SHORT, approveReasonError } from "./ctvRules";
import type { PayoutProfile } from "./newApi";
import { PayoutProfileForm } from "./PayoutProfileForm";
import { duplicateIdentity } from "./requestRules";
import { RevealDialog } from "./RevealDialog";

export function PayoutProfileTab({ detail }: { detail: AffiliateDetail }) {
  const { affiliate: a, profile: p } = detail;
  const { can } = usePerms();
  const [open, setOpen] = useState<"form" | "verify" | "reveal" | null>(null);
  const close = useCallback(() => {
    setOpen(null);
  }, []);
  // Đúng luật máy chủ: đã đóng, từ chối, đã xóa thì không nhập, sửa; đã xóa thì không duyệt. Đã xóa: chỉ đọc.
  const live = a.erasedAt === undefined;
  const edit = live && can("affiliate.manage") && a.status !== "closed" && a.status !== "rejected";
  const verify = live && p.exists && !p.verified && can("affiliate.payout.approve");
  const reveal = live && p.exists && can("affiliate.payout_profile.read");
  // Chờ duyệt, Tạm dừng: nút đặc đã ở đầu hồ sơ.
  const solid = a.status !== "pending" && a.status !== "suspended";

  return (
    <>
      {p.exists ? (
        <Section
          title="Thông tin nhận tiền"
          aside={
            <span data-payout-status>
              <StatusBadge hue={p.verified ? "green" : "amber"}>{p.verified ? "Đã duyệt" : "Chờ duyệt"}</StatusBadge>
            </span>
          }
          className="flex flex-col gap-4"
        >
          {!p.holderMatches && <Mismatch profile={p} name={a.fullName} />}
          <SharedBank profile={p} />
          <Facts profile={p} />
          {(edit || verify || reveal) && (
            <div className="flex flex-wrap justify-end gap-2 border-t pt-4 max-md:[&>*]:flex-1">
              {reveal && (
                <TabButton
                  onClick={() => {
                    setOpen("reveal");
                  }}
                >
                  <Eye /> Xem đầy đủ
                </TabButton>
              )}
              {edit && (
                <TabButton
                  onClick={() => {
                    setOpen("form");
                  }}
                >
                  <Pencil /> Sửa
                </TabButton>
              )}
              {verify && (
                <TabButton
                  solid={solid}
                  onClick={() => {
                    setOpen("verify");
                  }}
                >
                  <BadgeCheck /> Duyệt thông tin
                </TabButton>
              )}
            </div>
          )}
        </Section>
      ) : (
        <Card className="py-0">
          <EmptyBlock
            icon={WalletCards}
            title="Chưa có thông tin nhận tiền"
            text={
              edit
                ? "Nhập số CCCD và tài khoản ngân hàng, duyệt xong mới chi được tiền."
                : "Có thông tin và đã duyệt mới chi được tiền."
            }
            action={
              edit ? (
                <TabButton
                  solid={solid}
                  onClick={() => {
                    setOpen("form");
                  }}
                >
                  <WalletCards /> Nhập thông tin
                </TabButton>
              ) : undefined
            }
          />
        </Card>
      )}
      {open === "form" && <PayoutProfileForm detail={detail} onClose={close} />}
      {open === "verify" && <VerifyPopup detail={detail} onClose={close} />}
      {open === "reveal" && <RevealDialog id={a.id} name={a.fullName} onClose={close} />}
    </>
  );
}

function TabButton({
  solid = false,
  onClick,
  children,
}: {
  solid?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button variant={solid ? "default" : "outline"} size="lg" className="h-10 max-md:h-11" onClick={onClick}>
      {children}
    </Button>
  );
}

function Mismatch({ profile: p, name }: { profile: StaffPayoutProfile; name: string }) {
  return (
    <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
      <TriangleAlert />
      <AlertTitle>Tên chủ tài khoản khác tên CTV</AlertTitle>
      <AlertDescription className="break-words text-st-amber-fg">
        Chủ tài khoản {p.accountHolder}, CTV {name}.{" "}
        {!p.verified
          ? "Hỏi lại CTV trước khi duyệt, lúc duyệt phải ghi lý do."
          : p.approveNote === undefined
            ? "Đã được duyệt."
            : "Đã được duyệt kèm lý do."}
      </AlertDescription>
    </Alert>
  );
}

/** Tài khoản này hồ sơ khác cũng dùng: chỉ cảnh báo, vẫn duyệt được. */
function SharedBank({ profile: { sharedBank = [] } }: { profile: PayoutProfile }) {
  if (sharedBank.length === 0) return null;
  return (
    <Alert className="border-st-amber-line bg-st-amber-bg text-st-amber-fg">
      <TriangleAlert />
      <AlertTitle>Tài khoản này đang dùng ở hồ sơ khác</AlertTitle>
      <AlertDescription className="flex flex-wrap gap-x-3 text-st-amber-fg">
        {sharedBank.map((x) => (
          <Link
            key={x.affiliateId}
            to={`/ctv?ctv=${x.affiliateId}&the=nhan-tien`}
            target="_blank"
            className="font-semibold underline"
          >
            {x.affiliateCode ?? "Hồ sơ chưa có mã"}
          </Link>
        ))}
        <span className="w-full">
          Người nhà dùng chung thì vẫn duyệt được. Nghi một người mở nhiều hồ sơ thì hỏi lại.
        </span>
      </AlertDescription>
    </Alert>
  );
}

/** Trùng CCCD: link mở thẻ mới để không mất phần đang gõ. */
function DuplicateIdentity({ id, text }: { id: string; text: string }) {
  return (
    <PopupError>
      {text}{" "}
      {id !== "" && (
        <Link to={`/ctv?ctv=${id}`} target="_blank" className="font-semibold underline">
          Mở hồ sơ đó
        </Link>
      )}
    </PopupError>
  );
}

const tail = (last4: string) => (last4 === "" ? "Chưa có" : `•••• ${last4}`);

function Facts({ profile: p }: { profile: StaffPayoutProfile }) {
  const items = [
    { label: "Số CCCD", value: tail(p.idLast4) },
    { label: "Mã số thuế", value: tail(p.taxCodeLast4) },
    { label: "Cam kết thuế", value: p.taxCommitment ? "Có" : "Không" },
    { label: "Ngân hàng", value: p.bankName },
    { label: "Số tài khoản", value: tail(p.bankLast4) },
    { label: "Chủ tài khoản", value: p.accountHolder },
    ...(p.updatedAt === undefined ? [] : [{ label: "Sửa lần cuối", value: formatDate(p.updatedAt) }]),
    ...(p.verifiedAt === undefined ? [] : [{ label: "Ngày duyệt", value: formatDate(p.verifiedAt) }]),
    ...(p.verified && p.verifiedByName !== undefined ? [{ label: "Người duyệt", value: p.verifiedByName }] : []),
  ];
  return (
    <dl className="grid grid-cols-2 gap-x-4 gap-y-3 md:grid-cols-3">
      {items.map((x) => (
        <div key={x.label} className="min-w-0">
          <dt className="text-small text-foreground-mid">{x.label}</dt>
          <dd className="font-semibold break-words tabular-nums">{x.value}</dd>
        </div>
      ))}
      {p.verified && p.approveNote !== undefined && (
        <div className="col-span-full min-w-0">
          <dt className="text-small text-foreground-mid">Lý do duyệt</dt>
          <dd className="wrap-anywhere whitespace-pre-wrap">{p.approveNote}</dd>
        </div>
      )}
    </dl>
  );
}

function VerifyPopup({ detail, onClose }: { detail: AffiliateDetail; onClose: () => void }) {
  const { affiliate: a, profile: p } = detail;
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  // Duyệt đúng bản đang nhìn: ai sửa lúc hộp đang mở thì phải mở lại để so từ đầu.
  const [version] = useState(p.version);
  const leave = useLeaveGuard("Lý do duyệt");
  leave.setDirty(reason !== "");
  const act = useAct(
    (key, body: VerifyProfileRequest & { id: string }) => {
      const { id, ...data } = body;
      return unwrap(verifyAffiliatePayoutProfile({ path: { id }, body: data, headers: { "Idempotency-Key": key } }));
    },
    "Đã duyệt thông tin nhận tiền",
    "Chưa duyệt được thông tin nhận tiền",
    onClose,
  );
  const need = !p.holderMatches;
  const reasonError = need ? approveReasonError(reason) : undefined;
  const stale = p.version !== version && !act.busy;
  const same = duplicateIdentity(act.error);
  const error = stale ? "Thông tin vừa được sửa. Đóng hộp, xem lại bản mới rồi duyệt." : act.message;
  const close = () => {
    leave.guard(onClose);
  };
  return (
    <>
      <Popup
        icon={BadgeCheck}
        title="Duyệt thông tin nhận tiền"
        text="Duyệt xong, kỳ chi sau chuyển tiền vào tài khoản này"
        busy={act.busy}
        onClose={close}
      >
        <PopupBody className="gap-4">
          <div className="rounded-lg bg-muted px-3 py-2">
            <span className="font-semibold">{a.fullName}</span>
            <span className="text-foreground-mid tabular-nums"> · {a.code ?? "Chưa có mã"}</span>
          </div>
          {need && <Mismatch profile={p} name={a.fullName} />}
          <SharedBank profile={p} />
          <Facts profile={p} />
          {need && (
            <Note
              id="ctv-ly-do-duyet"
              label="Lý do *"
              placeholder="VD: tài khoản của mẹ, đã gọi hỏi CTV"
              help="Từ 10 đến 500 ký tự. Không ghi số giấy tờ, số tài khoản."
              disabled={act.busy}
              value={reason}
              error={tried || reasonError !== REASON_SHORT ? reasonError : undefined}
              onChange={setReason}
            />
          )}
          {!stale && same !== null ? (
            <DuplicateIdentity {...same} />
          ) : (
            error !== null && <PopupError>{error}</PopupError>
          )}
        </PopupBody>
        <PopupFooter
          confirm="Duyệt"
          icon={BadgeCheck}
          busy={act.busy}
          disabled={stale}
          onCancel={close}
          onConfirm={() => {
            setTried(true);
            if (reasonError !== undefined) return;
            void act.run({ id: a.id, version, ...(need ? { reason: reason.trim() } : {}) });
          }}
        />
      </Popup>
      {leave.ask}
    </>
  );
}
