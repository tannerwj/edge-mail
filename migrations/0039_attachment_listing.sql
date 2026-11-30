CREATE INDEX messages_with_files ON messages(mailbox_id,received_at DESC,id DESC)
WHERE attachment_count>0 AND folder NOT IN ('spam','trash');
