import { useState } from "react";
import { parseSearch } from "../src/search";
import { chipLabel, isFilter, joinQuery, queryParts, type QueryPart } from "./query-parts";
import { WorkspaceDialog } from "./workspace-dialog";

const fields = ["from", "to", "subject", "is", "has", "after", "before", "in", "label"] as const;
type Name = (typeof fields)[number];
const folders = ["inbox", "sent", "archive", "spam", "trash", "snoozed", "follow-ups", "anywhere"];
function filterFields(parts: QueryPart[]) {
  const values: Partial<Record<Name, string>> = {};
  const remaining = parts.filter((part) => {
    const name = fields.find((field) => field === part.key);
    if (!name || part.negative || values[name] !== undefined) return true;
    const value = String(part.value);
    values[name] = name === "after" || name === "before" ? value.slice(0, 10) : value;
    return false;
  });
  return { values, remaining };
}

function withFilters(data: FormData, remaining: QueryPart[]) {
  const added = fields.flatMap((key) => {
    const value = data.get(key);
    if (typeof value !== "string" || !value.trim()) return [];
    const quoted = ["from", "to", "subject", "label"].includes(key);
    return [key + ":" + (quoted ? '"' + value.trim() + '"' : value)];
  });
  const terms = data.get("terms");
  return [typeof terms === "string" ? terms.trim() : joinQuery(remaining), ...added]
    .filter(Boolean)
    .join(" ");
}

type Props = {
  terms?: boolean;
  query: string;
  apply: (query: string) => void;
  close: () => void;
};

export function SearchFilters({ query, apply, close, terms }: Props) {
  const parts = queryParts(query);
  const { values, remaining } = filterFields(parts);
  const [error, setError] = useState("");
  return (
    <WorkspaceDialog title="Search filters" compact onClose={close}>
      <form
        className="search-filter-form"
        aria-label="Search filters"
        onSubmit={(event) => {
          event.preventDefault();
          try {
            const next = withFilters(new FormData(event.currentTarget), remaining);
            parseSearch(next);
            apply(next);
          } catch {
            setError("Check the search terms or remove a filter.");
          }
        }}
      >
        {terms && (
          <label>
            Search terms
            <input
              type="search"
              name="terms"
              maxLength={1024}
              defaultValue={joinQuery(remaining)}
            />
          </label>
        )}
        <div className="filter-grid">
          <label>
            From <input name="from" defaultValue={values.from} pattern={'[^"]*'} />
          </label>
          <label>
            To <input name="to" defaultValue={values.to} pattern={'[^"]*'} />
          </label>
          <label className="filter-wide">
            Subject <input name="subject" defaultValue={values.subject} pattern={'[^"]*'} />
          </label>
          <label>
            Message status
            <select name="is" defaultValue={values.is ?? ""}>
              <option value="">Any status</option>
              <option value="unread">Unread</option>
              <option value="read">Read</option>
              <option value="starred">Starred</option>
            </select>
          </label>
          <label className="filter-attachment">
            <input
              type="checkbox"
              name="has"
              value="attachment"
              defaultChecked={values.has === "attachment"}
            />
            Has attachment
          </label>
        </div>
        <details
          open={Boolean(values.after || values.before || values.in || values.label) || undefined}
        >
          <summary>Dates, folder & label</summary>
          <div className="filter-grid">
            <label>
              On or after <input type="date" name="after" defaultValue={values.after} />
            </label>
            <label>
              Before <input type="date" name="before" defaultValue={values.before} />
            </label>
            <label>
              Folder
              <select name="in" defaultValue={values.in ?? ""}>
                <option value="">Default folders</option>
                {folders.map((folder) => (
                  <option key={folder} value={folder}>
                    {folder[0].toUpperCase() + folder.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Label <input name="label" defaultValue={values.label} pattern={'[^"]*'} />
            </label>
          </div>
        </details>
        {error && <p role="alert">{error}</p>}
        <footer>
          {parts.some(isFilter) && (
            <button
              type="button"
              className="quiet"
              onClick={() => apply(joinQuery(parts.filter((part) => !isFilter(part))))}
            >
              Clear filters
            </button>
          )}
          <button type="submit">Apply filters</button>
        </footer>
      </form>
    </WorkspaceDialog>
  );
}

const choices: Record<string, string[]> = {
  is: ["read", "unread", "starred"],
  has: ["attachment"],
  in: folders,
};
const date = (key: string) => key === "after" || key === "before";
export function EditSearchFilter({
  part,
  replace,
  close,
}: {
  part: QueryPart;
  replace: (token: string) => void;
  close: () => void;
}) {
  const [error, setError] = useState("");
  const raw = part.token.slice(part.token.indexOf(":") + 1).replace(/^"|"$/g, "");
  return (
    <WorkspaceDialog compact title="Edit filter" onClose={close}>
      <form
        className="search-filter-form"
        onSubmit={(event) => {
          event.preventDefault();
          const field = new FormData(event.currentTarget).get("value");
          const value = typeof field === "string" ? field.trim() : "";
          const token = (part.negative ? "-" : "") + part.key + ':"' + value + '"';
          try {
            if (parseSearch(token).length !== 1) throw Error();
            replace(token);
          } catch {
            setError("Enter a valid filter value.");
          }
        }}
      >
        <label>
          <span>{chipLabel(part)}</span>
          {choices[part.key] ? (
            <select name="value" aria-label="Filter value" defaultValue={raw.toLowerCase()}>
              {choices[part.key].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          ) : (
            <input
              name="value"
              type={date(part.key) ? "date" : "text"}
              aria-label="Filter value"
              defaultValue={raw}
              required
            />
          )}
        </label>
        {error && <p role="alert">{error}</p>}
        <footer>
          <button type="submit">Apply filter</button>
        </footer>
      </form>
    </WorkspaceDialog>
  );
}
