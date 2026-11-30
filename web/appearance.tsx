import { useState } from "react";

export function Appearance() {
  const [theme, setTheme] = useState(document.documentElement.dataset.theme || "desk");
  const [color, setColor] = useState(document.documentElement.dataset.color || "system");
  return (
    <>
      <label className="appearance" id="list-swipes">
        <input
          type="checkbox"
          defaultChecked={localStorage.getItem("edge-mail-list-swipes") === "on"}
          onChange={(e) =>
            localStorage.setItem("edge-mail-list-swipes", e.target.checked ? "on" : "off")
          }
        />
        Swipe inbox rows on this device{" "}
        <small>Swipe right to archive or left to snooze until tomorrow at 9 AM.</small>
      </label>
      <label className="appearance" id="keyboard-shortcuts">
        <input
          type="checkbox"
          defaultChecked={localStorage.getItem("edge-mail-shortcuts") !== "off"}
          onChange={(e) =>
            localStorage.setItem("edge-mail-shortcuts", e.target.checked ? "on" : "off")
          }
        />{" "}
        Single-key mailbox shortcuts
      </label>
      <label className="appearance" id="read-on-open">
        <input
          type="checkbox"
          defaultChecked={localStorage.getItem("edge-mail-mark-on-open") === "on"}
          onChange={(e) =>
            localStorage.setItem("edge-mail-mark-on-open", e.target.checked ? "on" : "off")
          }
        />
        Mark read when opened on this device{" "}
        <small>Updates the shared unread count in mailboxes you can edit.</small>
      </label>
      <label className="appearance" id="color-scheme">
        Color scheme
        <select
          value={color}
          onChange={(e) => {
            const next = e.target.value;
            setColor(next);
            document.documentElement.dataset.color = next;
            localStorage.setItem("edge-mail-color", next);
          }}
        >
          <option value="system">Match device</option>
          <option value="light">Light</option>
          <option value="dark">Dark</option>
        </select>
      </label>
      <label id="reading-layout" className="appearance">
        Reading layout
        <select
          value={theme}
          onChange={(e) => {
            setTheme(e.target.value);
            document.documentElement.dataset.theme = e.target.value;
            localStorage.setItem("edge-mail-layout", e.target.value);
          }}
        >
          <option value="desk">Desk · spacious</option>
          <option value="compact">Ledger · compact</option>
        </select>
      </label>
    </>
  );
}
