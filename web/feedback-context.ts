import type { MailView } from "./navigation";

let recentFailure: { time: number; description: string } | undefined;

export function recordRequestFailure(status?: number) {
  recentFailure = {
    time: Date.now(),
    description: status ? "HTTP " + status : "Connection failed",
  };
}

const screens = new Map(
  Object.entries({
    settings: "Settings",
    "domain-setup": "Domain setup",
    approvals: "Approvals",
    attention: "Needs attention",
    attachments: "Attachments",
    unified: "All inboxes",
  }),
);
const folders = new Map(
  Object.entries({
    drafts: "Drafts",
    sent: "Sent",
    scheduled: "Scheduled",
    outbox: "Outbox",
    unread: "Unread",
    starred: "Starred",
    snoozed: "Snoozed",
    "follow-ups": "Follow-ups",
    archive: "Archive",
    spam: "Spam",
    trash: "Trash",
    addresses: "Addresses",
  }),
);
const settings = new Map(
  Object.entries({
    personal: "Preferences",
    mailboxes: "Mailboxes & domains",
    mail: "Mail handling",
    people: "People & access",
    integrations: "Agents & integrations",
    data: "Mail data",
    operations: "Delivery & operations",
    about: "About Edge Mail",
  }),
);

function screenName(view: MailView) {
  if (view.draft) return "Compose";
  if (view.message) return "Message reader";
  if (view.q) return "Search results";
  const section = view.view === "settings" && settings.get(view.section ?? "");
  if (section) return "Settings / " + section;
  if (view.view === "unified" && view.domain) return "Domain inbox";
  return folders.get(view.folder ?? "") ?? screens.get(view.view ?? "") ?? "Inbox";
}

export function feedbackContext(view: MailView, activeSurface?: "Compose") {
  const screen = screenName(view);
  const failure =
    recentFailure && Date.now() - recentFailure.time < 120000
      ? "\nRecent request error: " + recentFailure.description
      : "";
  return "Page: " + screen + (activeSurface ? "\nOpen panel: " + activeSurface : "") + failure;
}
