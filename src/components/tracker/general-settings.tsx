"use client";

import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";
import { SettingsHeading } from "./settings-heading";

const subscribe = () => () => {};

function Preview({ dark }: { dark: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute inset-0 flex items-stretch gap-2 p-2 sm:p-3 ${dark ? "bg-[#111216] text-white" : "bg-[#f3f4f7] text-black"}`}
    >
      <span className="w-1/4 space-y-2 pt-1">
        <span className="block size-2 rounded-sm bg-[#6975da]" />
        <span className="block h-1 rounded bg-current opacity-25" />
        <span className="block h-1 w-2/3 rounded bg-current opacity-15" />
      </span>
      <span className={`flex flex-1 flex-col justify-evenly rounded border border-current/10 px-2 ${dark ? "bg-[#1c1d22]" : "bg-white"}`}>
        {[70, 95, 55].map((width) => (
          <span key={width} className="flex items-center gap-1.5">
            <span className="size-1.5 shrink-0 rounded-full border border-current/40" />
            <span className="h-1 rounded bg-current opacity-25" style={{ width: width + "%" }} />
          </span>
        ))}
      </span>
    </span>
  );
}

export function GeneralSettings() {
  const { theme, setTheme } = useTheme();
  // The saved preference is only available in the browser.
  const mounted = useSyncExternalStore(subscribe, () => true, () => false);

  return (
    <>
      <SettingsHeading title="General">Personal settings for this browser.</SettingsHeading>
      <fieldset>
        <legend className="text-sm font-medium text-fg-strong">Theme</legend>
        <p className="mt-1 text-[13px] text-fg-muted">System follows your device’s light or dark appearance.</p>
        <div className="mt-4 grid grid-cols-3 gap-2 sm:gap-4">
          {(["light", "dark", "system"] as const).map((value) => (
            <label key={value} className="cursor-pointer">
              <input
                type="radio"
                name="theme"
                value={value}
                checked={mounted && theme === value}
                onChange={() => setTheme(value)}
                className="peer sr-only"
              />
              <span className="relative block h-20 overflow-hidden rounded-lg border border-line-strong peer-checked:border-brand peer-checked:ring-1 peer-checked:ring-brand peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4 peer-focus-visible:outline-brand hover:border-brand sm:h-24">
                <Preview dark={value === "dark"} />
                {value === "system" && (
                  <span className="absolute inset-0 [clip-path:inset(0_0_0_50%)]">
                    <Preview dark />
                  </span>
                )}
              </span>
              <span className="mt-2 flex items-center gap-2 text-[13px] font-medium text-fg capitalize before:size-3 before:rounded-full before:border before:border-line-strong peer-checked:before:border-[4px] peer-checked:before:border-brand">
                {value}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}
