import { Search, SlidersHorizontal, X } from "lucide-react";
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
      <div className="mail-search-controls">
        <SearchInput
          {...{ input, scopeId }}
          value={words}
          active={!!view.q}
          submit={() => change(collect())}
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
      <div className="search-tools">
        <SearchScope id={scopeId} {...{ view, box, workspace: space, choose }} />
        {filters.length > 0 && (
          <button
            type="button"
            className="quiet clear-filters"
            onClick={() =>
              change(
                joinQuery(queryParts(input.current?.value ?? "").filter((part) => !isFilter(part))),
              )
            }
          >
            Clear filters
          </button>
        )}
      </div>
      {filters.length > 0 && (
        <FilterChips
          filters={filters}
          edit={(position) => setPanel({ position })}
          remove={(token) => withoutFilter(view, box.id, parts, token)}
        />
      )}
      {panel &&
        ("query" in panel ? (
          <SearchFilters query={panel.query} apply={change} close={() => setPanel(undefined)} />
        ) : (
          <EditSearchFilter
            part={filters[panel.position]}
            replace={(token) => changeChip(panel.position, token)}
            close={() => setPanel(undefined)}
          />
        ))}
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
  submit: () => void;
  clear: () => void;
}) {
  return (
    <form
      className="mailsearch"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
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
        placeholder="Search messages"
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
  edit,
  remove,
}: {
  filters: QueryPart[];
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
    </div>
  );
}
