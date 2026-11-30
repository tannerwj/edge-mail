import { Search, X } from "lucide-react";
import { useState } from "react";

export function useWorkFilter() {
  const [value, setValue] = useState("");
  const needle = value.trim().toLowerCase();
  return {
    active: !!needle,
    input: { value, change: setValue },
    match: (...fields: (string | null | undefined)[]) =>
      fields.join(" ").toLowerCase().includes(needle),
  };
}

export function WorkFilter({ value, change }: { value: string; change: (value: string) => void }) {
  return (
    <div className="mailsearch work-filter">
      <Search size={16} aria-hidden="true" />
      <input
        type="search"
        aria-label="Filter this list"
        placeholder="Filter this list"
        value={value}
        onChange={(event) => change(event.target.value)}
      />
      {value && (
        <button
          type="button"
          aria-label="Clear list filter"
          title="Clear list filter"
          onClick={() => change("")}
        >
          <X size={16} />
        </button>
      )}
    </div>
  );
}
