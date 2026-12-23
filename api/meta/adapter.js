import { consumeProbe, IG_TEST_HOLD } from "../../ai-core/front-desk/ig-setup.js";
import { createHash } from "node:crypto";
import { answerGuestMessage } from "../../ai-core/index.js";
import { answerWithConversation } from "../../ai-core/conversation/runtime.js";
import { metaConversationId } from "../../ai-core/conversation/record.js";
import { performAuthorizedHandoff } from "../../ai-core/handoff-service.js";
import { allowedAccount, sendMessengerText } from "./client.js";
import { frontDeskService, preserveHumanHold } from "../../ai-core/front-desk/service.js";
import { aiMessage } from "../../ai-core/message-identity.js";

const DEDUPE_TTL_MS = 24 * 60 * 60_000;
const safeId = value => createHash("sha256").update(String(value)).digest("hex").slice(0, 16);

export function messengerEvents(payload, env = process.env, now = Date.now()) {
  const channel = payload?.object === "instagram" ? "instagram" : payload?.object === "page" ? "messenger" : null;
  if (!channel || !Array.isArray(payload.entry)) return [];
  return payload.entry.flatMap(entry => {
    const pageId = String(entry?.id || "");
    if (!allowedAccount(channel, pageId, env) || !Array.isArray(entry?.messaging)) return [];
    return entry.messaging.filter(event => {
      const time = event?.timestamp;
      return event?.recipient?.id === pageId && Number.isSafeInteger(time) &&
        time <= now + 30000 && now - time < DEDUPE_TTL_MS;
    }).map(event => ({ channel, pageId, event }));
  });
}

export async function processMetaEvent({ event, pageId, channel = "messenger" }, {
  conversationService, hmacSecret, accessToken, graphVersion, fetchImpl = fetch,
  answer = answerGuestMessage, send = sendMessengerText, logger = console, env = process.env, desk: suppliedDesk
} = {}) {
  let message = event?.message;
  const sender = event?.sender?.id;
  if (!allowedAccount(channel, pageId, env) || typeof sender !== "string" || !sender || sender === pageId ||
      !message || message.is_echo || message.is_self || message.is_deleted || event.is_self ||
      typeof message.text !== "string" || !message.text.trim() || typeof message.mid !== "string" || !message.mid) {
    return { outcome: "ignored" };
  }
  const ig = channel === "instagram";
  const tester = ig ? env.META_INSTAGRAM_TEST_SENDER_ID : env.META_PAGE_TEST_SENDER_ID;
  const probeMode = ig && tester === IG_TEST_HOLD;
  if (ig && /^HM-(REVIEW|DEMO)-/.test(message.text)) {
    if (!probeMode || !conversationService?.store || !hmacSecret) return {outcome:"ignored"};
    const desk = suppliedDesk === undefined ? frontDeskService(conversationService,env) : suppliedDesk;
    if (!desk) return {outcome:"ignored"};
    const {reviewDM} = await import("../../ai-core/front-desk/ig-review.js");
    return reviewDM({store:desk.store,env,event,send,fetchImpl});
  }
  if (probeMode && !message.text.startsWith("HM-IG-")) return { outcome: "ignored" };
  if (!probeMode && tester && sender !== tester.trim()) return { outcome: "ignored" };
  if (ig && !probeMode && message.text.startsWith("HM-IG-")) return { outcome: "ignored" };
  if (ig) accessToken = env.META_INSTAGRAM_ACCESS_TOKEN?.trim();
  if (!conversationService?.store || !hmacSecret || !accessToken) throw new Error("meta_not_configured");

  const desk = suppliedDesk === undefined ? frontDeskService(conversationService, { ...env, CONVERSATION_HMAC_SECRET: hmacSecret }) : suppliedDesk;
  if (probeMode) {
    if (!desk || !env.META_INSTAGRAM_APP_SECRET?.trim()) return { outcome: "ignored" };
    const question = await consumeProbe(desk.store, env, message.text.trim());
    if (!question) return { outcome: "ignored" };
    // A valid challenge alone is insufficient. Fail closed on profile errors.
    if (!/^[1-9]\d{0,30}$/.test(sender)) return { outcome: "ignored" };
    try {
      const profile = await fetchImpl("https://graph.instagram.com/v26.0/" + sender + "?fields=id,username", {
        headers: { Authorization: "Bearer " + accessToken }, redirect: "error", signal: AbortSignal.timeout(4000)
      });
      const user = await profile.json();
      if (!profile.ok || user?.error || user?.id !== sender || user?.username !== "glen9995") {
        logger.info?.("[ig-probe] profile_unverified");
        return { outcome: "ignored" };
      }
    } catch {
      logger.info?.("[ig-probe] profile_unavailable");
      return { outcome: "ignored" };
    }
    message = { ...message, text: question };
  }
  const conversationId = metaConversationId({ platform: channel, pageId, senderId: event.sender.id }, hmacSecret);
  const messageId = safeId(message.mid);
  let claimed;
  try { claimed = await conversationService.store.claimIdempotencyKey(`meta:${channel}`, messageId, DEDUPE_TTL_MS); }
  catch (cause) { throw new Error("meta_memory_unavailable", { cause }); }
  if (!claimed) {
    logger.info?.("[meta] event", { channel, eventType: "text", conversationId, messageId, dedupe: "hit" });
    return { outcome: "duplicate" };
  }

  logger.info?.("[meta] event", { channel, eventType: "text", conversationId, messageId, dedupe: "miss" });
  if (desk) return desk.incoming({
    id: conversationId, channel, message: message.text,
    route: { channel, pageId, recipientId: event.sender.id, lastInboundAt: event.timestamp },
    generate: mayAct => answerWithConversation({ id: conversationId, channel, message: message.text, service: conversationService, answer, handoffService: performAuthorizedHandoff, beforeExternalAction: mayAct, deferPersistence: true }),
    send: text => send({ channel, pageId, recipientId: event.sender.id, text: aiMessage(text), accessToken, graphVersion, fetchImpl })
  });
  if (await preserveHumanHold({ conversations: conversationService, id: conversationId, channel, message: message.text, env })) return { outcome: "human", conversationId };
  const result = await answerWithConversation({ id: conversationId, channel, message: message.text, service: conversationService, answer, handoffService: performAuthorizedHandoff });
  if (!result.durable) throw new Error("meta_memory_unavailable", { cause: result.memoryError });
  await send({ channel, pageId, recipientId: event.sender.id, text: aiMessage(result.answer), accessToken, graphVersion, fetchImpl });
  logger.info?.("[meta] reply", { channel, conversationId, messageId, memoryWrite: true, send: "success" });
  return { outcome: "replied", conversationId };
}
