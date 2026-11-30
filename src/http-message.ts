import { attachments, calendarPreview } from "./ops/attachments";
import { formatted } from "./ops/formatted";
import { explain } from "./ops/message-explain";
import { reviewDraft, threadDrafts } from "./ops/drafts";
import { viewDraftRequest } from "./ops/draft-requests";
import { conversationClaim } from "./ops/conversation-claim";
import { archiveConversation } from "./ops/workspace-triage";
import { triage } from "./ops/triage";
import { Problem, type Bindings } from "./env";
import type { User } from "./ops/access";
import { eraseMessage } from "./ops/erasure";
import { leaveList } from "./ops/list-unsubscribe";
export function messageWrite(
  env: Bindings,
  user: User,
  box: string,
  action: string,
  id: string,
  data: Record<string, unknown>,
) {
  if (action === "archive-thread") return archiveConversation(env, user, box, id);
  if (action === "claims") return conversationClaim(env, user, box, id, data.action);
  if (action === "messages") return triage(env, user, box, [id], data);
  if (["erase", "unsubscribe"].includes(action))
    return action === "erase"
      ? eraseMessage(env, user, box, id, data.confirm)
      : leaveList(env, user.id, box, id, data.confirm);

  throw new Problem(404, "Unknown mailbox operation");
}

export function mailboxContent(
  env: Bindings,
  user: User,
  box: string,
  action: string,
  id: string,
  url: URL,
) {
  if (action === "explain") return explain(env, user, box, id);
  if (action === "calendar")
    return calendarPreview(env, user.id, box, id, url.searchParams.get("part"));
  if (action === "attachments" || action === "preview")
    return attachments(
      env,
      user.id,
      box,
      id,
      url.searchParams.get("part"),
      action === "preview" ? "preview" : undefined,
    );
  return formatted(env, user.id, box, id, url.origin, action === "images" ? "once" : undefined);
}
export function readDraftView(env: Bindings, user: User, box: string, action: string, id: string) {
  if (action === "draft-request") return viewDraftRequest(env, user, box, id);
  if (action === "draft-review") return reviewDraft(env, user, box, id);
  return threadDrafts(env, user, box, id);
}
