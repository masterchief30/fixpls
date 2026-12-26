import type { ReactNode } from "react";

export function SettingsHeading({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="mb-5">
      <h1 className="text-[17px] font-semibold text-fg-strong">{title}</h1>
      <p className="mt-1 text-[13px] text-fg-muted">{children}</p>
    </div>
  );
}
