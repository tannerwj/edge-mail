import { Search, X } from "lucide-react";
import type { FormEvent } from "react";
import type { MailDestination } from "./mail-destinations";

export function lookupMail(items: MailDestination[], pins: Set<string>, query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  const words = term.split(/\s+/);
  return items
    .flatMap((item) => {
      const label = item.label.toLowerCase();
      const addresses = [item.detail, ...(item.aliases ?? [])].map((address) =>
        address?.toLowerCase(),
      );
      const keys = [label, ...addresses].join(" ");
      if (!words.every((word) => keys.includes(word))) return [];
      const match = label === term ? 0 : label.startsWith(term) ? 1 : 2;
      const exactMailbox = item.id.startsWith("box:") && addresses.includes(term);
      return [{ item, rank: exactMailbox ? -1 : match + (pins.has(item.id) ? 0 : 3) }];
    })
    .sort((a, b) => a.rank - b.rank)
    .map(({ item }) => item);
}

export function SidebarLookup({
  query,
  change,
  submit,
}: {
  query: string;
  change: (value: string) => void;
  submit: () => void;
}) {
  function search(event: FormEvent) {
    event.preventDefault();
    submit();
  }
  return (
    <form className="sidebar-lookup" role="search" aria-label="Find in sidebar" onSubmit={search}>
      <Search size={15} aria-hidden="true" />
      <input
        type="search"
        aria-label="Find mailbox or folder in sidebar"
        placeholder="Find mailbox or folder"
        value={query}
        onChange={(e) => change(e.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && query) {
            event.preventDefault();
            event.stopPropagation();
            change("");
          }
        }}
      />
      {!!query && (
        <button
          type="button"
          aria-label="Clear sidebar search"
          title="Clear search"
          onClick={(e) => {
            e.currentTarget.form?.querySelector("input")?.focus();
            change("");
          }}
        >
          <X size={15} />
        </button>
      )}
    </form>
  );
}

export function LookupResults({
  region,
  clear,
  children,
}: {
  region: React.RefObject<HTMLElement | null>;
  clear: () => void;
  children: React.ReactNode;
}) {
  return (
    <nav
      className="workspace-nav"
      aria-label="Sidebar results"
      ref={region}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("a")) clear();
      }}
    >
      {children || <p role="status">No matching mailboxes or folders.</p>}
    </nav>
  );
}
