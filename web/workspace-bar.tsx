import { lastMailLink, useRememberMailView } from "./last-mail-view";
import { usePhoneToolbar } from "./phone-toolbar";
import { MailFilter } from "./mail-search";
import { MailCommands } from "./commands";
import type { Box, Workspace } from "./api";
import { DeliveryActivity } from "./delivery-activity";
import { Link } from "@tanstack/react-router";
import { Inbox, ListChecks, Search, Settings } from "lucide-react";
import { FeedbackButton } from "./feedback-button";
import { type MailView } from "./navigation";

function warmSettings() {
  void import("./settings").catch(() => {});
}

export function WorkspaceBar({
  email,
  feedback,
  view,
  box,
  space,
}: {
  email: string;
  feedback: () => void;
  view: MailView;
  box?: Box;
  space: Workspace;
}) {
  useRememberMailView(email, view, space);
  const { header, hidden, reveal } = usePhoneToolbar();
  const mail = view.view && view.view !== "unified" ? lastMailLink(email, space) : undefined;
  return (
    <header
      className="workspace-bar"
      ref={header}
      data-condensed={hidden || undefined}
      onFocusCapture={reveal}
    >
      <nav aria-label="Workspace tools">
        <Link
          {...(mail ?? { to: "/inboxes" })}
          aria-label="Mail workspace"
          data-active={!view.view || view.view === "unified"}
        >
          <Inbox size={16} />
          <span>Mail</span>
        </Link>
        <Link to="/attention" data-active={view.view === "attention"} aria-label="Needs attention">
          <ListChecks size={16} />
          <span>Needs attention</span>
        </Link>
      </nav>
      {box && (
        <MailFilter
          key={JSON.stringify([view.view, view.folder, view.box, view.domain, view.q])}
          box={box}
          space={space}
          view={view.view && view.view !== "unified" ? { view: "unified" } : view}
        />
      )}
      {hidden && (
        <button
          type="button"
          className="restore-search quiet"
          onClick={reveal}
          aria-label="Show search"
          title="Show search"
        >
          <Search size={17} />
        </button>
      )}
      <div className="workspace-tools">
        <MailCommands space={space} />
        <DeliveryActivity />
        <Link
          onPointerEnter={warmSettings}
          onFocus={warmSettings}
          aria-label="Workspace settings"
          title="Settings"
          to="/settings"
          data-active={view.view === "settings"}
        >
          <Settings size={18} />
        </Link>
        <FeedbackButton open={feedback} />
      </div>
    </header>
  );
}
