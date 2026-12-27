"use client";

import { GeneralSettings } from "./general-settings";
import { cn } from "@/lib/utils";
import { ApiTokens } from "./api-tokens";
import { NotificationPreferences } from "./notification-preferences";
import { PageHeader } from "./planning-ui";

/** Your own settings. What a whole workspace shares is under Workspace settings in the sidebar. */
export const SETTINGS_TABS = [
  { value: "general", label: "General" },
  { value: "notifications", label: "Notifications" },
  { value: "api", label: "API & agents" },
] as const;

export type SettingsTab = (typeof SETTINGS_TABS)[number]["value"];

/** The tab in the URL: ?settings, ?settings=api. Null when settings aren't open. */
export function settingsTabFrom(params: { get: (key: string) => string | null }): SettingsTab | null {
  const value = params.get("settings");
  if (value === null) return null;
  return SETTINGS_TABS.find((tab) => tab.value === value)?.value ?? "general";
}

export function SettingsPage({
  tab,
  onTab,
  onOpenSidebar,
}: {
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  onOpenSidebar: () => void;
}) {
  return (
    <>
      <PageHeader crumbs={[{ label: "Personal settings" }]} onOpenSidebar={onOpenSidebar}>
        <nav aria-label="Settings" className="flex items-center gap-1">
          {SETTINGS_TABS.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => onTab(value)}
              aria-current={value === tab ? "page" : undefined}
              className={cn(
                "h-7 whitespace-nowrap rounded-md px-1.5 sm:px-2.5 text-[12.5px] font-medium",
                value === tab ? "bg-fg-strong/[0.07] text-fg-strong" : "text-fg-muted hover:bg-fg-strong/[0.04] hover:text-fg"
              )}
            >
              {label}
            </button>
          ))}
        </nav>
      </PageHeader>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[680px] px-4 py-8 sm:px-6">
          {tab === "general" && <GeneralSettings />}
          {tab === "api" && <ApiTokens />}
          {tab === "notifications" && <NotificationPreferences />}
        </div>
      </div>
    </>
  );
}
