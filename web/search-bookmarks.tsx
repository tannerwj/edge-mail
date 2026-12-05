import { Link } from "@tanstack/react-router";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Bookmark, Tag } from "lucide-react";
import * as z from "zod/mini";
import { api, type Box } from "./api";
import type { MailDestination } from "./mail-destinations";
import { destination, type MailView } from "./navigation";

const schema = z.object({
  searches: z.array(z.object({ query: z.string(), id: z.string(), name: z.nullable(z.string()) })),
  labels: z.array(z.object({ label: z.string(), id: z.string() })),
});
const key = (box: string) => ["bookmarks", box];
const prefix = (box: string) => "shortcut:" + box + ":";
const shortcut = (
  box: Box,
  id: string,
  query: string,
  label?: string,
  name?: string | null,
): MailDestination => ({
  id: prefix(box.id) + id,
  label: name || label || query,
  icon: label ? Tag : Bookmark,
  detail: box.address,
  href: destination({ box: box.id, q: query }),
});

export function useMailShortcuts(
  boxes: Box[],
  current: Box | undefined,
  view: MailView,
  tracked: string[],
) {
  const selected = boxes.filter(
    (box) => box.id === current?.id || tracked.some((id) => id.startsWith(prefix(box.id))),
  );
  const client = useQueryClient();
  const results = useQuery({
    queryKey: ["mail-shortcuts", selected.map((box) => box.id)],
    queryFn: async () =>
      Promise.allSettled(
        selected.map((box) =>
          client.fetchQuery({
            queryKey: key(box.id),
            queryFn: async () =>
              schema.parse(await api("searches?" + new URLSearchParams({ box: box.id }))),
            staleTime: 15000,
          }),
        ),
      ),
    refetchInterval: 15000,
  });
  const entries = selected.map((box, index) => {
    const entry = results.data?.[index];
    const data = entry?.status === "fulfilled" ? entry.value : undefined;
    const labels = (data?.labels ?? []).filter(({ label }) => !label.includes('"'));
    const targets: MailDestination[] = [
      ...labels.map(({ id, label }) =>
        shortcut(
          box,
          id,
          'label:"' + label + '"',
          label,
          data?.searches.find((search) => search.id === id)?.name,
        ),
      ),
      ...(data?.searches ?? [])
        .filter(({ id }) => !labels.some((label) => label.id === id))
        .map(({ query, id, name }) =>
          shortcut(box, id, query, /^label:"([^"]+)"$/.exec(query)?.[1], name),
        ),
    ];
    return {
      box: box.id,
      data,
      targets: targets.map((item) => ({
        ...item,
        selected: view.box === box.id && view.q === item.href.params?.term?.slice(1),
      })),
    };
  });
  return {
    all: entries.flatMap(({ targets }) => targets),
    current: entries.find(({ box }) => box === current?.id),
  };
}

export function SearchBookmarks({
  box,
  query,
  bookmarks,
  pinned,
  hidden,
  onPin,
  inboxViews,
  showInInbox,
}: {
  box: string;
  query?: string;
  bookmarks?: ReturnType<typeof useMailShortcuts>["current"];
  pinned: string[];
  hidden: string[];
  inboxViews: string[];
  showInInbox: (id: string, show: boolean) => void;
  onPin: (id: string, include: boolean) => void;
}) {
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: async ({
      query: term,
      action,
      pin,
      name,
    }: {
      query: string;
      action: string;
      pin?: boolean;
      name?: string;
    }) => {
      const data = schema.parse(await api("searches", { box, query: term, action, name }));
      const item = data.searches.find((entry) => entry.query === term);
      if (pin && item) onPin(prefix(box) + item.id, true);
      if (action === "remove") {
        const old = bookmarks?.data?.searches.find((entry) => entry.query === term);
        if (old) {
          onPin(prefix(box) + old.id, false);
          if (inboxViews.includes(prefix(box) + old.id)) showInInbox(prefix(box) + old.id, false);
        }
      }
      client.setQueryData(key(box), data);
      void client.invalidateQueries({ queryKey: ["mail-shortcuts"] });
    },
  });
  const exists = bookmarks?.data?.searches.some((s) => s.query === query);
  const targets = bookmarks?.targets.filter((item) => !hidden.includes(item.id)) ?? [];
  function render(item: MailDestination) {
    const isPinned = pinned.includes(item.id);
    return (
      <div className="bookmark-item" key={item.id}>
        <Link {...item.href}>{item.label}</Link>
        <button
          type="button"
          className="quiet"
          aria-pressed={inboxViews.includes(item.id)}
          aria-label={"Show in inbox: " + item.label}
          title="Show in inbox"
          onClick={() => showInInbox(item.id, !inboxViews.includes(item.id))}
        >
          Show in inbox
        </button>
        <button
          type="button"
          className="quiet"
          aria-label={(isPinned ? "Unpin " : "Pin ") + item.label}
          disabled={save.isPending}
          onClick={() => {
            const term = item.href.params?.term?.slice(1);
            if (isPinned) onPin(item.id, false);
            else if (term) save.mutate({ query: term, action: "save", pin: true });
          }}
        >
          {isPinned ? "Unpin" : "Pin"}
        </button>
      </div>
    );
  }
  return (
    <nav className="bookmarks" aria-label="Mail shortcuts">
      <details>
        <summary>Labels</summary>
        {targets.filter((item) => item.icon === Tag).map(render)}
        <ShortcutForm
          label
          busy={save.isPending}
          submit={(term, name) => save.mutate({ query: term, name, action: "save", pin: true })}
        />
      </details>
      <details open={!!query || undefined}>
        <summary>Saved searches</summary>
        {targets.filter((item) => item.icon === Bookmark).map(render)}
        <ShortcutForm
          key={query}
          query={query}
          busy={save.isPending}
          submit={(term, name) => save.mutate({ query: term, name, action: "save", pin: true })}
        />
        {query && (
          <>
            <button
              disabled={save.isPending}
              onClick={() => save.mutate({ query, action: exists ? "remove" : "save" })}
            >
              {exists ? "Remove saved search" : "Save this search"}
            </button>
            <button
              disabled={save.isPending}
              onClick={() => save.mutate({ query, action: "save", pin: true })}
            >
              Save and pin search
            </button>
          </>
        )}
      </details>
      {save.error && <p role="alert">{save.error.message}</p>}
    </nav>
  );
}

function ShortcutForm({
  label = false,
  query,
  busy,
  submit,
}: {
  label?: boolean;
  query?: string;
  busy: boolean;
  submit: (query: string, name: string) => void;
}) {
  return (
    <details className="shortcut-editor">
      <summary>{label ? "+ New label" : "+ Saved view"}</summary>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          const form = event.currentTarget;
          const fields = new FormData(form);
          const name = formText(fields.get("name"));
          const term = formText(fields.get("query"));
          if (name && (label || term)) submit(label ? 'label:"' + name + '"' : term, name);
        }}
      >
        <label>
          {label ? "Name for this label" : "View name"}
          <input name="name" maxLength={80} required pattern={label ? '[^"]+' : undefined} />
        </label>
        {!label && (
          <label>
            Search query
            <input name="query" maxLength={1024} defaultValue={query} required />
          </label>
        )}
        <button type="submit" disabled={busy}>
          {label ? "Create and pin label" : "Save and pin view"}
        </button>
      </form>
    </details>
  );
}

const formText = (value: FormDataEntryValue | null) =>
  typeof value === "string" ? value.trim() : "";
