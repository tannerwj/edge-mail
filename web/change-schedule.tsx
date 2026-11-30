import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Clock3 } from "lucide-react";
import { api } from "./api";
import { TimePresets } from "./time-presets";
import { WorkspaceDialog } from "./workspace-dialog";

type Schedule = { box: string; id: string; due: number; revision: number };

export function ChangeSchedule(schedule: Schedule) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="quiet" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Clock3 size={16} /> Change time
      </button>
      {open && <ScheduleEditor {...schedule} close={() => setOpen(false)} />}
    </>
  );
}

function ScheduleEditor({
  box,
  id,
  due,
  revision,
  close,
}: Schedule & { close: () => void }) {
  const client = useQueryClient();
  const [time, setTime] = useState(() => {
    const date = new Date(due);
    return new Date(due - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });
  const [expectedRevision] = useState(revision);
  const save = useMutation({
    mutationFn: () =>
      api("mailboxes/" + box + "/outbox/" + id, {
        action: "reschedule",
        scheduledFor: new Date(time).getTime(),
        expectedRevision,
      }),
    onSuccess: close,
    onSettled: () => client.invalidateQueries({ queryKey: ["outbox"] }),
  });
  return (
    <WorkspaceDialog title="Change send time" compact onClose={close}>
      <form
        className="schedule-picker"
        onSubmit={(event) => {
          event.preventDefault();
          save.mutate();
        }}
      >
        <TimePresets choose={setTime} selected={time} />
        <label>
          Send at (local time)
          <input
            type="datetime-local"
            value={time}
            required
            onChange={(event) => setTime(event.target.value)}
          />
        </label>
        {save.error && <p role="alert">{save.error.message}</p>}
        <footer className="schedule-actions">
          <button disabled={save.isPending}>Save time</button>
        </footer>
      </form>
    </WorkspaceDialog>
  );
}
