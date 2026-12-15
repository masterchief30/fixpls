"use client";

import { useCallback, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Item } from "@/lib/types";
import type { IssueGroup } from "./view-model";

function subscribePointer(callback: () => void) {
  const query = window.matchMedia("(pointer: fine)");
  query.addEventListener("change", callback);
  return () => query.removeEventListener("change", callback);
}

/** True for mouse/trackpad devices. Drag and drop is only offered there. */
export function useFinePointer() {
  return useSyncExternalStore(
    subscribePointer,
    () => window.matchMedia("(pointer: fine)").matches,
    () => true
  );
}

export interface DropTarget {
  groupId: string;
  /** Insertion index among the group's issues that aren't being dragged. */
  index: number;
}

export interface IssueDrag {
  enabled: boolean;
  draggingIds: string[] | null;
  drop: DropTarget | null;
  itemProps: (issueId: string) => {
    draggable: boolean;
    onDragStart: (event: React.DragEvent<HTMLElement>) => void;
    onDragEnd: () => void;
  };
  zoneProps: (group: IssueGroup) => {
    onDragOver: (event: React.DragEvent<HTMLElement>) => void;
    onDragLeave: (event: React.DragEvent<HTMLElement>) => void;
    onDrop: (event: React.DragEvent<HTMLElement>) => void;
  };
  /** Issue the drop line sits above in `group`, "end" for after the last issue, or null. */
  indicator: (group: IssueGroup) => string | null;
}

function dropIndex(zone: HTMLElement, clientY: number, dragging: string[]) {
  const rows = Array.from(zone.querySelectorAll<HTMLElement>("[data-issue-id]")).filter(
    (el) => !dragging.includes(el.dataset.issueId ?? "")
  );
  const index = rows.findIndex((el) => {
    const rect = el.getBoundingClientRect();
    return clientY < rect.top + rect.height / 2;
  });
  return index === -1 ? rows.length : index;
}

function setCountImage(event: React.DragEvent, count: number) {
  const el = document.createElement("div");
  el.textContent = `${count} issues`;
  Object.assign(el.style, {
    position: "fixed",
    top: "-100px",
    left: "0",
    padding: "4px 10px",
    borderRadius: "6px",
    background: "#5e6ad2",
    color: "#fff",
    font: "500 12px var(--font-inter), system-ui, sans-serif",
  });
  document.body.appendChild(el);
  event.dataTransfer.setDragImage(el, 14, 14);
  window.setTimeout(() => el.remove(), 0);
}

export function useIssueDrag({
  selectedIds,
  orderedIds,
  onMove,
}: {
  selectedIds: Set<string>;
  /** Issue ids in on-screen order, so a multi-issue drag keeps their relative order. */
  orderedIds: string[];
  onMove: (ids: string[], group: IssueGroup, index: number) => void;
}): IssueDrag {
  const enabled = useFinePointer();
  const [draggingIds, setDraggingIds] = useState<string[] | null>(null);
  const [drop, setDrop] = useState<DropTarget | null>(null);
  const dragging = useRef<string[] | null>(null);

  const reset = useCallback(() => {
    dragging.current = null;
    setDraggingIds(null);
    setDrop(null);
  }, []);

  const itemProps = useCallback(
    (issueId: string) => ({
      draggable: enabled,
      onDragStart: (event: React.DragEvent<HTMLElement>) => {
        const ids = selectedIds.has(issueId) ? orderedIds.filter((id) => selectedIds.has(id)) : [issueId];
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", ids.join(","));
        if (ids.length > 1) setCountImage(event, ids.length);
        dragging.current = ids;
        // Re-rendering the source before the browser snapshots the drag image would fade the ghost.
        requestAnimationFrame(() => {
          if (dragging.current === ids) setDraggingIds(ids);
        });
      },
      onDragEnd: reset,
    }),
    [enabled, selectedIds, orderedIds, reset]
  );

  const zoneProps = useCallback(
    (group: IssueGroup) => ({
      onDragOver: (event: React.DragEvent<HTMLElement>) => {
        const ids = dragging.current;
        if (!ids) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        const index = dropIndex(event.currentTarget, event.clientY, ids);
        setDrop((previous) =>
          previous?.groupId === group.id && previous.index === index ? previous : { groupId: group.id, index }
        );
      },
      onDragLeave: (event: React.DragEvent<HTMLElement>) => {
        const next = event.relatedTarget as Node | null;
        if (next && event.currentTarget.contains(next)) return;
        setDrop((previous) => (previous?.groupId === group.id ? null : previous));
      },
      onDrop: (event: React.DragEvent<HTMLElement>) => {
        const ids = dragging.current;
        if (!ids) return;
        event.preventDefault();
        const index = dropIndex(event.currentTarget, event.clientY, ids);
        reset();
        onMove(ids, group, index);
      },
    }),
    [onMove, reset]
  );

  const indicator = useCallback(
    (group: IssueGroup) => {
      if (!drop || drop.groupId !== group.id || !draggingIds) return null;
      const rest = group.issues.filter((issue) => !draggingIds.includes(issue.id));
      return rest[drop.index]?.id ?? "end";
    },
    [drop, draggingIds]
  );

  return useMemo(
    () => ({ enabled, draggingIds, drop, itemProps, zoneProps, indicator }),
    [enabled, draggingIds, drop, itemProps, zoneProps, indicator]
  );
}

/** Touch long-press. Swallows the click that follows a press that fired. */
export function useLongPress(callback: () => void, delay = 450) {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);
  const origin = useRef<{ x: number; y: number } | null>(null);

  const clear = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    origin.current = null;
  };

  return {
    onPointerDown: (event: React.PointerEvent) => {
      if (event.pointerType !== "touch") return;
      fired.current = false;
      clear();
      origin.current = { x: event.clientX, y: event.clientY };
      timer.current = window.setTimeout(() => {
        fired.current = true;
        timer.current = null;
        navigator.vibrate?.(10);
        callback();
      }, delay);
    },
    onPointerMove: (event: React.PointerEvent) => {
      const start = origin.current;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 8) clear();
    },
    onPointerUp: clear,
    onPointerCancel: clear,
    onContextMenu: (event: React.MouseEvent) => {
      if (fired.current || timer.current !== null) event.preventDefault();
    },
    onClickCapture: (event: React.MouseEvent) => {
      if (!fired.current) return;
      fired.current = false;
      event.stopPropagation();
      event.preventDefault();
    },
  };
}

/** Everything a list row or board card needs to react to focus, selection and dragging. */
export interface IssueInteraction {
  focusedId: string | null;
  selectedIds: Set<string>;
  selectionActive: boolean;
  onFocus: (id: string) => void;
  onClick: (issue: Item, event: React.MouseEvent) => void;
  onToggleSelect: (issue: Item, range: boolean) => void;
  drag: IssueDrag;
}

/** Scroll request for keyboard focus moves; mouse focus never scrolls. */
export interface ScrollTarget {
  id: string;
  token: number;
}
