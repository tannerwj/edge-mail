import { lookupMail, LookupResults, SidebarLookup } from "./sidebar-lookup";
import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  GripVertical,
  Eye,
  EyeOff,
  Pin,
  PinOff,
} from "lucide-react";
import type { Box, Workspace } from "./api";
import type { MailView } from "./navigation";
import {
  domainLinks,
  folderLinks,
  mailboxLinks,
  workspaceLinks,
  type MailDestination,
} from "./mail-destinations";
import { useSidebarPreferences, type SidebarPreferences } from "./sidebar-preferences";
import { useSidebarDrag } from "./sidebar-drag";
import { SidebarFooter } from "./account-menu";
import { ApprovalsLink } from "./approvals";
import { SearchBookmarks, useMailShortcuts } from "./search-bookmarks";

type Group = { id: string; label: string; detail?: string; items: MailDestination[] };
type Action = "up" | "down" | { target: string } | { list: "pinned" | "hidden"; include: boolean };

function ordered(items: MailDestination[], order: string[]) {
  const positions = new Map(order.map((id, index) => [id, index]));
  const position = (item: MailDestination) => positions.get(item.id) ?? order.length;
  return [...items].sort((a, b) => position(a) - position(b));
}

function change(
  prefs: SidebarPreferences,
  items: MailDestination[],
  index: number,
  action: Action,
) {
  const ids = items.map((item) => item.id);
  const id = ids[index];
  const pinned = prefs.pinned.includes(id);
  if (typeof action === "object" && "list" in action) {
    const list = prefs[action.list].filter((value) => value !== id);
    return { ...prefs, [action.list]: action.include ? [...list, id] : list };
  }
  const target =
    typeof action === "object" ? ids.indexOf(action.target) : index + (action === "up" ? -1 : 1);
  if (index < 0 || target < 0 || target >= ids.length) return prefs;
  ids.splice(index, 1);
  ids.splice(target, 0, id);
  return pinned
    ? { ...prefs, pinned: [...prefs.pinned.filter((value) => !ids.includes(value)), ...ids] }
    : { ...prefs, order: [...prefs.order.filter((value) => !ids.includes(value)), ...ids] };
}

function SidebarRow({
  item,
  prefs,
  edit,
  first,
  last,
  act,
  drag,
  dropTarget,
}: {
  item: MailDestination;
  prefs: SidebarPreferences;
  edit: boolean;
  first: boolean;
  last: boolean;
  act: (action: Action) => void;
  drag?: ReturnType<ReturnType<typeof useSidebarDrag>["handle"]>;
  dropTarget: boolean;
}) {
  const pinned = prefs.pinned.includes(item.id);
  const hidden = prefs.hidden.includes(item.id);
  const label = item.detail ? item.label + " · " + item.detail : item.label;
  return (
    <div
      className="sidebar-row"
      data-sidebar-item={item.id}
      data-drop-target={dropTarget || undefined}
    >
      <Link
        {...item.href}
        title={label}
        data-selected={item.selected || undefined}
        aria-current={item.selected ? "page" : undefined}
      >
        <item.icon size={16} aria-hidden="true" />
        <span>
          {item.label}
          {item.detail && <small>{item.detail}</small>}
        </span>
        {!!item.unread && <b aria-label={item.unread + " unread"}>{item.unread}</b>}
      </Link>
      {edit && (
        <div className="sidebar-row-controls">
          {!hidden && (
            <>
              <span
                {...drag}
                className="sidebar-grip"
                title={"Drag to reorder " + label}
                aria-hidden="true"
              >
                <GripVertical size={16} />
              </span>
              <button
                type="button"
                aria-label={(pinned ? "Unpin " : "Pin ") + label}
                title={pinned ? "Unpin" : "Pin"}
                onClick={() => act({ list: "pinned", include: !pinned })}
              >
                {pinned ? <PinOff size={14} /> : <Pin size={14} />}
              </button>
              <button
                type="button"
                aria-label={"Move " + label + " up"}
                title="Move up"
                disabled={first}
                onClick={() => act("up")}
              >
                <ArrowUp size={14} />
              </button>
              <button
                type="button"
                aria-label={"Move " + label + " down"}
                title="Move down"
                disabled={last}
                onClick={() => act("down")}
              >
                <ArrowDown size={14} />
              </button>
            </>
          )}
          <button
            type="button"
            aria-label={(hidden ? "Unhide " : "Hide ") + label}
            title={hidden ? "Unhide" : "Hide"}
            onClick={() => act({ list: "hidden", include: !hidden })}
          >
            {hidden ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
        </div>
      )}
    </div>
  );
}

function browseGroups(space: Workspace, view: MailView): Group[] {
  return [
    { id: "workspace", label: "Workspace", items: workspaceLinks(space, view) },
    { id: "domains", label: "By domain", items: domainLinks(space, view) },
    { id: "mailboxes", label: "Mailboxes", items: mailboxLinks(space, view) },
  ];
}

function pinInboxView(current: SidebarPreferences, id: string, show: boolean) {
  return {
    ...current,
    inboxViews: [...(current.inboxViews ?? []).filter((v) => v !== id), ...(show ? [id] : [])],
  };
}
function pinShortcut(current: SidebarPreferences, id: string, include: boolean) {
  return {
    ...current,
    pinned: [...current.pinned.filter((value) => value !== id), ...(include ? [id] : [])],
    hidden: include ? current.hidden.filter((value) => value !== id) : current.hidden,
  };
}

function mailFolderDestinations(boxes: Box[], current: Box | undefined, view: MailView) {
  return boxes.flatMap((mailbox) =>
    folderLinks(mailbox, mailbox.id === current?.id ? view : { view: "settings" }).map((item) => ({
      ...item,
      detail: mailbox.address,
    })),
  );
}

function useSidebarRows(
  prefs: SidebarPreferences,
  ready: boolean,
  edit: boolean,
  update: ReturnType<typeof useSidebarPreferences>["update"],
) {
  const drag = useSidebarDrag();
  return (items: MailDestination[], editing = edit) => {
    const ids = editing ? items.map((item) => item.id) : [];
    return items.map((item, index) => {
      const act = (action: Action) =>
        update((current) => {
          const order = current.pinned.includes(item.id) ? current.pinned : current.order;
          const ranked = ordered(items, order);
          return change(
            current,
            ranked,
            ranked.findIndex((candidate) => candidate.id === item.id),
            action,
          );
        });
      return (
        <SidebarRow
          key={item.id}
          {...{ item, prefs, edit: ready && editing }}
          first={index === 0}
          last={index === items.length - 1}
          act={act}
          drag={editing ? drag.handle(item.id, ids, (target) => act({ target })) : undefined}
          dropTarget={drag.target === item.id}
        />
      );
    });
  };
}

export function SidebarLinks({
  email,
  space,
  box,
  view,
}: {
  email: string;
  space: Workspace;
  box?: Box;
  view: MailView;
}) {
  const { preferences: prefs, update, commit, ready, error, retry } = useSidebarPreferences(email);
  const [edit, setEdit] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [query, setQuery] = useState("");
  const searching = !!query.trim() && !edit && !hidden;
  const results = useRef<HTMLElement>(null);
  const groups = browseGroups(space, view);
  const shortcuts = useMailShortcuts(space.mailboxes, box, view, [
    ...prefs.pinned,
    ...prefs.hidden,
  ]);
  const all = [
    ...groups.flatMap((group) => group.items),
    ...mailFolderDestinations(space.mailboxes, box, view),
    ...shortcuts.all,
  ];
  const pinnedIds = new Set(prefs.pinned);
  const hiddenIds = new Set(prefs.hidden);
  const visible = all.filter((item) => !hiddenIds.has(item.id));
  const matches = searching ? lookupMail(visible, pinnedIds, query) : [];
  const favorites = ordered(
    visible.filter((item) => pinnedIds.has(item.id)),
    prefs.pinned,
  );
  const hiddenItems = all.filter((item) => hiddenIds.has(item.id));
  const rows = useSidebarRows(prefs, ready, edit, update);
  return (
    <>
      {!edit && !hidden && !!space.mailboxes.length && (
        <SidebarLookup
          query={query}
          change={setQuery}
          submit={() => results.current?.querySelector<HTMLAnchorElement>("a")?.click()}
        />
      )}
      <div className="side-scroll" key={searching ? "search" : "browse"}>
        {error && (
          <div className="sidebar-sync" role="alert">
            <p>{error.message}</p>
            <button type="button" className="quiet" onClick={retry}>
              Retry layout sync
            </button>
          </div>
        )}
        {searching ? (
          <LookupResults region={results} clear={() => setQuery("")}>
            {matches.length ? rows(matches, false) : null}
          </LookupResults>
        ) : hidden ? (
          <nav className="workspace-nav" aria-label="Hidden items">
            {hiddenItems.length ? rows(hiddenItems, true) : <p>No hidden items.</p>}
          </nav>
        ) : (
          <>
            <details className="sidebar-browse" open={edit || undefined}>
              <summary>Browse mail</summary>
              {groups.map((group) => (
                <SidebarGroup key={group.id} {...{ group, prefs, commit, edit, rows, ready }} />
              ))}
            </details>
            <SidebarGroup
              group={{ id: "pinned", label: "Pinned", items: favorites }}
              {...{ prefs, commit, edit, rows, ready }}
            />
            {box && (
              <SidebarGroup
                key={"folders:" + box.id}
                group={{
                  id: "folders:" + box.id,
                  label: "Folders",
                  detail: box.display_name,
                  items: folderLinks(box, view).filter((item) => !item.id.endsWith(":addresses")),
                }}
                {...{ prefs, commit, edit, rows, ready }}
              />
            )}
            <nav className="workspace-nav" aria-label="Pending approvals">
              <ApprovalsLink />
            </nav>
            {box && !prefs.collapsed["folders:" + box.id] && (
              <SearchBookmarks
                key={box.id}
                box={box.id}
                query={view.view ? undefined : view.q}
                bookmarks={shortcuts.current}
                pinned={prefs.pinned}
                inboxViews={prefs.inboxViews ?? []}
                showInInbox={(id, show) => update((current) => pinInboxView(current, id, show))}
                hidden={prefs.hidden}
                onPin={(id, include) => update((current) => pinShortcut(current, id, include))}
              />
            )}
          </>
        )}
      </div>
      <SidebarFooter
        {...{ email, edit, hidden, setEdit, setHidden }}
        hiddenCount={hiddenItems.length}
      />
    </>
  );
}

function SidebarGroup({
  group,
  prefs,
  commit,
  edit,
  rows,
  ready,
}: {
  group: Group;
  prefs: SidebarPreferences;
  commit: (apply: (layout: SidebarPreferences) => SidebarPreferences) => Promise<unknown>;
  ready: boolean;
  edit: boolean;
  rows: (items: MailDestination[]) => React.ReactNode;
}) {
  const [optimistic, setOptimistic] = useState<boolean>();
  const version = useRef(0);
  if (!group.items.length) return null;
  const collapsed =
    optimistic ?? (Object.hasOwn(prefs.collapsed, group.id) && prefs.collapsed[group.id]);
  async function toggle() {
    const next = !collapsed;
    const request = ++version.current;
    setOptimistic(next);
    try {
      await commit((current) => ({
        ...current,
        collapsed: { ...current.collapsed, [group.id]: next },
      }));
    } catch {
      // The sidebar shows the sync error and lets the user retry.
    } finally {
      if (version.current === request) setOptimistic(undefined);
    }
  }
  const items =
    group.id === "pinned"
      ? group.items
      : ordered(
          group.items.filter(
            (item) => !prefs.hidden.includes(item.id) && !prefs.pinned.includes(item.id),
          ),
          prefs.order,
        );
  const folders = group.id.startsWith("folders:");
  return (
    <nav
      className={folders ? "folder-menu" : "workspace-nav"}
      aria-label={folders ? "Folders" : group.label}
    >
      <h2>
        <button
          type="button"
          aria-expanded={!collapsed}
          disabled={!ready}
          onClick={() => void toggle()}
        >
          <ChevronRight size={14} aria-hidden="true" />
          <span>{group.label}</span>
          {group.detail && (
            <small className="folder-scope" title={group.detail}>
              {group.detail}
            </small>
          )}
        </button>
      </h2>
      {!collapsed && (items.length ? rows(items) : edit && <p>No items in this section.</p>)}
    </nav>
  );
}
