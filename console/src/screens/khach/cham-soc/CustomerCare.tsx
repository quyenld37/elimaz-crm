// Tab Lịch sử chăm sóc trong hồ sơ khách: Không liên hệ, Không nhận quảng cáo, việc đang mở, các lần chăm sóc.
import { useState } from "react";
import { BellRing, Headset } from "lucide-react";
import { toast } from "sonner";
import type { Customer } from "../../../api";
import { useWriteAction } from "../../../app/idempotency";
import { useNow } from "../../../app/useNow";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { ListPending, PERM, StatusBadge, failToast, usePerms } from "../../../shared/khung";
import { phonesOf } from "../DetailInfo";
import { setCareFlags } from "./careApi";
import { KindBadge } from "./careParts";
import { dueText } from "./careRules";
import type { CareTask } from "../../../api";
import { HistoryTab } from "./HistoryTab";
import { useCareProfile, useCareReload } from "./useCare";
import { NEXT_OPEN } from "./nextApi";
import { WaitForm } from "./WaitForm";
import { LogPopup, WorkPopup } from "./WorkPopup";

/** Nhãn cạnh tên khách: SĐT sai, Không liên hệ. */
export function CareFlags({ customerId }: { customerId: string }) {
  const p = useCareProfile(customerId).data;
  return (
    <>
      {p?.wrongPhone === true && <StatusBadge hue="red">SĐT sai</StatusBadge>}
      {p?.doNotContact === true && <StatusBadge hue="gray">Không liên hệ</StatusBadge>}
    </>
  );
}

export function CustomerCare({ c }: { c: Customer }) {
  const q = useCareProfile(c.id);
  const reload = useCareReload();
  const now = useNow();
  const { can } = usePerms();
  const [open, setOpen] = useState<CareTask | "log" | "wait" | null>(null);
  const flags = useWriteAction(setCareFlags);
  const work = can("customer.care.work") && c.deletedAt === undefined;
  const p = q.data;
  const close = () => {
    setOpen(null);
  };
  if (p === undefined) return <ListPending list={q} what="chăm sóc của khách này" />;
  const set = async (patch: { doNotContact?: boolean; noAds?: boolean }, done: string) => {
    const r = await flags.run({ customerId: c.id, doNotContact: p.doNotContact, noAds: p.noAds, ...patch });
    if (r.ok) toast.success(done);
    else failToast("Chưa đổi được", r.error);
    void reload();
  };
  const phone = phonesOf(c)[0];
  const locked = !can(PERM.customerUpdate) || c.deletedAt !== undefined || flags.pending || q.isFetching;
  return (
    <div className="flex flex-col gap-4">
      <Card className="flex-row flex-wrap items-center gap-x-6 gap-y-3 p-4">
        <Label className="gap-2.5 max-md:min-h-9">
          <Switch
            checked={p.doNotContact}
            disabled={locked}
            onCheckedChange={(on) =>
              void set({ doNotContact: on }, on ? "Đã bật Không liên hệ" : "Đã tắt Không liên hệ")
            }
          />
          Không liên hệ
        </Label>
        <Label className="gap-2.5 max-md:min-h-9">
          <Switch
            checked={p.noAds || p.doNotContact}
            disabled={locked || p.doNotContact}
            onCheckedChange={(on) =>
              void set({ noAds: on }, on ? "Đã bật Không nhận quảng cáo" : "Đã tắt Không nhận quảng cáo")
            }
          />
          Không nhận quảng cáo
        </Label>
        {work && (
          <div className="ml-auto flex gap-2 max-md:w-full max-md:flex-col">
            {NEXT_OPEN && (
              <Button
                variant="outline"
                className="h-10 max-md:h-11"
                onClick={() => {
                  setOpen("wait");
                }}
              >
                <BellRing /> Báo khi có hàng
              </Button>
            )}
            <Button
              variant="outline"
              className="h-10 max-md:h-11"
              onClick={() => {
                setOpen("log");
              }}
            >
              <Headset /> Ghi chăm sóc
            </Button>
          </div>
        )}
      </Card>
      {p.openTasks.length > 0 && (
        <Card className="gap-0 py-0">
          <h3 className="border-b px-4 py-3 text-base font-semibold">Việc đang mở</h3>
          <ul className="divide-y">
            {p.openTasks.map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                <KindBadge kind={t.kind} />
                <span className="mr-auto tabular-nums">{dueText(t, now)}</span>
                {work && (
                  <Button
                    variant="secondary"
                    className="max-md:h-11"
                    onClick={() => {
                      setOpen(t);
                    }}
                  >
                    Làm
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
      <Card className="gap-0 py-0">
        <HistoryTab customerId={c.id} />
      </Card>
      {open === "log" && (
        <LogPopup
          c={{ id: c.id, code: c.code, name: c.fullName, ...(phone === undefined ? {} : { phone }) }}
          others={p.openTasks.length}
          quiet={p.doNotContact}
          onClose={close}
        />
      )}
      {open === "wait" && <WaitForm customer={{ id: c.id, name: c.fullName }} onClose={close} />}
      {open !== null && typeof open === "object" && <WorkPopup taskId={open.id} onNext={close} onClose={close} />}
    </div>
  );
}
