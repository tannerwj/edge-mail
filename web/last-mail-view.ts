import { useEffect } from "react";
import * as z from "zod/mini";
import type { Workspace } from "./api";
import { attachmentRoute, destination, type MailView } from "./navigation";

const folders = [
  "inbox",
  "unread",
  "starred",
  "drafts",
  "sent",
  "scheduled",
  "outbox",
  "snoozed",
  "follow-ups",
  "archive",
  "spam",
  "trash",
] as const;
const savedView = z.object({
  box: z.optional(z.string()),
  domain: z.optional(z.string()),
  q: z.optional(z.string().check(z.maxLength(1024))),
  folder: z.optional(z.enum(folders)),
  view: z.optional(z.enum(["unified", "attachments"])),
});
const key = (email: string) => "edge-mail-last-view:" + email;
function accessible(view: MailView, space: Workspace) {
  const boxes = space.mailboxes.filter(
    (b) => (!view.box || b.id === view.box) && (!view.domain || b.domain_id === view.domain),
  );
  return ["drafts", "scheduled", "outbox"].includes(view.folder ?? "")
    ? boxes.some((b) => b.can_edit)
    : boxes.length > 0;
}
export function lastMailLink(email: string, space: Workspace) {
  try {
    const parsed = savedView.safeParse(JSON.parse(localStorage.getItem(key(email)) ?? "null"));
    if (parsed.success && accessible(parsed.data, space)) {
      const view = parsed.data;
      if (view.view === "attachments") return { to: attachmentRoute };
      return destination({ ...view, box: view.box ?? space.mailboxes[0].id });
    }
  } catch {
    /* Device storage may be unavailable. */
  }
  return undefined;
}
export function useRememberMailView(email: string, view: MailView, space: Workspace) {
  const { domain, folder, q } = view;
  const kind = view.view,
    box = kind === "unified" ? undefined : view.box;
  useEffect(() => {
    if (!box && kind !== "unified" && kind !== "attachments") return;
    const parsed = savedView.safeParse({ view: kind, box, domain, folder, q });
    if (!parsed.success || !accessible(parsed.data, space)) return;
    try {
      localStorage.setItem(key(email), JSON.stringify(parsed.data));
    } catch {
      /* Optional device preference. */
    }
  }, [email, kind, box, domain, folder, q, space]);
}
