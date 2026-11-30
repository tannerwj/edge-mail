# Scheduled send retries

If you change a pending send time, an earlier request cannot move it again, even if you choose a time the send had before.

Run from the repository root with EveryState 0.4.1.

```sh
npx --yes everystate@0.4.1 -json -config docs/verification/schedule-retries/Original.cfg docs/verification/schedule-retries/ScheduleRetries.tla
npx --yes everystate@0.4.1 -json docs/verification/schedule-retries/ScheduleRetries.tla
node tests/schedule-retries.mjs
```

The first command exits 12. One editor changes time A to B. The request can still be retried after a lost response. An editor moves the send from B back to A. The first request then arrives again and moves the send to B under the old comparison in `rescheduleSend`. A timestamp can recur, so matching it does not establish which edit an operation observed.

The second command exhausts 899 distinct states (1,759 generated) and exits 0. The model covers one eligible pending send, three future times, up to three submitted edits, and up to two deliveries per edit in arbitrary order. Submission records the time and revision seen by the editor. Delivery represents one atomic D1 comparison and update. The model compares changes to the send time. A same-time write under the old code had no effect on that time. With the fix, a retry can read a matching recent result without writing again. The model does not cover time passing, alarm scheduling, dispatch, cancellation, permissions, or responses arriving in a different order. Those boundaries remain in the API and dispatch tests.

The HTTP regression exercises the same counterexample through the normal outbox endpoint in local Wrangler with disposable storage. It returned 200 and moved the time on the original implementation. With the fix it returns 409, retains the second choice, and records only two revision advances. Existing saved sends start at revision zero. Cached web clients must refresh before changing a send time.
