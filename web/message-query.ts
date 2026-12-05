import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, detailSchema, type Box } from "./api";

export function messageQuery(box: string, id: string) {
  return {
    queryKey: ["message", box, id],
    queryFn: async () => detailSchema.parse(await api("mailboxes/" + box + "/messages/" + id)),
  };
}

// Fetch a likely next read only after the selection settles. Read receipts belong to the reader.
export function useWarmMessage(box?: string, id?: string, delay = 350) {
  const client = useQueryClient();
  useEffect(() => {
    const network = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (!box || !id || !navigator.onLine || network?.saveData || document.hidden) return undefined;
    const timer = window.setTimeout(() => {
      if (!document.hidden)
        void client.prefetchQuery({ ...messageQuery(box, id), staleTime: 30000 });
    }, delay);
    return () => clearTimeout(timer);
  }, [client, box, id, delay]);
}

export function displaySubject(subject: string, threaded = true) {
  if (!threaded) return subject.trim() || "(No subject)";
  return (
    subject
      .trim()
      .replace(/^(?:(?:re|aw|sv):\s*)+/i, "")
      .trim() ||
    subject.trim() ||
    "(No subject)"
  );
}

export function useWarmNextMessage(
  rows: { id: string; mailbox_id?: string }[],
  selected?: string,
  mailbox?: Box,
) {
  const next = rows[rows.findIndex((row) => row.id === selected) + 1];
  useWarmMessage(next?.mailbox_id ?? mailbox?.id, next?.id);
}

export function useMessageIntent(box: string | undefined, id: string) {
  const [active, setActive] = useState(false);
  useWarmMessage(box, active ? id : undefined, 150);
  return {
    onMouseEnter: () => setActive(true),
    onMouseLeave: () => setActive(false),
    onFocus: () => setActive(true),
    onBlur: () => setActive(false),
  };
}
