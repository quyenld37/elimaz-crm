import type { ReactNode } from "react";
import { Stack, Card as UiCard } from "../../ui";
import "./ctv.css";

/** Khối có tiêu đề (thẻ trắng viền nhạt): mọi khối của màn CTV dùng chung một khuôn. */
export function Card({ title, actions, children }: { title: string; actions?: ReactNode; children: ReactNode }) {
  return (
    <UiCard as="section" aria-label={title}>
      <Stack gap="md">
        <div className="row-between">
          <h2>{title}</h2>
          {actions !== undefined && <div className="ctv-row">{actions}</div>}
        </div>
        {children}
      </Stack>
    </UiCard>
  );
}
