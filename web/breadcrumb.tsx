import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { Link, type LinkOptions } from "@tanstack/react-router";

export type BreadcrumbItem = {
  id: string;
  label: string;
  icon: LucideIcon;
  href: LinkOptions;
  detail?: string;
  aliases?: string[];
  selected?: boolean;
};

export function Crumb({
  label,
  description,
  items,
  searchable,
}: {
  label: string;
  description: string;
  items: BreadcrumbItem[];
  searchable?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const id = useId();
  const term = query.trim().toLowerCase();
  const matches = items.filter((item) =>
    [item.label, item.detail, ...(item.aliases ?? [])].some((value) =>
      value?.toLowerCase().includes(term),
    ),
  );
  const ref = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const keyboard = useRef(false);
  function close(restoreFocus = false) {
    setOpen(false);
    setQuery("");
    if (restoreFocus) button.current?.focus({ preventScroll: true });
  }
  useEffect(() => {
    if (!open) return undefined;
    if (keyboard.current) ref.current?.querySelector("input")?.focus();
    const outside = (event: Event) => {
      if (event.target instanceof Node && !ref.current?.contains(event.target)) {
        setOpen(false);
        setQuery("");
      }
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
    };
  }, [open]);
  return (
    <div
      className="mail-crumb"
      ref={ref}
      onKeyDown={(event) => {
        if (event.key === "Escape" && open) {
          event.stopPropagation();
          close(true);
        }
      }}
    >
      <button
        type="button"
        className="crumb-trigger quiet"
        ref={button}
        aria-expanded={open}
        aria-controls={id}
        aria-label={description + " · " + label}
        onClick={(event) => {
          keyboard.current = event.detail === 0;
          if (open) close();
          else setOpen(true);
        }}
      >
        <span>{label}</span>
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <div className="crumb-options" id={id} hidden={!open}>
        {searchable && (
          <input
            className="mailbox-lookup"
            type="search"
            aria-label="Find mailbox or alias"
            placeholder="Find mailbox or alias"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || matches.length !== 1 || event.nativeEvent.isComposing)
                return;
              event.preventDefault();
              ref.current?.querySelector<HTMLAnchorElement>(".crumb-options a")?.click();
            }}
          />
        )}
        {matches.length === 0 && <p role="status">No matching mailboxes.</p>}
        {matches.map((item) => (
          <Link
            key={item.id}
            {...item.href}
            onClick={() => close(true)}
            aria-current={item.selected ? "page" : undefined}
          >
            <item.icon size={16} aria-hidden="true" />
            <span>
              {item.label}
              {item.detail && <small>{item.detail}</small>}
              {term &&
                item.aliases
                  ?.filter((alias) => alias.toLowerCase().includes(term))
                  .slice(0, 3)
                  .map((alias) => <small key={alias}>{alias}</small>)}
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}
