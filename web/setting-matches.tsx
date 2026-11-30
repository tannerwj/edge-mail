import { Link } from "@tanstack/react-router";
import { NewDraft } from "./drafts";
import type { Workspace } from "./api";
const targets = [
  { section: "mailboxes", id: "add-mailbox", title: "Add mailbox", words: "create inbox" },
  { section: "mailboxes", id: "add-mailbox-alias", title: "Add alias", words: "receiving address" },
  {
    section: "mailboxes",
    id: "manual-domain",
    title: "Add domain manually",
    words: "create domain",
  },
  { section: "personal", id: "workspace-name", title: "Workspace name", words: "brand Edge Mail" },
  {
    section: "operations",
    id: "dmarc-reports",
    title: "DMARC aggregate reports",
    words: "dns rua alignment deliverability reporting",
  },
  {
    section: "personal",
    id: "color-scheme",
    title: "Color scheme",
    words: "dark mode light mode appearance theme",
  },
  {
    section: "personal",
    id: "reading-layout",
    title: "Reading layout",
    words: "compact spacious ledger density",
  },
  {
    section: "mail",
    id: "vacation-reply",
    title: "Vacation reply",
    words: "out of office automatic reply away autoresponder",
  },
  {
    section: "mail",
    id: "sending-signatures",
    title: "Sending identities and signatures",
    words: "signature sender identity sign off",
  },
  {
    section: "personal",
    id: "read-on-open",
    title: "Mark read when opened",
    words: "automatic read unread shared read state",
  },
  {
    section: "personal",
    id: "list-swipes",
    title: "Swipe inbox rows",
    words: "phone archive snooze tomorrow gestures",
  },
  {
    section: "personal",
    id: "keyboard-shortcuts",
    title: "Keyboard shortcuts",
    words: "single key commands",
  },
];
function canFindMailboxSetup(id: string, space: Workspace) {
  if (id === "manual-domain") return space.user.role !== "member";
  if (id === "add-mailbox") return space.domains.length > 0;
  if (id === "add-mailbox-alias") return space.domains.length > 0 && space.managed.length > 0;
  return true;
}
export function settingMatches(needle: string, space: Workspace) {
  const editable = space.mailboxes.some((b) => b.can_edit),
    managed = space.mailboxes.some((b) => b.can_forward);
  return needle
    ? targets.filter(
        (t) =>
          canFindMailboxSetup(t.id, space) &&
          (t.id !== "vacation-reply" || editable) &&
          (t.id !== "workspace-name" || space.user.role === "owner") &&
          (t.id !== "sending-signatures" || managed) &&
          (t.id !== "dmarc-reports" || managed) &&
          (t.title + " " + t.words).toLowerCase().includes(needle),
      )
    : [];
}
export function SettingMatches({
  matches,
  library,
  space,
}: {
  matches: typeof targets;
  library: boolean;
  space: Workspace;
}) {
  const box = space.mailboxes.find((b) => b.can_edit);
  return (
    <nav aria-label="Matching controls" className="setting-matches">
      {matches.map((t) => (
        <Link
          key={t.id}
          to="/settings/$section"
          params={{ section: t.section }}
          hash={t.id}
          hashScrollIntoView={false}
        >
          {t.title}
        </Link>
      ))}
      {library && box && (
        <div>
          <NewDraft box={box} title="Open templates and contacts in Compose" />
        </div>
      )}
    </nav>
  );
}
