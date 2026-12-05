import { Check, ChevronDown, Layers } from "lucide-react";
import { createPortal } from "react-dom";
import { useState } from "react";
import type { Box, Workspace } from "./api";
import { domainLinks, mailboxLinks } from "./mail-destinations";
import type { MailView } from "./navigation";
import { WorkspaceDialog } from "./workspace-dialog";

export type Scope = { box?: string; domain?: string };
const mailboxCount = (count: number) => count + (count === 1 ? " mailbox" : " mailboxes");

export function SearchScope({
  id,
  view,
  box,
  workspace,
  choose,
}: {
  id: string;
  view: MailView;
  box: Box;
  workspace: Workspace;
  choose: (scope: Scope) => void;
}) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState("");
  const unified = view.view === "unified";
  const scope = unified ? (view.domain ?? "all") : box.id;
  const domains = domainLinks(workspace, view);
  const all = view.folder === "sent" ? "All mailboxes" : "All inboxes";
  const name = unified
    ? (domains.find((domain) => domain.id === "domain:" + scope)?.label ?? all)
    : box.address;
  const count = workspace.mailboxes.filter(
    (mailbox) => !view.domain || mailbox.domain_id === view.domain,
  ).length;
  const term = filter.trim().toLowerCase();
  const options = [
    {
      id: "all",
      label: all,
      detail: mailboxCount(workspace.mailboxes.length),
      icon: Layers,
      scope: {},
      aliases: [],
    },
    ...domains.map((domain) => ({
      ...domain,
      id: domain.id.slice(7),
      detail: mailboxCount(
        workspace.mailboxes.filter((mailbox) => "domain:" + mailbox.domain_id === domain.id).length,
      ),
      scope: { domain: domain.id.slice(7) },
      aliases: [],
    })),
    ...mailboxLinks(workspace, view).map((mailbox) => ({
      ...mailbox,
      id: mailbox.id.slice(4),
      scope: { box: mailbox.id.slice(4) },
    })),
  ].filter((item) =>
    [item.label, item.detail, ...(item.aliases ?? [])].some((value) =>
      value?.toLowerCase().includes(term),
    ),
  );
  return (
    <div className="search-scope">
      <button
        id={id}
        type="button"
        className="quiet"
        aria-label={"Search scope · " + name}
        title={"Search scope · " + name}
        aria-haspopup="dialog"
        onClick={() => {
          setFilter("");
          setOpen(true);
        }}
      >
        <span className="search-scope-prefix">Search in</span>
        <strong>
          {unified && !view.domain ? (
            <>
              <span className="full-scope-name">{name}</span>
              <span className="short-scope-name">All mail</span>
            </>
          ) : (
            name
          )}
        </strong>
        {unified && <small>{mailboxCount(count)}</small>}
        <ChevronDown size={14} />
      </button>
      {open &&
        createPortal(
          <WorkspaceDialog title="Search scope" compact onClose={() => setOpen(false)}>
            <div className="search-scope-picker">
              <input
                type="search"
                aria-label="Find a search scope"
                placeholder="Name, address, or alias"
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
              />
              {options.length === 0 && <p role="status">No matching mailboxes or domains.</p>}
              {options.map((item) => (
                <button
                  type="button"
                  className="quiet"
                  key={item.id}
                  aria-pressed={scope === item.id}
                  onClick={() => {
                    setOpen(false);
                    choose(item.scope);
                  }}
                >
                  <item.icon size={17} />
                  <span>
                    <strong>{item.label}</strong>
                    <small>{item.detail}</small>
                  </span>
                  {scope === item.id && <Check size={16} aria-hidden="true" />}
                </button>
              ))}
            </div>
          </WorkspaceDialog>,
          document.body,
        )}
    </div>
  );
}
