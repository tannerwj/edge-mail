import { Link } from "@tanstack/react-router";
import { useState } from "react";

export function AgentConnection() {
  const [status, setStatus] = useState("");
  const origin = window.location.origin;
  const mcp = origin + "/mcp";
  const config = JSON.stringify(
    { mcpServers: { "edge-mail": { type: "http", url: mcp } } },
    null,
    2,
  );
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setStatus("Copied.");
    } catch {
      setStatus("Select the text to copy it.");
    }
  }
  async function test(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const token = new FormData(form).get("token");
    if (typeof token !== "string") return;
    form.reset();
    setStatus("Checking connection…");
    try {
      const response = await fetch("/v1/mailbox_list", {
        method: "POST",
        redirect: "error",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: "{}",
      });
      if (!response.ok) throw Error("Connection failed (HTTP " + response.status + ").");
      const boxes: unknown = await response.json();
      if (!Array.isArray(boxes)) throw Error("Unexpected server response.");
      setStatus("Connected · " + boxes.length + (boxes.length === 1 ? " mailbox" : " mailboxes"));
    } catch (error) {
      setStatus(error instanceof Error ? error.message : "Connection failed.");
    }
  }
  return (
    <details>
      <summary>Connect an MCP or HTTP client</summary>
      <p>
        <code>{mcp}</code>{" "}
        <button type="button" onClick={() => void copy(mcp)}>
          Copy MCP URL
        </button>
      </p>
      <details>
        <summary>Connection examples</summary>
        <pre>{config}</pre>
        <button type="button" onClick={() => void copy(config)}>
          Copy MCP example
        </button>
        <p>
          The HTTP API uses POST requests with JSON arguments. Set the bearer token in your client’s
          secret store.
        </p>
        <pre>
          {"curl -X POST " +
            origin +
            '/v1/mailbox_list \\\n  -H "Authorization: Bearer $EDGE_MAIL_TOKEN" \\\n  -H "Content-Type: application/json" -d \'{}\''}
        </pre>
        <p>
          <code>{origin}/v1/openapi.json</code>{" "}
          <button type="button" onClick={() => void copy(origin + "/v1/openapi.json")}>
            Copy authenticated OpenAPI URL
          </button>
        </p>
      </details>
      <form className="agent-connection-test" onSubmit={(event) => void test(event)}>
        <label>
          Connection token
          <input type="password" name="token" autoComplete="off" required />
        </label>
        <button type="submit">Test connection</button>
      </form>
      <output aria-live="polite">{status}</output>
      {status.startsWith("Connected") && (
        <p>
          <Link to="/inboxes">Open mail to try a draft request</Link>
        </p>
      )}
    </details>
  );
}
