import { useQuery } from "@tanstack/react-query";
import { useState, type KeyboardEvent, type ReactNode } from "react";
import { api } from "./api";
import { templateList } from "./composer-library";

export type TemplateTrigger = {
  token: string;
  insert: (body: string) => void;
};
export function templateToken(prefix: string) {
  return prefix.match(/(?:^|\s)(;[\p{L}\p{N}_-]*)$/u)?.[1];
}

export function InlineTemplate({
  box,
  trigger,
  dismiss,
  children,
}: {
  box: string;
  trigger?: TemplateTrigger;
  dismiss: () => void;
  children: ReactNode;
}) {
  const [active, setActive] = useState(0);
  const query = useQuery({
    queryKey: ["compose-library", box, "Templates", ""],
    queryFn: async () => ({
      ...templateList.parse(await api("mailboxes/" + box + "/library")),
      contacts: [],
    }),
    enabled: !!trigger,
  });
  const term = trigger?.token.slice(1).toLowerCase();
  const matches =
    term === undefined
      ? []
      : (query.data?.templates.filter((t) => t.name.toLowerCase().includes(term)).slice(0, 6) ??
        []);
  const index = Math.min(active, matches.length - 1);
  function choose(i: number) {
    trigger?.insert(matches[i].body);
    dismiss();
  }
  function keys(e: KeyboardEvent) {
    if (!matches.length || e.nativeEvent.isComposing) return;
    if (!["Escape", "ArrowUp", "ArrowDown", "Enter"].includes(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.key === "Escape") dismiss();
    else if (e.key === "Enter") choose(index);
    else setActive((index + matches.length + (e.key === "ArrowDown" ? 1 : -1)) % matches.length);
  }
  return (
    <div
      className="inline-template"
      onKeyDownCapture={keys}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) dismiss();
      }}
    >
      {children}
      {matches.length > 0 && (
        <div className="template-suggestions" role="listbox" aria-label="Saved replies">
          {matches.map((item, i) => (
            <button
              type="button"
              role="option"
              aria-selected={index === i}
              key={item.id}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(i)}
            >
              <strong>{item.name}</strong>
              <small>{item.body}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
