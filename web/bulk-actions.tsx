import { Archive, Trash2 } from "lucide-react";
import React, { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { fileMessages, refreshMail } from "./triage-notice";

export function useSelection(loaded: string[]) {
  const [ids, setIds] = useState<string[]>([]);
  const anchor = useRef<string | undefined>(undefined);
  function close() {
    anchor.current = undefined;
    setIds([]);
  }
  function toggle(id: string, extend: boolean) {
    const first = anchor.current ? loaded.indexOf(anchor.current) : -1;
    const last = loaded.indexOf(id);
    if (extend && first >= 0 && last >= 0) {
      const range = loaded.slice(Math.min(first, last), Math.max(first, last) + 1);
      setIds((old) => [...new Set([...old, ...range])].slice(0, 200));
      return;
    }
    anchor.current = id;
    setIds((old) =>
      old.includes(id)
        ? old.filter((value) => value !== id)
        : old.length < 200
          ? [...old, id]
          : old,
    );
  }
  return { ids, setIds, active: ids.length > 0, close, toggle };
}

export function BulkActions({
  selection,
  loaded,
}: {
  selection: ReturnType<typeof useSelection>;
  loaded: string[];
}) {
  const client = useQueryClient();
  const [label, setLabel] = useState("");
  const save = useMutation({
    mutationFn: (data: { field: string; value: string | boolean }) =>
      fileMessages(selection.ids, data.field, data.value),
    onSuccess: async () => {
      selection.close();
      await refreshMail(client);
    },
  });
  return (
    <fieldset className="bulk-actions" disabled={save.isPending}>
      <legend>{selection.ids.length} selected</legend>
      <button type="button" className="quiet" onClick={selection.close}>
        Clear
      </button>
      <button
        className="quiet bulk-icon"
        aria-label="Archive selected"
        title="Archive selected"
        onClick={() => save.mutate({ field: "folder", value: "archive" })}
      >
        <Archive size={17} />
      </button>
      <button
        className="quiet bulk-icon"
        aria-label="Move selected to Trash"
        title="Move selected to Trash"
        onClick={() => save.mutate({ field: "folder", value: "trash" })}
      >
        <Trash2 size={17} />
      </button>
      <details className="bulk-more">
        <summary>More actions</summary>
        <div>
          <button
            type="button"
            className="quiet"
            onClick={() =>
              selection.setIds([...new Set([...selection.ids, ...loaded])].slice(0, 200))
            }
          >
            Select loaded messages
          </button>
          <button className="quiet" onClick={() => save.mutate({ field: "is_read", value: true })}>
            Mark selected read
          </button>
          <button className="quiet" onClick={() => save.mutate({ field: "is_read", value: false })}>
            Mark selected unread
          </button>
          <label>
            Label for selected messages
            <input
              value={label}
              maxLength={80}
              onChange={(event) => setLabel(event.target.value)}
            />
          </label>
          <button
            disabled={!label.trim()}
            onClick={() => save.mutate({ field: "label", value: label.trim() })}
          >
            Apply label
          </button>
        </div>
      </details>
      {selection.ids.length === 200 && <p role="status">Selection limit reached (200 messages).</p>}
      {save.error && <p role="alert">{save.error.message}</p>}
    </fieldset>
  );
}
