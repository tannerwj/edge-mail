import { parseSearch, type SearchTerm } from "../src/search";

export type QueryPart = SearchTerm & { token: string };
export function queryParts(query: string): QueryPart[] {
  const tokens: string[] = [];
  try {
    return parseSearch(query, 0, tokens).map((term, index) => ({ ...term, token: tokens[index] }));
  } catch {
    return query.trim()
      ? [{ key: "text", value: query, token: query.trim(), negative: false }]
      : [];
  }
}
export const isFilter = (part: QueryPart) => part.key !== "text";

export function joinQuery(parts: QueryPart[]) {
  return parts.map(({ token }) => token).join(" ");
}

const names: Record<string, string> = {
  with: "Mail with",
  from: "From",
  to: "To",
  cc: "Cc",
  subject: "Subject",
  domain: "Sender domain",
  label: "Label",
  after: "From date",
  before: "Before",
  in: "Folder",
  older_than: "Older than",
  newer_than: "Newer than",
  larger: "Larger than",
};
const title = (value: string) => value[0]?.toUpperCase() + value.slice(1);
export function chipLabel(part: QueryPart) {
  const { key, negative, token } = part;
  const value = token.slice(token.indexOf(":") + 1).replace(/^"|"$/g, "");
  const label =
    key === "has"
      ? "Has attachment"
      : key === "is"
        ? title(value)
        : (names[key] ?? key) + ": " + (key === "in" ? title(value) : value);
  return (negative ? "Exclude " : "") + label;
}

export function searchText(parts: QueryPart[], input: string) {
  const tokens = queryParts(input);
  const fields = new Set(tokens.filter(isFilter).map(({ key }) => key));
  return joinQuery([...tokens, ...parts.filter((part) => isFilter(part) && !fields.has(part.key))]);
}
