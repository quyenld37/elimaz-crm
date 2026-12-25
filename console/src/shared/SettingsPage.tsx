// Khung một màn Cài đặt: chờ biết quyền rồi mới vẽ các khối, để khối thiếu quyền không nháy lên.
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { LoadingLines, PageHeader, usePerms } from "./khung";

export function SettingsPage(props: {
  title: string;
  className?: string;
  children: (can: (p: string) => boolean) => ReactNode;
}) {
  const { can, loaded } = usePerms();
  return (
    <div className={cn("flex flex-col gap-4 p-4 md:gap-6 md:px-6 md:pt-5", props.className)}>
      {loaded ? (
        <>
          <PageHeader title={props.title} />
          {props.children(can)}
        </>
      ) : (
        <LoadingLines />
      )}
    </div>
  );
}
