import { lazy, startTransition, Suspense, useEffect, useId, useRef, useState } from "react";
import { InlineTemplate, templateToken, type TemplateTrigger } from "./inline-template";
import type { Draft } from "./draft-state";

const loadEditor = () => import("./rich-editor");
const RichEditor = lazy(loadEditor);
type Body = Pick<Draft["content"], "body" | "rich" | "format">;

export function Formatting({
  box,
  value,
  showTools,
  change,
}: {
  box: string;
  value: Body;
  showTools: boolean;
  change: (value: Body) => void;
}) {
  const [trigger, setTrigger] = useState<TemplateTrigger>();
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

  function suggestPlain(el: HTMLTextAreaElement) {
    const end = el.selectionEnd;
    const token = el.selectionStart === end && templateToken(el.value.slice(0, end));
    if (!token) return setTrigger(undefined);
    setTrigger({
      token,
      insert: (body) => {
        if (el.selectionEnd !== end || !el.value.slice(0, end).endsWith(token)) return;
        const start = end - token.length;
        if (el.value.length - token.length + body.length > el.maxLength) return;
        el.setRangeText(body, start, end, "end");
        change({ body: el.value });
        el.focus();
      },
    });
  }
  return (
    <InlineTemplate box={box} trigger={trigger} dismiss={() => setTrigger(undefined)}>
      <Suspense>
        {editor ? (
          <RichEditor
            value={value}
            suggest={setTrigger}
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
              onSelect={(e) => suggestPlain(e.currentTarget)}
              onChange={(e) => {
                change({ body: e.target.value });
                suggestPlain(e.currentTarget);
              }}
            />
          </>
        )}
      </Suspense>
    </InlineTemplate>
  );
}
