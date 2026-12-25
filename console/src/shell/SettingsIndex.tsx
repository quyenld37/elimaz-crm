// Trang Tất cả cài đặt (/cai-dat) và nút quay về nó. Mục và quyền: settingsGroups.ts.
import { Link } from "react-router";
import { ChevronLeft, ChevronRight, Lock, Settings } from "lucide-react";
import type { Grant } from "../api";
import { SETTINGS_PATH } from "../app/menu";
import type { Screen } from "../app/nav";
import { Button } from "@/components/ui/button";
import { EmptyBlock, PageHeader, Section, TEXT_LATER } from "../shared/khung";
import { groupSettings } from "./settingsGroups";

const ROW = "flex min-h-13 items-center justify-between gap-3 rounded-lg px-2 py-1.5";

export function SettingsIndex({ screens, grants }: { screens: readonly Screen[]; grants: readonly Grant[] }) {
  const sections = groupSettings(screens, grants);
  if (sections.length === 0) {
    return <EmptyBlock icon={Settings} title="Tài khoản này không có cài đặt nào" />;
  }
  return (
    <div className="flex flex-col gap-4 p-4 md:px-6 md:pt-5">
      <PageHeader title="Cài đặt" sub={TEXT_LATER} />
      <div className="columns-1 gap-4 md:columns-2 xl:columns-3">
        {sections.map((s) => (
          <Section key={s.title} title={s.title} className="px-2 py-2" outer="mb-4 break-inside-avoid">
            <ul>
              {s.items.map((i) => (
                <li key={i.label}>
                  {i.path === undefined ? (
                    <span aria-disabled="true" className={`${ROW} text-muted-foreground`}>
                      <span className="min-w-0">
                        <span className="block text-sm">{i.label}</span>
                        <span className="block text-small">{i.desc}</span>
                      </span>
                      <Lock aria-label="Đang khóa" className="size-3.5 shrink-0" />
                    </span>
                  ) : (
                    <Link to={i.path} className={`${ROW} hover:bg-muted`}>
                      <span className="min-w-0">
                        <span className="block text-sm font-semibold">{i.label}</span>
                        <span className="block text-small text-muted-foreground">{i.desc}</span>
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        ))}
      </div>
    </div>
  );
}

export function BackToSettings() {
  return (
    <div className="px-2 pt-2 md:px-4">
      <Button asChild variant="ghost" size="sm">
        <Link to={SETTINGS_PATH}>
          <ChevronLeft /> Cài đặt
        </Link>
      </Button>
    </div>
  );
}
