import { Search, SlidersHorizontal, X } from "lucide-react";
import { createPortal } from "react-dom";
import { Link, useNavigate } from "@tanstack/react-router";
import { useId, useRef, useState, type RefObject } from "react";
import type { Box, Workspace } from "./api";
import { destination, type MailView } from "./navigation";
import {
  chipLabel,
  isFilter,
  joinQuery,
  queryParts,
  searchText,
  type QueryPart,
} from "./query-parts";
import { EditSearchFilter, SearchFilters } from "./search-filters";
import { SearchScope, type Scope } from "./search-scope";

export function clearSearch(view: MailView, box: string) {
  return destination({ ...view, box, message: undefined, q: undefined });
}

function withoutFilter(view: MailView, box: string, parts: QueryPart[], token: string) {
  const q = joinQuery(parts.filter((part) => part.token !== token));
  return destination({ ...view, box, message: undefined, folder: undefined, q: q || undefined });
}

export function MailFilter({ box, view, space }: { box: Box; view: MailView; space: Workspace }) {
  const navigate = useNavigate();
  const input = useRef<HTMLInputElement>(null);
  const scopeId = useId();
  const parts = queryParts(view.q ?? "");
  const filters = [...new Map(parts.filter(isFilter).map((part) => [part.token, part])).values()];
  const [panel, setPanel] = useState<{ query: string } | { position: number }>();
  const words = joinQuery(parts.filter((part) => !isFilter(part)));
  const initialSent = !view.q && view.folder === "sent";

  function collect() {
    const query = searchText(parts, input.current?.value ?? "");
    if (initialSent && !queryParts(query).some((part) => part.key === "in"))
      return [query, "in:sent"].filter(Boolean).join(" ");
    return query;
  }
  function change(q: string, scope?: Scope) {
    setPanel(undefined);
    if (input.current)
      input.current.value = joinQuery(queryParts(q).filter((part) => !isFilter(part)));
    if (!scope && !q) {
      void navigate(clearSearch(view, box.id));
      return;
    }
    void navigate(
      destination({
        box: scope?.box ?? box.id,
        domain: scope ? scope.domain : view.domain,
        view: scope ? (scope.box ? undefined : "unified") : view.view,
        q: q || undefined,
      }),
    );
  }
  function choose(scope: Scope) {
    change(collect(), scope);
  }
  function changeChip(position: number, token: string) {
    const next = filters.map((part, index) => (index === position ? queryParts(token)[0] : part));
    change(searchText(next, input.current?.value ?? ""));
  }
  function openFilters() {
    setPanel({ query: collect() });
  }

  return (
    <div className="inbox-search">
      <SearchScope id={scopeId} {...{ view, box, workspace: space, choose }} />
      <div className="mail-search-controls">
        <SearchInput
          {...{ input, scopeId }}
          value={words}
          active={!!view.q}
          submit={(toggle) =>
            toggle
              ? void navigate(quickDestination(view, box.id, collect(), toggle))
              : change(collect())
          }
          clear={() => change("")}
        />

        <button
          type="button"
          className="quiet filters-toggle"
          aria-label="Filters"
          title="Filters"
          aria-haspopup="dialog"
          data-active={filters.length > 0 || undefined}
          onClick={openFilters}
        >
          <SlidersHorizontal size={17} />
          {filters.length > 0 && <span>{filters.length}</span>}
        </button>
      </div>
      {filters.length > 0 && (
        <FilterChips
          filters={filters}
          clear={() =>
            change(
              joinQuery(queryParts(input.current?.value ?? "").filter((part) => !isFilter(part))),
            )
          }
          edit={(position) => setPanel({ position })}
          remove={(token) => withoutFilter(view, box.id, parts, token)}
        />
      )}
      {panel &&
        createPortal(
          "query" in panel ? (
            <SearchFilters
              query={panel.query}
              terms
              apply={change}
              close={() => setPanel(undefined)}
            />
          ) : (
            <EditSearchFilter
              part={filters[panel.position]}
              replace={(token) => changeChip(panel.position, token)}
              close={() => setPanel(undefined)}
            />
          ),
          document.body,
        )}
    </div>
  );
}

function SearchInput({
  input,
  scopeId,
  value,
  active,
  submit,
  clear,
}: {
  input: RefObject<HTMLInputElement | null>;
  scopeId: string;
  value: string;
  active: boolean;
  submit: (toggle?: string) => void;
  clear: () => void;
}) {
  return (
    <form
      id="workspace-mail-search"
      className="mailsearch"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        const button = event.nativeEvent.submitter;
        submit(button?.getAttribute("value") ?? undefined);
      }}
    >
      <input
        ref={input}
        data-shortcut="/"
        type="search"
        name="q"
        maxLength={1024}
        aria-label="Search mailbox"
        aria-describedby={scopeId}
        placeholder="Search mail"
        defaultValue={value}
      />
      {active && (
        <button type="button" title="Clear search" aria-label="Clear search" onClick={clear}>
          <X size={15} />
        </button>
      )}
      <button type="submit" aria-label="Search" title="Search">
        <Search size={16} />
      </button>
    </form>
  );
}

function FilterChips({
  filters,
  clear,
  edit,
  remove,
}: {
  filters: QueryPart[];
  clear: () => void;
  edit: (index: number) => void;
  remove: (token: string) => ReturnType<typeof destination>;
}) {
  return (
    <div className="search-chips" role="group" aria-label="Active search filters">
      {filters.map((part, index) => {
        const label = chipLabel(part);
        return (
          <span className="search-chip" key={part.token}>
            <button
              type="button"
              title={label}
              aria-label={"Edit " + label}
              onClick={() => edit(index)}
            >
              {label}
            </button>
            <Link
              {...remove(part.token)}
              aria-label={"Remove filter " + part.token}
              title={"Remove " + label}
            >
              <X size={14} />
            </Link>
          </span>
        );
      })}
      <button className="quiet clear-filters" type="button" onClick={clear}>
        Clear filters
      </button>
    </div>
  );
}

const quickFilters = [
  ["Unread", "is:unread"],
  ["Starred", "is:starred"],
  ["Has attachments", "has:attachment"],
] as const;
function toggleFilter(query: string, token: string, folder?: string) {
  const terms = queryParts(query);
  if (
    folder &&
    !terms.some((t) => t.key === "in") &&
    !["search", "starred", "unread"].includes(folder)
  )
    terms.push(...queryParts("in:" + folder));
  if (
    (folder === "starred" || folder === "unread") &&
    !terms.some((t) => t.token === "is:" + folder)
  )
    terms.push(...queryParts("is:" + folder));
  const remaining = terms.filter((t) => t.token.toLowerCase() !== token);
  return remaining.length < terms.length
    ? joinQuery(remaining)
    : [joinQuery(terms), token].filter(Boolean).join(" ");
}
function quickDestination(view: MailView, box: string, query: string, token: string) {
  const q = toggleFilter(query, token, view.q ? undefined : view.folder || "inbox");
  // Once the last quick filter is removed, restore the ordinary folder view.
  const folder = /^in:(inbox|archive|spam|trash|sent|snoozed|follow-ups)$/.exec(q)?.[1];
  if (folder && (view.view !== "unified" || ["inbox", "sent"].includes(folder)))
    return destination({ ...view, box, folder, message: undefined, q: undefined });
  return destination({ ...view, box, folder: undefined, message: undefined, q: q || undefined });
}
export function QuickFilters({ view }: { view: MailView }) {
  const query =
    view.q || (view.folder === "unread" || view.folder === "starred" ? "is:" + view.folder : "");
  const active = new Set(queryParts(query).map((t) => t.token.toLowerCase()));
  return (
    <div className="quick-filters" role="group" aria-label="Quick filters">
      {quickFilters.map(([label, token]) => (
        <button
          type="submit"
          form="workspace-mail-search"
          value={token}
          key={token}
          aria-pressed={active.has(token)}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
