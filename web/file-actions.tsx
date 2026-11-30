import { useState } from "react";
import { Download, Eye } from "lucide-react";
import { isolatedFileLink } from "./file-links";

export function FileActions({
  box,
  id,
  file,
}: {
  box: string;
  id: string;
  file: { name: string; part: number; preview?: string | null };
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function open(preview: boolean) {
    const tab = preview ? window.open("about:blank", "_blank") : null;
    if (tab) tab.opener = null;
    setBusy(true);
    setError("");
    try {
      const action = preview ? "preview" : "attachments";
      const href = await isolatedFileLink(
        "mailboxes/" + box + "/" + action + "/" + id + "?part=" + file.part,
      );
      if (tab) tab.location.replace(href);
      else location.assign(href);
    } catch (failure) {
      tab?.close();
      setError(failure instanceof Error ? failure.message : "File unavailable");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <div className="file-library-actions">
        {file.preview && (
          <button
            type="button"
            className="quiet"
            aria-label={"Preview " + file.name}
            title="Preview"
            disabled={busy}
            onClick={() => void open(true)}
          >
            <Eye size={18} />
          </button>
        )}
        <button
          type="button"
          className="quiet"
          aria-label={"Download " + file.name}
          title="Download"
          disabled={busy}
          onClick={() => void open(false)}
        >
          <Download size={18} />
        </button>
      </div>
      {error && (
        <p role="alert" className="file-library-error">
          {error}
        </p>
      )}
    </>
  );
}
