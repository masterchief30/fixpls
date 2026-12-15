"use client";

import { useCallback, useSyncExternalStore } from "react";

const cache = new Map<string, { raw: string | null; value: unknown }>();
const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = () => listener();
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

function read<T>(key: string, fallback: T, normalize: (raw: unknown) => T): T {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(key);
  } catch {
    return fallback;
  }
  const cached = cache.get(key);
  if (cached && cached.raw === raw) return cached.value as T;
  let value = fallback;
  if (raw) {
    try {
      value = normalize(JSON.parse(raw));
    } catch {
      value = fallback;
    }
  }
  cache.set(key, { raw, value });
  return value;
}

/**
 * localStorage-backed state that renders `fallback` on the server and during hydration.
 * `fallback` and `normalize` must be referentially stable.
 */
export function useStoredState<T>(key: string, fallback: T, normalize: (raw: unknown) => T) {
  const value = useSyncExternalStore(
    subscribe,
    () => read(key, fallback, normalize),
    () => fallback
  );

  const setValue = useCallback(
    (next: T | ((previous: T) => T)) => {
      const previous = read(key, fallback, normalize);
      const resolved = typeof next === "function" ? (next as (p: T) => T)(previous) : next;
      try {
        localStorage.setItem(key, JSON.stringify(resolved));
      } catch {
        // Storage full or unavailable; keep the in-memory value.
        cache.set(key, { raw: JSON.stringify(resolved), value: resolved });
      }
      listeners.forEach((listener) => listener());
    },
    [key, fallback, normalize]
  );

  return [value, setValue] as const;
}
