"use client";

import { useEffect, useState, type ReactNode } from "react";
import { Paperclip } from "lucide-react";
import { createClient, usingDemoData } from "@/lib/supabase/client";

const demoUrls = new Map<string, Promise<string | null>>();

/** Demo mode has no file server, so attachments resolve to blob URLs from the browser's demo store. */
function resolveDemoAttachment(id: string) {
  let promise = demoUrls.get(id);
  if (!promise) {
    promise = (async () => {
      const supabase = createClient();
      const { data: row } = await supabase.from("attachments").select("path").eq("id", id).maybeSingle();
      if (!row) return null;
      const { data } = await supabase.storage.from("attachments").createSignedUrl((row as { path: string }).path, 3600);
      if (!data?.signedUrl) return null;
      const blob = await (await fetch(data.signedUrl)).blob();
      return URL.createObjectURL(blob);
    })().catch(() => null);
    demoUrls.set(id, promise);
  }
  return promise;
}

function useAttachmentUrl(id: string, url: string) {
  const [demo] = useState(usingDemoData);
  const [resolved, setResolved] = useState<string | null>(null);
  useEffect(() => {
    if (!demo) return;
    let live = true;
    void resolveDemoAttachment(id).then((value) => {
      if (live) setResolved(value);
    });
    return () => {
      live = false;
    };
  }, [demo, id]);
  return demo ? resolved : url;
}

export function AttachmentImage({ id, url, alt }: { id: string; url: string; alt: string }) {
  const src = useAttachmentUrl(id, url);
  if (!src) {
    return (
      <span className="my-1 inline-flex h-20 w-48 items-center justify-center rounded-md border border-line bg-panel px-3 text-[12px] text-fg-subtle">
        {alt || "Image"}
      </span>
    );
  }
  return (
    <a href={src} target="_blank" rel="noreferrer noopener" className="my-1 inline-block max-w-full" title="Open full size">
      {/* eslint-disable-next-line @next/next/no-img-element -- served through a short-lived signed URL */}
      <img src={src} alt={alt} loading="lazy" className="max-h-[480px] max-w-full rounded-md border border-line" />
    </a>
  );
}

export function AttachmentLink({ id, url, children }: { id: string; url: string; children: ReactNode }) {
  const href = useAttachmentUrl(id, url);
  return (
    <a
      href={href ?? url}
      target="_blank"
      rel="noreferrer noopener"
      className="mx-px inline-flex max-w-full items-baseline gap-1 rounded-[5px] bg-fg-strong/[0.06] px-1.5 align-baseline text-[0.93em] text-fg-strong no-underline hover:bg-fg-strong/[0.1]"
    >
      <Paperclip className="size-3 shrink-0 translate-y-[1px] self-center text-fg-muted" />
      <span className="truncate">{children}</span>
    </a>
  );
}
