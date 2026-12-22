const DEFAULT_GRAPH_VERSION = "v26.0";
const SEND_TIMEOUT_MS = 8_000;

export class MetaSendError extends Error {
  constructor(code, { status, requestId, cause } = {}) {
    super(code, { cause }); this.name = "MetaSendError"; this.code = code; this.status = status; this.requestId = requestId;
  }
}

export function allowedAccount(channel, pageId, env) {
  if (channel === "instagram") return /^[1-9]\d+$/.test(pageId) && pageId === env.META_INSTAGRAM_ACCOUNT_ID?.trim();
  return channel === "messenger" && Boolean(pageId) && (!env.META_PAGE_ID || pageId === env.META_PAGE_ID.trim());
}

export async function sendMessengerText({ channel = "messenger", pageId, recipientId, text, accessToken, graphVersion = DEFAULT_GRAPH_VERSION, fetchImpl = fetch }) {
  if (!recipientId || !text || !accessToken) throw new MetaSendError("meta_send_not_configured");
  const ig = channel === "instagram";
  if ((!ig && channel !== "messenger") || (ig && !/^[1-9]\d+$/.test(pageId)) || !/^v\d+\.\d+$/.test(graphVersion)) {
    throw new MetaSendError("meta_send_not_configured");
  }
  const url = ig ? `https://graph.instagram.com/${graphVersion}/${pageId}/messages`
    : `https://graph.facebook.com/${graphVersion}/me/messages`;
  let response;
  try {
    response = await fetchImpl(url, {
      method: "POST", redirect: "error",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ recipient: { id: recipientId }, ...(ig ? {} : { messaging_type: "RESPONSE" }), message: { text } }),
      signal: AbortSignal.timeout(SEND_TIMEOUT_MS)
    });
  } catch (cause) { throw new MetaSendError("meta_send_unavailable", { cause }); }
  if (!response.ok) throw new MetaSendError("meta_send_failed", {
    status: response.status,
    requestId: response.headers?.get?.("x-fb-trace-id") || undefined
  });
  return { sent: true };
}
