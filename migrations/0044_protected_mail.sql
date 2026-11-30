-- Ciphertext has its own lifecycle. It is excluded from application snapshots and exports.
CREATE TABLE protected_mail(
 id TEXT PRIMARY KEY,
 mailbox_id TEXT NOT NULL REFERENCES mailboxes(id) ON DELETE CASCADE,
 actor TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 payload TEXT NOT NULL CHECK(json_valid(payload)),
 lifetime INTEGER NOT NULL CHECK(lifetime IN (1,7,30)),
 expires_ms INTEGER NOT NULL,
 outbox_id TEXT REFERENCES outbox(id) ON DELETE CASCADE,
 attempts INTEGER NOT NULL DEFAULT 0,
 window_ms INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX protected_mail_expiring ON protected_mail(expires_ms);
