import { Link } from "@tanstack/react-router";
import { useSidebarPreferences } from "./sidebar-preferences";
import { useMailShortcuts } from "./search-bookmarks";
import type { Workspace } from "./api";
import { destination, type MailView } from "./navigation";

export function InboxViews({
  email,
  view,
  space,
}: {
  email: string;
  view: MailView;
  space: Workspace;
}) {
  const { preferences } = useSidebarPreferences(email);
  const ids = preferences.inboxViews;
  if (
    !ids?.length ||
    view.message ||
    (view.view && view.view !== "unified") ||
    (view.folder && view.folder !== "inbox")
  )
    return null;
  return <PinnedViews ids={ids} view={view} space={space} />;
}
function PinnedViews({ ids, view, space }: { ids: string[]; view: MailView; space: Workspace }) {
  const boxes = space.mailboxes.filter(
    (b) => (!view.box || b.id === view.box) && (!view.domain || b.domain_id === view.domain),
  );
  const { all } = useMailShortcuts(boxes, undefined, view, ids);
  const items = ids.flatMap((id) => all.filter((item) => item.id === id));
  if (!items.length) return null;
  return (
    <nav aria-label="Inbox views" className="inbox-views">
      <Link
        {...destination({ ...view, q: undefined, box: view.box ?? "" })}
        aria-current={!view.q ? "page" : undefined}
      >
        Inbox
      </Link>
      {items.map((item) => (
        <Link
          key={item.id}
          {...item.href}
          aria-current={item.selected ? "page" : undefined}
          title={item.detail}
        >
          {item.label}
          {!view.box && items.some((other) => other.id !== item.id && other.label === item.label)
            ? " · " + item.detail
            : ""}
        </Link>
      ))}
    </nav>
  );
}
