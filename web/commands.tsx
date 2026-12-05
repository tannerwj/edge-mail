import { Command } from "lucide-react";
import type { Workspace } from "./api";
import { folderLinks, workspaceLinks } from "./mail-destinations";
import { settingMatches } from "./setting-matches";
import { useNavigate } from "@tanstack/react-router";
import { createPortal } from "react-dom";
import React, { useCallback, useEffect, useRef, useState } from "react";

const commands = [
  ["j", "Next message"],
  ["k", "Previous message"],
  ["/", "Search mailbox"],
  ["c", "Compose"],
  ["r", "Reply"],
  ["a", "Reply all"],
  ["f", "Forward"],
  ["e", "Archive message"],
  ["#", "Move to Trash"],
] as const;
type Shortcut = (typeof commands)[number][0];
function target(key: Shortcut) {
  return document.querySelector<HTMLElement>('[data-shortcut="' + key + '"]:not(:disabled)');
}
function available(key: Shortcut) {
  if (key === "j" || key === "k") return !!document.querySelector(".message-row .item");
  return !!target(key);
}
function run(key: Shortcut) {
  if (key === "j" || key === "k") {
    window.dispatchEvent(new CustomEvent("mail-move-message", { detail: key === "j" ? 1 : -1 }));
  } else if (key === "/") {
    const reveal = document.querySelector<HTMLButtonElement>(
      ".workspace-bar[data-condensed] .restore-search",
    );
    if (reveal) {
      reveal.click();
      requestAnimationFrame(() => target("/")?.focus());
    } else target("/")?.focus();
  } else target(key)?.click();
}
type Option = { id: string; title: string; hint?: string; action: () => void };
function destinations(
  space: Workspace,
  filter: string,
  navigate: ReturnType<typeof useNavigate>,
): Option[] {
  const term = filter.trim().toLowerCase();
  if (!term) return [];
  const words = term.split(/\s+/);
  const entries: Option[] = settingMatches(term, space).map((t) => ({
    id: t.id,
    title: t.title,
    hint: "Settings",
    action: () =>
      void navigate({
        to: "/settings/$section",
        params: { section: t.section },
        hash: t.id,
        hashScrollIntoView: false,
      }),
  }));
  const links = workspaceLinks(space, {}).filter((i) => i.label.toLowerCase().includes(term));
  for (const box of space.mailboxes) {
    for (const item of folderLinks(box, {})) {
      const title = box.display_name + " · " + item.label;
      const searchable = [title, box.address, ...(box.aliases ?? [])].join(" ").toLowerCase();
      if (words.every((word) => searchable.includes(word)))
        links.push({ ...item, label: title, detail: box.address });
      if (links.length >= 25) break;
    }
    if (links.length >= 25) break;
  }
  return entries.concat(
    links.map((item) => ({
      id: item.id,
      title: item.label,
      hint: item.detail,
      action: () => void navigate(item.href),
    })),
  );
}
export function MailCommands({ space }: { space: Workspace }) {
  const navigate = useNavigate();
  const dialog = useRef<HTMLDialogElement>(null);
  const [filter, setFilter] = useState("");
  const [active, setActive] = useState(0);
  const [choices, setChoices] = useState<readonly (typeof commands)[number][]>([]);
  const open = useCallback(() => {
    setChoices(commands.filter(([key]) => available(key)));
    setFilter("");
    setActive(0);
    dialog.current?.showModal();
    dialog.current?.querySelector("input")?.focus();
  }, []);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.repeat ||
        event.isComposing ||
        document.querySelector("dialog:modal") ||
        (event.target instanceof Element && event.target.closest("dialog"))
      )
        return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        open();
        return;
      }
      if (
        localStorage.getItem("edge-mail-shortcuts") === "off" ||
        event.metaKey ||
        event.altKey ||
        event.ctrlKey ||
        (event.target instanceof Element &&
          event.target.closest("input, textarea, select, [contenteditable], dialog"))
      )
        return;
      const command = commands.find(([key]) => key === event.key);
      if (!command || !available(command[0])) return;
      event.preventDefault();
      run(command[0]);
    };
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, [open]);
  const matches: Option[] = choices
    .filter(([, title]) => title.toLowerCase().includes(filter.toLowerCase()))
    .map(([key, title]) => ({ id: key, title, hint: key, action: () => run(key) }));
  matches.push(...destinations(space, filter, navigate));
  function choose(option: Option) {
    dialog.current?.close();
    option.action();
  }
  return (
    <>
      <button
        className="quiet"
        onClick={open}
        aria-label="Mailbox commands"
        title="Mailbox commands (⌘K or Ctrl+K)"
      >
        <Command size={15} />
      </button>
      {createPortal(
        <dialog ref={dialog} aria-label="Mailbox commands" className="command-dialog">
          <form method="dialog">
            <h2>Mailbox commands</h2>
            <button aria-label="Close commands">Close</button>
          </form>
          <input
            aria-label="Find a command"
            role="combobox"
            aria-expanded="true"
            aria-controls="mail-command-options"
            aria-autocomplete="list"
            aria-activedescendant={matches[active] ? "mail-command-" + active : undefined}
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (matches.length && ["ArrowDown", "ArrowUp"].includes(e.key)) {
                e.preventDefault();
                setActive(
                  (index) =>
                    (index + matches.length + (e.key === "ArrowDown" ? 1 : -1)) % matches.length,
                );
              }
              if (e.key === "Enter" && matches[active]) {
                e.preventDefault();
                choose(matches[active]);
              }
            }}
          />
          <div role="listbox" id="mail-command-options" aria-label="Commands">
            {matches.map((option, i) => (
              <button
                type="button"
                key={option.id}
                role="option"
                id={"mail-command-" + i}
                aria-selected={active === i}
                tabIndex={-1}
                onClick={() => choose(option)}
              >
                {option.title}
                <kbd>{option.hint}</kbd>
              </button>
            ))}
          </div>
          {!matches.length && <p>No matching commands.</p>}
        </dialog>,
        document.body,
      )}
    </>
  );
}
