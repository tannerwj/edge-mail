import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { mailFixture } from "./mail-fixture.mjs";

const { origin, token, wrangler, state, start, json, request, sql, close } = await mailFixture();
const id = (n) => String(n).padStart(26, "0");
try {
  wrangler(["d1", "migrations", "apply", "DB", "--local", "--persist-to", state]);
  await start("owner@example.test");
  await json("/api/setup", { token });
  await json("/api/domains", { name: "mail.test" });
  const to = "team@mail.test";
  const { id: box } = await json("/api/mailboxes", { name: "Team", address: to });
  const base = "/api/mailboxes/" + box;
  const list = base + "/messages";
  const from = "sender@outside.test";
  const receipt = await fetch(
    origin + "/cdn-cgi/local/email?" + new URLSearchParams({ from, to }),
    {
      method: "POST",
      body: [
        "From: " + from,
        "To: " + to,
        "Subject: Project",
        "Message-ID: <project@outside.test>",
        "",
        "First message",
      ].join("\r\n"),
    },
  );
  assert.ok(receipt.ok, receipt.status + " " + (await receipt.text()));
  let root;
  for (let attempt = 0; attempt < 100 && !root; attempt++) {
    await delay(150);
    root = (await json(list)).messages[0]?.id;
  }
  assert.ok(root);
  // One real message with 101 older replies, then 50 other threads. Tie every
  // generated timestamp so the ID must break ties on both kinds of cursor.
  sql(`UPDATE messages SET is_read=1 WHERE id='${root}'`);
  sql(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<151)
    INSERT INTO messages(id,mailbox_id,content_hash,wire_id,synthetic,sender,subject,snippet,
      body_key,received_at,attachment_count,is_read,starred)
    SELECT printf('%026d',i),'${box}',i,i,0,'${from}','Project '||i,'','fixture',
      '2024-01-01T00:00:00.000Z',0,i!=1,i=1 FROM n`);
  sql(`INSERT INTO thread_members
    SELECT mailbox_id,id,CASE WHEN id<='${id(101)}' THEN '${root}' ELSE id END,'','',0
    FROM messages WHERE id!='${root}'`);

  for (const path of [
    list + "?group=thread",
    list + "?group=thread&q=subject:Project",
    "/api/inbox?folder=inbox",
  ]) {
    const first = await json(path);
    const [head] = first.messages;
    assert.equal(first.messages.length, 50);
    assert.equal(head.id, root);
    assert.equal(head.message_count, 102);
    assert.equal(head.is_read, 0);
    assert.equal(head.starred, 1);
    const last = await json(path + "&before=" + encodeURIComponent(first.next));
    assert.deepEqual(
      last.messages.map((row) => row.id),
      [id(102)],
    );
    assert.equal(last.next, null);
  }
  const match = await json(list + "?group=thread&q=First");
  assert.equal(match.messages.length, 1);
  assert.equal(match.messages[0].id, root);
  assert.equal(match.messages[0].message_count, 1);
  assert.equal(match.messages[0].starred, 0);
  const single = await json(list + "?before=" + encodeURIComponent((await json(list)).next));
  assert.equal(single.messages[0].id, id(102));
  const detail = await json(list + "/" + root);
  assert.equal(detail.conversation.length, 100);
  assert.equal(detail.latest_unread, id(1));
  assert.match(detail.conversation[0].snippet, /First message/);
  assert.equal(detail.conversation[0].sender_name, null);
  assert.equal(detail.deliveries.length, 1);
  assert.ok(!("raw_key" in detail.deliveries[0]) && !("body_key" in detail));
  const history = base + "/conversation/" + root;
  const older = await json(history + "?before=" + encodeURIComponent(detail.conversation_next));
  assert.deepEqual(
    older.conversation.map((row) => row.id),
    [id(2), id(1)],
  );
  assert.equal(older.conversation_next, null);
  for (const path of [list, history])
    assert.equal((await request(path + "?before=bad")).status, 400);

  // The newest message and the only unread/starred reply are individually snoozed.
  sql(`INSERT INTO message_wakes VALUES
    ('${root}','${box}',(unixepoch()+3600)*1000),('${id(1)}','${box}',(unixepoch()+3600)*1000)`);
  const grouped = list + "?group=thread";
  const page = await json(grouped);
  const [visible] = (await json(grouped + "&before=" + encodeURIComponent(page.next))).messages;
  assert.equal(visible.thread_id, root);
  assert.equal(visible.id, id(101));
  assert.equal(visible.message_count, 100);
  assert.equal(visible.is_read, 1);
  assert.equal(visible.starred, 0);

  await json("/api/users", { email: "other@example.test" });
  await start("other@example.test");
  assert.equal((await request(list + "/" + root)).status, 404);
  assert.deepEqual((await json(history)).conversation, []);
  assert.deepEqual((await json("/api/inbox")).messages, []);
  console.log(
    "PASS · tied inbox cursors, grouped search, unread beyond the first page and mailbox isolation",
  );
} finally {
  await close();
}
