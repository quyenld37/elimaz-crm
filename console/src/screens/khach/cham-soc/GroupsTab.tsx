// Nhóm khách (việc 6): điều kiện viết thành câu, máy tự gắn, tự gỡ. Tặng mã (việc 7) mở từ dòng nhóm.
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";
import { Gift, Pencil, Plus, UsersRound } from "lucide-react";
import { toast } from "sonner";
import { useWriteAction } from "../../../app/idempotency";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { EmptyBlock, ListPending, LockedItems, failToast, formatCount, usePerms } from "../../../shared/khung";
import type { CareGroup } from "../../../api";
import { careKey, listCareGroups, saveCareGroup } from "./careApi";
import { GiftPopup } from "./GiftPopup";
import { GroupPopup } from "./GroupPopup";
import { conditionText, discountText } from "./groupRules";
import { useCareReload } from "./useCare";

const share = (bp: number) => `${(bp / 100).toLocaleString("vi-VN", { maximumFractionDigits: 1 })}%`;

export function GroupsTab({ manage }: { manage: boolean }) {
  const { can } = usePerms();
  const reload = useCareReload();
  const q = useQuery({ queryKey: careKey("groups"), queryFn: listCareGroups });
  const [open, setOpen] = useState<{ what: "edit" | "gift"; g: CareGroup } | "new" | null>(null);
  const save = useWriteAction(saveCareGroup);
  if (q.data === undefined) return <ListPending list={q} what="nhóm khách" />;
  const groups = q.data.items;
  const close = () => {
    setOpen(null);
  };
  const turn = async (g: CareGroup, enabled: boolean) => {
    const r = await save.run({
      edit: { id: g.id, version: g.version },
      name: g.name,
      conditions: g.conditions,
      discount: g.discount,
      enabled,
    });
    if (r.ok) toast.success(`${enabled ? "Đã bật" : "Đã tắt"} nhóm ${g.name}`);
    else failToast(`Chưa đổi được nhóm ${g.name}`, r.error);
    void reload();
  };
  const add = manage && (
    <Button
      variant="outline"
      className="h-9 max-md:h-11"
      onClick={() => {
        setOpen("new");
      }}
    >
      <Plus /> Thêm nhóm
    </Button>
  );
  return (
    <div className="min-h-0 flex-1 md:overflow-y-auto">
      {groups.length === 0 ? (
        <EmptyBlock icon={UsersRound} title="Chưa có nhóm khách nào" action={add} />
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b p-4">
            <p className="text-small text-foreground-mid">
              Khách đủ điều kiện thì máy tự gắn vào nhóm, hết điều kiện thì tự gỡ. Một khách vào được nhiều nhóm.
            </p>
            {add}
          </div>
          <ul className="divide-y">
            {groups.map((g) => (
              <li key={g.id} className="flex items-start gap-4 p-4 max-md:flex-wrap">
                <Switch
                  className="mt-0.5"
                  aria-label={`Bật nhóm ${g.name}`}
                  checked={g.enabled}
                  disabled={!manage || save.pending}
                  onCheckedChange={(on) => void turn(g, on)}
                />
                <div className="flex min-w-0 flex-1 flex-col gap-1">
                  <span className="font-semibold">{g.name}</span>
                  <span>{conditionText(g.conditions)}</span>
                  <span className="text-small text-foreground-mid tabular-nums">
                    {g.enabled ? (
                      <>
                        {can("customer.read") ? (
                          <Link
                            to={`/khach?nhom=${g.id}`}
                            className="font-semibold text-primary-strong hover:underline"
                          >
                            {formatCount(g.customerCount)} khách
                          </Link>
                        ) : (
                          `${formatCount(g.customerCount)} khách`
                        )}{" "}
                        · {share(g.revenueBp)} doanh số
                      </>
                    ) : (
                      `Bật thì có ${formatCount(g.customerCount)} khách`
                    )}
                    {g.noGift !== true && ` · Tặng mã giảm ${discountText(g.discount)}`}
                  </span>
                </div>
                <div className="flex shrink-0 gap-2 max-md:w-full max-md:[&>*]:flex-1">
                  {g.enabled && g.noGift !== true && can("promotion.manage") && (
                    <Button
                      variant="secondary"
                      className="max-md:h-11"
                      disabled={g.customerCount === 0}
                      onClick={() => {
                        setOpen({ what: "gift", g });
                      }}
                    >
                      <Gift /> Tặng mã
                    </Button>
                  )}
                  {manage && (
                    <Button
                      variant="outline"
                      className="max-md:h-11"
                      aria-label={`Sửa nhóm ${g.name}`}
                      onClick={() => {
                        setOpen({ what: "edit", g });
                      }}
                    >
                      <Pencil /> Sửa
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="border-t p-4">
        <LockedItems items={["Điều kiện theo size, màu", "Điều kiện theo món đã mua", "Gửi mã tự động"]} />
      </div>
      {open === "new" && <GroupPopup onClose={close} />}
      {open !== null && open !== "new" && open.what === "edit" && <GroupPopup g={open.g} onClose={close} />}
      {open !== null && open !== "new" && open.what === "gift" && <GiftPopup g={open.g} onClose={close} />}
    </div>
  );
}
