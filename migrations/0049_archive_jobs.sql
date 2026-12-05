CREATE TABLE archive_jobs (
 id TEXT PRIMARY KEY, mailbox_id TEXT NOT NULL, actor TEXT NOT NULL, name TEXT NOT NULL,
 batch TEXT, digest TEXT NOT NULL, size INTEGER NOT NULL, kind TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'uploading',
 uploaded INTEGER NOT NULL DEFAULT 0, cursor INTEGER NOT NULL DEFAULT 0, imported INTEGER NOT NULL DEFAULT 0,
 skipped INTEGER NOT NULL DEFAULT 0, failed INTEGER NOT NULL DEFAULT 0, error TEXT,
 attempts INTEGER NOT NULL DEFAULT 0, lease INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, cleaned INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX archive_resume ON archive_jobs(mailbox_id,actor,digest,kind) WHERE state='uploading';
CREATE INDEX archive_batch ON archive_jobs(mailbox_id,actor,batch);
CREATE INDEX archive_sweep ON archive_jobs(state,updated);
