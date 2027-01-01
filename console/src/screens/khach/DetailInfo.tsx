// Tab Thông tin của một khách: số giao dịch, thông tin, địa chỉ, tài khoản ngân hàng, ghi chú.
import { addressText } from "../../shared/address";
import { NewAreaLine } from "../../shared/NewAreaLine";
import { MapPin } from "lucide-react";
import type { Customer } from "../../api";
import { CustomerBar } from "../../shared/CustomerBar";
import { useQuery } from "@tanstack/react-query";
import { LockedItems, Money, Section, StatusBadge, displayPhone, formatCount, formatDate } from "../../shared/khung";
import { levelsQuery, loyaltyOf, loyaltySettingsQuery } from "../../shared/loyalty";
import { isMasked } from "../../shared/phone";
import { CustomerBank } from "./CustomerBank";
import { CustomerNotes } from "./CustomerNotes";

export const phonesOf = (c: Customer) => c.identities.filter((i) => i.kind === "phone").map((i) => i.value);

export function DetailInfo({ c }: { c: Customer }) {
  const s = c.stats;
  const phones = phonesOf(c);
  const loyalty = loyaltyOf(c, useQuery(levelsQuery).data?.items);
  const program = useQuery(loyaltySettingsQuery);
  // Địa chỉ mặc định đứng đầu.
  const addresses = [...c.addresses].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  return (
    <div className="grid gap-4 md:gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="flex min-w-0 flex-col gap-4 md:gap-6">
        <Section title="Lịch sử giao dịch" className="flex flex-col gap-4">
          <dl className="grid gap-4 sm:grid-cols-3">
            <div>
              <dt className="text-small font-semibold text-foreground-mid">Tổng tiền tích lũy</dt>
              <dd>
                <Money value={s.totalSpent} className="text-big font-bold tracking-tight" />
              </dd>
            </div>
            <div>
              <dt className="text-small font-semibold text-foreground-mid">Tổng số hóa đơn</dt>
              <dd className="font-semibold tabular-nums">{formatCount(s.deliveredCount)}</dd>
            </div>
            <div>
              <dt className="text-small font-semibold text-foreground-mid">Ngày mua cuối</dt>
              <dd className="font-semibold tabular-nums">
                {s.lastPurchaseAt === undefined ? "Chưa mua" : formatDate(s.lastPurchaseAt)}
              </dd>
            </div>
          </dl>
          <CustomerBar stats={s} />
          <dl className="grid gap-4 border-t pt-4 sm:grid-cols-3">
            <div>
              <dt className="text-small font-semibold text-foreground-mid">Điểm tích lũy</dt>
              <dd className="font-semibold tabular-nums">{formatCount(loyalty.points)} điểm</dd>
              {program.data?.enabled === false && <dd className="text-xs text-muted-foreground">Tích điểm đang tắt</dd>}
            </div>
            <div className="sm:col-span-2">
              <dt className="text-small font-semibold text-foreground-mid">Cấp độ</dt>
              <dd className="font-semibold">
                {loyalty.level === null ? (
                  <span className="font-normal text-foreground-mid">Chưa có, cần một đơn giao thành công</span>
                ) : (
                  loyalty.level.name
                )}
              </dd>
              {loyalty.spentToNextLevel !== null && loyalty.nextLevelName !== null && (
                <dd className="text-xs text-foreground-mid tabular-nums">
                  Còn <Money value={loyalty.spentToNextLevel} /> nữa lên {loyalty.nextLevelName}
                </dd>
              )}
            </div>
          </dl>
          <LockedItems items={["Tổng số ngày mua", "Tổng sản phẩm đã mua", "Ngày bắt đầu mua"]} />
        </Section>
        <Section title="Thông tin khách" className="flex flex-col gap-4">
          <dl className="grid gap-4 sm:grid-cols-2">
            <div>
              <dt className="text-small font-semibold text-foreground-mid">Số điện thoại</dt>
              <dd className="flex flex-col items-start">
                {phones.length === 0 && <span className="text-foreground-mid">Chưa có SĐT</span>}
                {phones.map((p) =>
                  isMasked(p) ? (
                    <span key={p} className="tabular-nums">
                      {displayPhone(p)}
                    </span>
                  ) : (
                    <a key={p} href={`tel:${p}`} className="text-primary-strong tabular-nums hover:underline">
                      {displayPhone(p)}
                    </a>
                  ),
                )}
              </dd>
            </div>
            <div>
              <dt className="text-small font-semibold text-foreground-mid">Ngày sinh</dt>
              <dd className="tabular-nums">
                {c.birthday === undefined ? (
                  <span className="text-foreground-mid">Chưa có</span>
                ) : (
                  formatDate(c.birthday)
                )}
              </dd>
            </div>
          </dl>
          <LockedItems items={["Email", "Loại", "Nhóm", "Mã thẻ", "Tên công ty", "Mã số thuế"]} />
        </Section>
        <Section title="Địa chỉ" className="flex flex-col gap-3">
          {addresses.length === 0 && <p className="text-muted-foreground">Chưa có địa chỉ.</p>}
          {addresses.map(({ id, address: a, isDefault }) => (
            <div key={id} className="flex gap-2">
              <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
              <div className="min-w-0 flex-1 break-words">
                <div>{addressText(a)}</div>
                <NewAreaLine address={a} />
                <div className="text-xs text-muted-foreground tabular-nums">
                  {[a.name, displayPhone(a.phone)].filter((x) => x !== "").join(" · ")}
                </div>
              </div>
              {isDefault && (
                <StatusBadge hue="gray" className="shrink-0">
                  Mặc định
                </StatusBadge>
              )}
            </div>
          ))}
        </Section>
        <CustomerBank c={c} />
        <Section title="Nhãn và tệp">
          <LockedItems items={["Nhãn", "Upload"]} />
        </Section>
      </div>
      <div className="min-w-0">
        <CustomerNotes c={c} />
      </div>
    </div>
  );
}
