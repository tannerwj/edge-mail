import { usePhoneLayout } from "./phone-layout";
import { useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Menu, SquarePen, X } from "lucide-react";
import type { Box, Session, Workspace } from "./api";
import { type MailView } from "./navigation";
import { NewDraft } from "./drafts";
import { Mark } from "./mail-display";
import { SidebarLinks } from "./sidebar-links";

type Props = { space: Workspace; session: Session; box?: Box; composeBox?: Box; view: MailView };
export function Sidebar({ space, session, box, composeBox, view }: Props) {
  const [open, setOpen] = useState(false);
  const toggle = useRef<HTMLButtonElement>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const phone = usePhoneLayout();
  function close() {
    drawer.current?.close();
    setOpen(false);
    toggle.current?.focus({ preventScroll: true });
  }
  const content = (
    <NavigationContent {...{ space, session, box, view }} close={phone ? close : undefined} />
  );
  return (
    <aside className="mail-sidebar">
      <div className="brand-bar">
        <Link to="/app" className="wordmark">
          <Mark />
          <span>{space.name || "Edge Mail"}</span>
        </Link>
        {phone && (
          <button
            type="button"
            className="mobile-menu"
            ref={toggle}
            aria-label="Open navigation"
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls="mobile-navigation"
            onClick={() => {
              drawer.current?.showModal();
              setOpen(true);
            }}
          >
            <Menu size={20} />
          </button>
        )}
      </div>
      {!!composeBox?.can_edit && (
        <div className="compose-launch">
          <SquarePen size={16} aria-hidden="true" />
          <NewDraft box={composeBox} title="Compose" />
        </div>
      )}
      {phone ? (
        <dialog
          className="navigation-drawer"
          id="mobile-navigation"
          aria-labelledby="mobile-navigation-title"
          ref={drawer}
          onCancel={(event) => {
            event.preventDefault();
            close();
          }}
          onClose={() => {
            if (!drawer.current?.open) {
              setOpen(false);
              toggle.current?.focus({ preventScroll: true });
            }
          }}
          onClick={(event) => {
            if (event.target === event.currentTarget) close();
          }}
        >
          <div className="drawer-surface">
            <header>
              <h2 id="mobile-navigation-title">Navigation</h2>
              <button
                type="button"
                className="quiet drawer-close"
                aria-label="Close navigation"
                autoFocus
                onClick={close}
              >
                <X size={21} />
              </button>
            </header>
            {content}
          </div>
        </dialog>
      ) : (
        content
      )}
    </aside>
  );
}

function NavigationContent({ space, session, box, view, close }: Props & { close?: () => void }) {
  return (
    <div
      className="side-content"
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) close?.();
      }}
    >
      <SidebarLinks key={session.email} email={session.email} space={space} box={box} view={view} />
    </div>
  );
}
