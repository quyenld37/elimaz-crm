// Mục lục cài đặt (Task 726, kế hoạch bước 4 mục 4: khung cài đặt chung; chức năng từ SettingsToc cũ 41cddb47, H2–H4):
// Layout bọc quanh mọi màn cài đặt. Laptop (≥1024px): cột trái chia 5 nhóm (settingsGroups), mục đang mở tô màu, việc
// nền hỏng và tiến trình ngừng có số đỏ; Bộ component (trang kỹ thuật) ở đáy. Hẹp hơn: một ô chọn "Mục cài đặt" ở đầu
// màn, chọn là chuyển màn. Trang Tất cả cài đặt /cai-dat làm ở Task 735.
import { useNavigate } from "react-router";
import { Link } from "react-router";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { isCurrent, type Screen } from "../app/nav";
import { countLabel } from "./NavCount";
import { groupSettings } from "./settingsGroups";
import type { SystemAttention } from "./useSystemAttention";

const JOBS_PATH = "/he-thong/viec-nen";
const HEALTH_PATH = "/suc-khoe";
const TECH_LABEL = "Bộ component (kỹ thuật)";

/** Số đỏ hay chấm đỏ cạnh một mục; null khi không có gì cần xem. */
function flag(path: string, a: SystemAttention): string | null {
  if (path === JOBS_PATH && a.dead + a.inDoubt > 0) return countLabel(a.dead + a.inDoubt);
  if (path === HEALTH_PATH && a.down.length > 0) return "•";
  return null;
}

export function SettingsToc({
  items,
  pathname,
  attention,
}: {
  items: readonly Screen[];
  pathname: string;
  attention: SystemAttention;
}) {
  const navigate = useNavigate();
  const { sections, tech } = groupSettings(items);
  const current = items.find((s) => isCurrent(s, pathname, items));
  const link = (s: Screen, label = s.label) => {
    const f = flag(s.path, attention);
    return (
      <Link
        key={s.path}
        to={s.path}
        aria-current={s === current ? "page" : undefined}
        className="flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-sm text-foreground no-underline hover:bg-muted aria-[current=page]:bg-primary-soft aria-[current=page]:font-medium aria-[current=page]:text-primary"
      >
        <span className="min-w-0 flex-1 wrap-anywhere">{label}</span>
        {f !== null && (
          <Badge variant="destructive" aria-label={f === "•" ? "cần xem" : `${f} việc cần xem`}>
            {f}
          </Badge>
        )}
      </Link>
    );
  };
  return (
    <>
      <nav
        aria-label="Mục lục cài đặt"
        className="hidden w-60 shrink-0 flex-col gap-4 border-r p-3 lg:sticky lg:top-0 lg:flex lg:max-h-svh lg:overflow-y-auto"
      >
        {sections.map((sec) => (
          <div key={sec.group} role="group" aria-label={sec.group} className="flex flex-col gap-0.5">
            <p aria-hidden="true" className="px-2 pb-1 text-xs font-semibold text-muted-foreground">
              {sec.group}
            </p>
            {sec.items.map((s) => link(s))}
          </div>
        ))}
        {tech.map((s) => link(s, TECH_LABEL))}
      </nav>
      <div className="border-b px-4 py-2 lg:hidden">
        <Select
          value={current?.path ?? ""}
          onValueChange={(v) => {
            void navigate(v);
          }}
        >
          <SelectTrigger className="w-full" aria-label="Mục cài đặt">
            <SelectValue placeholder="Chọn mục cài đặt" />
          </SelectTrigger>
          <SelectContent>
            {sections.map((sec) => (
              <SelectGroup key={sec.group}>
                <SelectLabel>{sec.group}</SelectLabel>
                {sec.items.map((s) => (
                  <SelectItem key={s.path} value={s.path}>
                    {s.label}
                    {flag(s.path, attention) !== null && ` · cần xem`}
                  </SelectItem>
                ))}
              </SelectGroup>
            ))}
            {tech.map((s) => (
              <SelectItem key={s.path} value={s.path}>
                {TECH_LABEL}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  );
}
