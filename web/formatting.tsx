import { lazy, startTransition, Suspense, useEffect, useId, useRef, useState } from "react";
import type { Draft } from "./draft-state";

const loadEditor = () => import("./rich-editor");
const RichEditor = lazy(loadEditor);
type Body = Pick<Draft["content"], "body" | "rich" | "format">;

export function Formatting({
  value,
  showTools,
  change,
}: {
  value: Body;
  showTools: boolean;
  change: (value: Body) => void;
}) {
  const bodyId = useId();
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [editor, setEditor] = useState<{ selection?: [number, number] } | undefined>(
    value.rich || value.format ? {} : undefined,
  );
  useEffect(() => {
    void loadEditor().catch(() => {});
  }, []);
  useEffect(() => {
    if (editor || !(showTools || value.rich || value.format)) return;
    const current = textarea.current;
    const selection: [number, number] | undefined =
      showTools && current ? [current.selectionStart, current.selectionEnd] : undefined;
    startTransition(() => setEditor({ selection }));
  }, [showTools, value.rich, value.format, editor]);

  return (
    <Suspense>
      {editor ? (
        <RichEditor
          value={value}
          toolbar={showTools}
          selection={editor.selection}
          change={change}
        />
      ) : (
        <>
          <label htmlFor={bodyId} className="compose-message-label">
            Message
          </label>
          <textarea
            id={bodyId}
            ref={textarea}
            value={value.body}
            maxLength={130000}
            rows={10}
            placeholder="Write a message…"
            onChange={(e) => change({ body: e.target.value })}
          />
        </>
      )}
    </Suspense>
  );
}
