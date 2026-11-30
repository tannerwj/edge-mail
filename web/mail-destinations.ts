import {
  Archive,
  Clock3,
  FilePenLine,
  Folder,
  Globe,
  Inbox,
  Layers,
  MailOpen,
  Paperclip,
  Send,
  ShieldAlert,
  Star,
  Timer,
  Trash2,
  ContactRound,
  Mail,
  type LucideIcon,
} from "lucide-react";
import type { Box, Workspace } from "./api";
import { attachmentRoute, destination, type MailView } from "./navigation";
const folders = [
  ["Inbox", Inbox],
  ["Unread", MailOpen],
  ["Starred", Star],
  ["Drafts", FilePenLine],
  ["Sent", Send],
  ["Scheduled", Timer],
  ["Outbox", Folder],
  ["Snoozed", Clock3],
  ["Follow-ups", Clock3],
  ["Archive", Archive],
  ["Spam", ShieldAlert],
  ["Trash", Trash2],
] as const;

export type MailDestination = {
  id: string;
  label: string;
  icon: LucideIcon;
  href: ReturnType<typeof destination>;
  selected?: boolean;
  detail?: string;
  aliases?: string[];
  unread?: number;
};
export function workspaceLinks(space: Workspace, view: MailView): MailDestination[] {
  if (!space.mailboxes.length) return [];
  const items = [
    ["", "All inboxes", Layers],
    ["drafts", "All drafts", FilePenLine],
    ["scheduled", "All scheduled", Timer],
    ["sent", "All sent", Send],
  ] as const;
  const groups = items
    .filter(
      ([folder]) => !folder || folder === "sent" || space.mailboxes.some((box) => box.can_edit),
    )
    .map(([folder, label, icon]) => ({
      id: "workspace:" + folder,
      label,
      icon,
      href: { to: folder ? "/inboxes/" + folder : "/inboxes", search: {} },
      selected:
        view.view === "unified" && !view.domain && !view.q && (view.folder || "") === folder,
    }));
  return [
    ...groups,
    {
      id: "workspace:attachments",
      label: "Attachments",
      icon: Paperclip,
      href: { to: attachmentRoute, search: {} },
      selected: view.view === "attachments",
    },
  ];
}
export function domainLinks(space: Workspace, view: MailView): MailDestination[] {
  const domains = new Map<string, MailDestination>();
  for (const box of space.mailboxes) {
    const domain = box.domain_id;
    const unread = (domains.get(domain)?.unread ?? 0) + (box.unread ?? 0);
    domains.set(domain, {
      id: "domain:" + domain,
      label: box.address.split("@")[1],
      icon: Globe,
      href: { to: "/domains/$domain/inbox", params: { domain }, search: {} },
      selected: view.domain === domain,
      unread,
    });
  }
  return [...domains.values()];
}
export function mailboxLinks(space: Workspace, view: MailView, folder?: string): MailDestination[] {
  return space.mailboxes
    .filter((box) => !folder || folder === "sent" || box.can_edit)
    .map((box) => ({
      id: "box:" + box.id,
      label: box.display_name,
      detail: box.address,
      aliases: box.aliases,
      unread: box.unread,
      icon: Mail,
      href: destination({ box: box.id, folder }),
      selected: view.box === box.id && !view.view,
    }));
}
export function folderLinks(box: Box, view: MailView): MailDestination[] {
  return [...folders, ["Addresses", ContactRound] as const].flatMap(([label, icon]) => {
    const folder = label.toLowerCase();
    if (!box.can_edit && ["drafts", "scheduled", "outbox"].includes(folder)) return [];
    return [
      {
        id: "folder:" + box.id + ":" + folder,
        label,
        icon,
        href: destination({ box: box.id, folder }),
        selected: !view.view && !view.q && folder === (view.folder || "inbox"),
      },
    ];
  });
}
