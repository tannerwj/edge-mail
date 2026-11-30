import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import * as z from "zod/mini";
import { api } from "./api";

const preview = z.object({
  scanned: z.number(),
  matches: z.array(z.object({ subject: z.string() })),
});
const name = "Label newsletters";
export function NewsletterRule({
  path,
  refresh,
  configured,
}: {
  path: string;
  refresh: () => void;
  configured: boolean;
}) {
  const [archive, setArchive] = useState(false);
  const update = useMutation({
    mutationFn: async (dry: boolean) => {
      const response = await api(path, {
        scope: "mailbox",
        revision: 0,
        dry_run: dry,
        document: {
          name,
          order: 100,
          enabled: true,
          stop: false,
          condition: { field: "list_id", op: "glob", value: "?*" },
          actions: [
            { kind: "label", value: "Newsletters" },
            ...(archive ? [{ kind: "archive" }] : []),
          ],
        },
      });
      if (!dry) return "Newsletter rule saved.";
      const result = preview.parse(response);
      return (
        "Matched " +
        result.matches.length +
        " of " +
        result.scanned +
        " recent messages." +
        (result.matches.length
          ? " " + result.matches.map((message) => message.subject).join(" · ")
          : "")
      );
    },
    onSuccess: (_, dry) => {
      if (!dry) refresh();
    },
  });
  const saved = configured || (update.isSuccess && !update.variables);
  return (
    <details className="newsletter-preset">
      <summary>Newsletter rule preset</summary>
      <p>
        Label incoming mail with a List-ID header as Newsletters. Review recent matches before
        saving.
      </p>
      <label>
        <input
          type="checkbox"
          checked={archive}
          disabled={saved || update.isPending}
          onChange={(e) => {
            setArchive(e.target.checked);
            update.reset();
          }}
        />{" "}
        Also skip the inbox
      </label>
      <div>
        <button type="button" disabled={update.isPending} onClick={() => update.mutate(true)}>
          Preview newsletter rule
        </button>{" "}
        <button
          type="button"
          disabled={saved || update.isPending}
          onClick={() => update.mutate(false)}
        >
          Save newsletter rule
        </button>
      </div>
      <p role="status">
        {update.data ?? (saved ? "Manage your newsletter rule in the list below." : "")}
      </p>
      {update.error && <p role="alert">{update.error.message}</p>}
    </details>
  );
}
