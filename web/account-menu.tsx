import { Link } from "@tanstack/react-router";
import { ChevronUp, EyeOff, LogOut, PanelLeft, Settings } from "lucide-react";
import { useEffect, useRef } from "react";
import { signOut } from "./offline";

function AccountMenu({
  email,
  edit,
  hidden,
}: {
  email: string;
  edit: () => void;
  hidden?: () => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  function close(focus = false) {
    if (!menu.current) return;
    menu.current.open = false;
    if (focus) menu.current.querySelector("summary")?.focus();
  }
  useEffect(() => {
    function outside(event: PointerEvent) {
      if (
        menu.current?.open &&
        event.target instanceof Node &&
        !menu.current.contains(event.target)
      )
        menu.current.open = false;
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, []);
  return (
    <details
      className="account-menu"
      ref={menu}
      onKeyDown={(event) => {
        if (event.key === "Escape" && menu.current?.open) {
          event.preventDefault();
          event.stopPropagation();
          close(true);
        }
      }}
    >
      <summary role="button" aria-label="Account menu">
        <span className="profile-initial" aria-hidden="true">
          {email[0]?.toUpperCase()}
        </span>
        <span>Account</span>
        <ChevronUp size={14} />
      </summary>
      <div className="account-actions">
        <small title={email}>{email}</small>
        <Link to="/settings" onClick={() => close()}>
          <Settings size={16} /> Settings
        </Link>
        <button
          type="button"
          onClick={() => {
            edit();
            close(true);
          }}
        >
          <PanelLeft size={16} /> Edit sidebar
        </button>
        {hidden && (
          <button
            type="button"
            onClick={() => {
              hidden();
              close(true);
            }}
          >
            <EyeOff size={16} /> Hidden items
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            close();
            void signOut();
          }}
        >
          <LogOut size={16} /> Sign out
        </button>
      </div>
    </details>
  );
}

export function SidebarFooter({
  email,
  edit,
  hidden,
  hiddenCount,
  setEdit,
  setHidden,
}: {
  email: string;
  edit: boolean;
  hidden: boolean;
  hiddenCount: number;
  setEdit: (value: boolean) => void;
  setHidden: (value: boolean) => void;
}) {
  function show(editing: boolean, showHidden: boolean) {
    setEdit(editing);
    setHidden(showHidden);
  }
  return (
    <>
      {(edit || hidden) && (
        <SidebarTools
          {...{ edit, hidden, hiddenCount }}
          toggleEdit={() => show(false, false)}
          toggleHidden={() => setHidden(!hidden)}
        />
      )}
      <footer>
        <AccountMenu
          email={email}
          edit={() => show(true, false)}
          hidden={hiddenCount ? () => show(false, true) : undefined}
        />
      </footer>
    </>
  );
}

function SidebarTools({
  edit,
  hidden,
  hiddenCount,
  toggleEdit,
  toggleHidden,
}: {
  edit: boolean;
  hidden: boolean;
  hiddenCount: number;
  toggleEdit: () => void;
  toggleHidden: () => void;
}) {
  return (
    <div className="sidebar-tools">
      {edit && (
        <button type="button" onClick={toggleEdit}>
          Done
        </button>
      )}
      {(hidden || hiddenCount > 0) && (
        <button type="button" aria-pressed={hidden} onClick={toggleHidden}>
          {hidden ? "Back to sidebar" : "Hidden (" + hiddenCount + ")"}
        </button>
      )}
    </div>
  );
}
