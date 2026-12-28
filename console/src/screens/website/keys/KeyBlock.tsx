// Mục Khóa kết nối (docs/plan/website.md, việc 7): khóa để website gọi CRM. Khóa đầy đủ chỉ hiện một lần lúc tạo
// (NewKeyDialog); danh sách chỉ có đoạn đầu.
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { KeyRound, Plus, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { listServiceKeys, revokeServiceKey, type RevokeServiceKeyRequest, type ServiceKey } from "../../../api";
import { errorMessage, unwrap } from "../../../app/errors";
import { useWriteAction } from "../../../app/idempotency";
import { queryKey } from "../../../app/queryClient";
import { Button } from "@/components/ui/button";
import {
  EmptyBlock,
  ErrorBlock,
  LoadingLines,
  LockedItems,
  Popup,
  PopupBody,
  PopupError,
  PopupFooter,
  Section,
  StatusBadge,
  formatDateTime,
  isConflict,
} from "../../../shared/khung";
import { websitesKey } from "../../../shared/websites";
import type { BlockProps } from "../WebsiteShell";
import { NewKeyDialog } from "./NewKeyDialog";
import { permNames, prefixText, sortKeys, usedRecently } from "./serviceKeyRules";

const keysKey = (siteId: string) => queryKey("identity.service_keys", siteId);

export function KeyBlock({ site }: BlockProps) {
  const qc = useQueryClient();
  const keys = useQuery({
    queryKey: keysKey(site.id),
    queryFn: () => unwrap(listServiceKeys({ query: { websiteId: site.id } })),
  });
  const [creating, setCreating] = useState(false);
  const [revoking, setRevoking] = useState<ServiceKey | null>(null);
  if (keys.data === undefined)
    return keys.isError ? (
      <ErrorBlock error={keys.error} what="khóa kết nối" onRetry={() => void keys.refetch()} />
    ) : (
      <LoadingLines n={5} />
    );
  // Dấu chấm "website đang kết nối" ở danh sách website tính theo khóa.
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: keysKey(site.id) });
    void qc.invalidateQueries({ queryKey: websitesKey });
  };
  const create = (
    <Button
      className="h-10 px-4 max-md:h-11"
      onClick={() => {
        setCreating(true);
      }}
    >
      <Plus /> Tạo khóa
    </Button>
  );
  return (
    <>
      <Section title="Khóa kết nối" aside={keys.data.length > 0 ? create : undefined} className="flex flex-col gap-4">
        {keys.data.length === 0 ? (
          <EmptyBlock
            icon={KeyRound}
            title="Chưa có khóa nào"
            text="Website cần một khóa để lấy dữ liệu và gửi đơn về CRM."
            action={create}
          />
        ) : (
          <ul className="divide-y">
            {sortKeys(keys.data).map((k) => (
              <KeyRow
                key={k.id}
                item={k}
                onRevoke={() => {
                  setRevoking(k);
                }}
              />
            ))}
          </ul>
        )}
        <LockedItems items={["Giới hạn theo địa chỉ máy"]} />
      </Section>
      {creating && (
        <NewKeyDialog
          siteId={site.id}
          onDone={refresh}
          onClose={() => {
            setCreating(false);
          }}
        />
      )}
      {revoking !== null && (
        <RevokePopup
          item={revoking}
          onDone={refresh}
          onClose={() => {
            setRevoking(null);
          }}
        />
      )}
    </>
  );
}

function KeyRow({ item: k, onRevoke }: { item: ServiceKey; onRevoke: () => void }) {
  const off = k.revokedAt !== undefined;
  return (
    <li className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0 grow basis-64">
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-medium break-words">{k.name}</span>
          <StatusBadge hue={off ? "gray" : "green"}>{off ? "Đã thu hồi" : "Đang dùng được"}</StatusBadge>
        </p>
        <p className="font-mono text-xs break-all text-muted-foreground">{prefixText(k)}</p>
        <p className="text-small text-foreground-mid">{permNames(k.permissions).join(", ")}</p>
        {k.allowedCidrs.length > 0 && (
          <p className="text-small text-foreground-mid">Chỉ dùng từ: {k.allowedCidrs.join(", ")}</p>
        )}
      </div>
      <div className="text-small text-muted-foreground md:w-56">
        <p>Tạo {formatDateTime(k.createdAt)}</p>
        <p>{k.lastUsedAt === undefined ? "Chưa dùng lần nào" : `Dùng lần cuối ${formatDateTime(k.lastUsedAt)}`}</p>
        {k.revokedAt !== undefined && <p>Thu hồi {formatDateTime(k.revokedAt)}</p>}
      </div>
      <div className="ml-auto md:w-24 md:text-right">
        {!off && (
          <Button
            variant="outline"
            className="h-9 text-destructive max-md:h-11"
            aria-label={`Thu hồi ${k.name}`}
            onClick={onRevoke}
          >
            Thu hồi
          </Button>
        )}
      </div>
    </li>
  );
}

function RevokePopup({ item: k, onDone, onClose }: { item: ServiceKey; onDone: () => void; onClose: () => void }) {
  const [openedAt] = useState(() => Date.now());
  const revoke = useWriteAction((key, { id, ...body }: RevokeServiceKeyRequest & { id: string }) =>
    unwrap(revokeServiceKey({ path: { id }, body, headers: { "Idempotency-Key": key } })),
  );
  const submit = async () => {
    const r = await revoke.run({ id: k.id, version: k.version });
    // Lỗi cũng đọc lại: có thể người khác vừa thu hồi khóa này.
    onDone();
    if (!r.ok) return;
    toast.success(`Đã thu hồi khóa ${k.name}`);
    onClose();
  };
  return (
    <Popup
      icon={KeyRound}
      tone="danger"
      title="Thu hồi khóa này?"
      text={`Nơi đang dùng khóa "${k.name}" mất kết nối ngay. Không khôi phục được, muốn dùng tiếp phải tạo khóa mới.`}
      busy={revoke.pending}
      onClose={onClose}
    >
      {(usedRecently(k, openedAt) || revoke.error !== null) && (
        <PopupBody>
          {usedRecently(k, openedAt) && k.lastUsedAt !== undefined && (
            <p className="flex items-start gap-2 rounded-lg bg-st-amber-bg px-3 py-2 text-sm text-st-amber-fg">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
              Website đang dùng khóa này, lần cuối {formatDateTime(k.lastUsedAt)}. Thu hồi là website không lấy được dữ
              liệu, không gửi được đơn.
            </p>
          )}
          {revoke.error !== null && (
            <PopupError>
              {isConflict(revoke.error)
                ? "Khóa này vừa đổi ở chỗ khác. Đóng hộp này rồi xem lại danh sách."
                : errorMessage(revoke.error)}
            </PopupError>
          )}
        </PopupBody>
      )}
      <PopupFooter
        confirm="Thu hồi khóa"
        danger
        busy={revoke.pending}
        onCancel={onClose}
        onConfirm={() => void submit()}
      />
    </Popup>
  );
}
