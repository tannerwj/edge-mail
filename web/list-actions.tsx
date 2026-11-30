import { useEffect, useRef, useState, type ReactNode, type TouchEvent } from "react";
import { Archive, Clock3, Ellipsis, X } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api } from "./api";
import { listNotice, refreshMail } from "./triage-notice";

async function fileConversation(box: string, thread: string, archive: boolean) {
  const base = "mailboxes/" + box + "/";
  if (archive) {
    const { undo } = z
      .object({ undo: z.string() })
      .parse(await api(base + "archive-thread/" + thread, {}));
    listNotice({ text: "Conversation archived", undo });
  } else {
    const next = new Date();
    next.setDate(next.getDate() + 1);
    next.setHours(9, 0, 0, 0);
    const { revision } = z.object({ revision: z.string() }).parse(
      await api(base + "reminders", {
        action: "thread_snooze",
        at: next.getTime(),
        ids: [thread],
        list_snooze: true,
      }),
    );
    listNotice({
      text: "Snoozed until " + next.toLocaleString(),
      undo: revision,
      snooze: { box, thread },
    });
  }
}
export function ListActions({
  box,
  thread,
  children,
}: {
  box: string;
  thread: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false),
    [working, setWorking] = useState(false);
  const row = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !row.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside, true);
    return () => document.removeEventListener("pointerdown", closeOutside, true);
  }, [open]);
  const start = useRef<{ x: number; y: number } | null>(null),
    ignoreTap = useRef(0),
    busy = useRef(false);
  const client = useQueryClient();
  async function act(archive: boolean) {
    if (busy.current) return;
    busy.current = true;
    setWorking(true);
    setOpen(false);
    try {
      await fileConversation(box, thread, archive);
      await refreshMail(client);
    } catch (e) {
      listNotice({
        text: e instanceof Error ? e.message : "Could not update conversation",
        undo: "",
      });
    } finally {
      busy.current = false;
      setWorking(false);
    }
  }
  function begin(e: TouchEvent) {
    start.current = null;
    if (
      localStorage.getItem("edge-mail-list-swipes") !== "on" ||
      !matchMedia("(max-width: 760px)").matches ||
      e.touches.length !== 1 ||
      !(e.target instanceof Element) ||
      e.target.closest("button,input")
    )
      return;
    const t = e.touches[0];
    if (t.clientX > 24 && t.clientX < innerWidth - 24)
      start.current = { x: t.clientX, y: t.clientY };
  }
  function finish(e: TouchEvent) {
    const first = start.current;
    start.current = null;
    if (!first || e.touches.length || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - first.x,
      dy = e.changedTouches[0].clientY - first.y;
    if (Math.abs(dx) < 85 || Math.abs(dy) > 35) return;
    ignoreTap.current = Date.now() + 500;
    void act(dx > 0);
  }
  return (
    <div
      className="list-action-row"
      ref={row}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
      onTouchStart={begin}
      onTouchCancel={() => {
        start.current = null;
      }}
      onTouchEnd={finish}
      onClickCapture={(e) => {
        if (Date.now() < ignoreTap.current) {
          e.preventDefault();
          e.stopPropagation();
        }
      }}
    >
      {children}
      <button
        type="button"
        ref={trigger}
        className="row-more"
        title="Conversation actions"
        aria-label="Conversation actions"
        aria-expanded={open}
        disabled={working}
        onClick={() => setOpen((v) => !v)}
      >
        <Ellipsis size={18} />
      </button>
      {open && (
        <FileTools
          archive={() => void act(true)}
          snooze={() => void act(false)}
          close={() => {
            setOpen(false);
            trigger.current?.focus();
          }}
        />
      )}
    </div>
  );
}

function FileTools({
  archive,
  snooze,
  close,
}: {
  archive: () => void;
  snooze: () => void;
  close: () => void;
}) {
  return (
    <div className="row-actions" role="group" aria-label="File conversation">
      <button type="button" onClick={archive} aria-label="Archive conversation">
        <Archive size={15} /> Archive
      </button>
      <button
        type="button"
        title="Snooze until tomorrow at 9 AM"
        aria-label="Snooze until tomorrow at 9 AM"
        onClick={snooze}
      >
        <Clock3 size={15} /> Snooze
      </button>
      <button
        type="button"
        aria-label="Close conversation actions"
        className="quiet"
        onClick={close}
      >
        <X size={16} />
      </button>
    </div>
  );
}
