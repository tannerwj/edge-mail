import { Crumb } from "./breadcrumb";
import { ChevronRight, ContactRound } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { destination, type MailView } from "./navigation";
import { domainLinks, folderLinks, mailboxLinks, workspaceLinks } from "./mail-destinations";
import type { Box, Workspace } from "./api";

export function MailboxContext({
  box,
  view,
  space,
}: {
  box?: Box;
  view: MailView;
  space: Workspace;
}) {
  const scopes = [...workspaceLinks(space, view), ...domainLinks(space, view)];
  const scope = scopes.find((item) => item.selected)?.label ?? "All inboxes";
  const folders = box
    ? folderLinks(box, view).filter((item) => !item.id.endsWith(":addresses"))
    : [];
  const work = ["drafts", "scheduled", "outbox", "sent"].find((name) => name === view.folder);
  const folder = view.q
    ? "Search results"
    : (folders.find((item) => item.id.endsWith(":" + (view.folder || "inbox")))?.label ?? "Inbox");
  return (
    <nav className="mailbox-context" aria-label="Mailbox context">
      <div>
        <Crumb key={scope} description="Switch workspace view" label={scope} items={scopes} />
        <ChevronRight size={14} aria-hidden="true" />
        <Crumb
          key={box?.id}
          description="Switch mailbox"
          label={
            box?.display_name ??
            (space.mailboxes.length === 1 ? space.mailboxes[0].display_name : "Choose mailbox")
          }
          items={mailboxLinks(space, view, work)}
          searchable={space.mailboxes.length > 1}
        />
        {box && (
          <>
            <ChevronRight size={14} aria-hidden="true" />
            <Crumb key={folder} description="Switch folder" label={folder} items={folders} />
          </>
        )}
      </div>
      {box && view.folder !== "addresses" && (
        <Link
          className="address-link"
          {...destination({ box: box.id, folder: "addresses" })}
          state={{ addressesBehind: view }}
        >
          <ContactRound size={16} />
          Addresses
        </Link>
      )}
    </nav>
  );
}
