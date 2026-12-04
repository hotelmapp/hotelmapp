import { VOICE_OPTIONS } from "../voice-assistant.js";
import { groundedKnowledgePrompt } from "../ai-core/knowledge.js";
import { styledInstructions } from "../ai-core/hospitality-personality.js";
import { decideHandoff } from "../ai-core/handoff.js";
import { opaqueConversationId } from "../ai-core/conversation/record.js";
import { configuredConversationService } from "../ai-core/conversation/runtime.js";
import { knowledgeGroundingInstructions } from "../ai-core/knowledge-grounding.js";
import { temporalContextPrompt, temporalContextProvider } from "../ai-core/temporal-context.js";

export { decideHandoff };

const CLIENT_SECRETS_URL = "https://api.openai.com/v1/realtime/client_secrets";
export const config = { maxDuration: 15 };

function sendError(res, status, code, message, diagnostic = {}) {
  return res.status(status).json({ error: message, diagnostic: { source: "realtime", code, ...diagnostic } });
}

// `/v1/realtime/client_secrets` currently returns `value` at the top level.
// Accept the earlier session response shape too, so a staged API rollout cannot
// leave Preview completely unable to start voice sessions.
export function ephemeralCredential(body) {
  return typeof body?.value === "string" ? body.value
    : typeof body?.client_secret?.value === "string" ? body.client_secret.value
      : "";
}

export function voiceInstructions(temporalContext = temporalContextProvider.getContext()) {
  return `${styledInstructions("voice")}

${temporalContextPrompt(temporalContext)}

${knowledgeGroundingInstructions()}

# 語音說話方式
- 像隔著櫃檯和一位旅客說話：一般詢問用溫暖、清楚、帶一點笑意的語氣；說明限制時放柔聲音，說清楚可行的替代做法；聽到客訴、故障、付款疑慮或急事時，收起笑意，平穩地回應對方的困擾再說下一步。不模仿客服 IVR、主播、朗讀機或 TTS，也不自稱真人。
- 用從容但不拖慢的語速，按意思分短句，換重點時短暫停頓；時間、金額、日期和地址要清楚念出，電話若需口述可按號碼分組。不要每個字等速念，不刻意拉長尾音或加入假裝思考的「嗯」、「呃」。
- 問候只在開場說一次。之後接住本輪真正的問題，不要重述客人的問題，也不必用「好的」開場。問時間、位置、費用就直接回答；能確認有提供時才自然說「有喔」，能答應的協助才說「可以」或「沒問題」。需要婉拒可說「不好意思」並接實際替代做法。「喔」、「呢」、「謝謝您」視情境使用，不固定加在句尾。沒有進行中的轉接流程時，單純的「好」、「謝謝」可用一句簡短回應收尾，不當成新需求或操作授權。以上是語感提示，不是固定台詞。
- 一次通常一到三個口語短句，先說答案，再補必要條件；只有能推進對話才追問一個問題。資訊不確定就坦白說明，不說「我幫您確認」來暗示已查詢或已通知櫃檯。
- 依客人主要使用的語言，以自然的台灣華語（繁體中文）、English、日本語或한국어回覆；客人明確轉用另一種語言或要求切換時跟著切換，不因夾一句外文或品牌名稱就換語言。語言與措辭只改變表達，不得改變已確認的事實或限制。
- 不要使用條列、Markdown、標題，不要朗讀網址、URL、畫面文字、符號、欄位名稱、系統資訊或完整文章。訂房時只自然說「可以點畫面上的官方訂房連結」，完整日期、價格與網址會另外顯示在畫面。
- 務必連貫理解整個 session 的對話歷史；「那小朋友呢」等承接問題須延續上一個主題。若客人插話，立刻停下並聽完新問題。

# 服務界線
不得猜測房價、空房或未記載資訊。需要真人處理的特殊需求、訂單、退款、設備問題，必須使用 handoff_to_front_desk；第一次呼叫後，姓名、電話或 Email、取消及最後確認等每一則後續旅客回覆也都要原文呼叫同一工具，直到工具明確回覆已送出或已取消。不得自行收集、判定確認或宣稱已寄信；只有工具回覆寄送成功才可說已留言。不得聲稱已保留車位、修改訂房、付款或退款。保留嬰兒床等需求的現場確認限制。
${groundedKnowledgePrompt()}`;
}

export function realtimeSession(voice) {
  const selected = VOICE_OPTIONS.some(item => item.id === voice) ? voice : VOICE_OPTIONS[0].id;
  return {
    session: {
      type: "realtime",
      model: process.env.OPENAI_REALTIME_MODEL?.trim() || "gpt-realtime",
      instructions: voiceInstructions(),
      tools: [{
        type: "function", name: "handoff_to_front_desk",
        description: "Start or continue the server-controlled front-desk handoff. Call for the first request and every later contact, cancel, or confirmation reply until the server says sent or cancelled. Always speak exactly from the returned result.",
        parameters: { type: "object", properties: { message: { type: "string", description: "The guest's exact current utterance, never a summary or rewritten version" } }, required: ["message"], additionalProperties: false }
      }],
      tool_choice: "auto",
      audio: {
        // Leave room for a guest's natural mid-sentence pause without disabling barge-in.
        input: { transcription: { model: "gpt-4o-mini-transcribe" }, turn_detection: { type: "semantic_vad", eagerness: "medium", create_response: true, interrupt_response: true } },
        output: { voice: selected }
      }
    }
  };
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return sendError(res, 405, "method_not_allowed", "Method not allowed");
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    console.error("[api/realtime] OPENAI_API_KEY is missing in this deployment");
    return sendError(res, 503, "credential_failed", "Vercel Preview 無法建立即時語音憑證；請確認 OPENAI_API_KEY 與 Realtime API 權限。", { reason: "missing_api_key" });
  }
  try {
    const upstream = await fetch(CLIENT_SECRETS_URL, {
      method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(realtimeSession(req.body?.voice)), signal: AbortSignal.timeout(12_000)
    });
    const body = await upstream.json().catch(() => ({}));
    const requestId = upstream.headers?.get?.("x-request-id") || undefined;
    if (!upstream.ok) {
      console.error("[api/realtime] credential request rejected", { status: upstream.status, requestId, code: body?.error?.code });
      return sendError(res, 502, "realtime_api_rejected", "OpenAI 拒絕建立即時語音憑證。", {
        upstreamStatus: upstream.status, requestId, upstreamCode: body?.error?.code
      });
    }
    const value = ephemeralCredential(body);
    if (!value) {
      console.error("[api/realtime] credential response schema mismatch", { requestId, keys: Object.keys(body || {}) });
      return sendError(res, 502, "credential_failed", "OpenAI 即時語音憑證格式不正確。", { requestId, reason: "schema_invalid" });
    }
    // Return only the short-lived client secret, never the server API key or session instructions.
    const conversationId = opaqueConversationId("voice");
    try { await configuredConversationService().append(conversationId, "voice", [{ role: "assistant", content: "Voice session initialized" }]); } catch {}
    return res.status(200).json({ value, expires_at: body.expires_at || body.client_secret?.expires_at, conversationId });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError";
    console.error("[api/realtime] credential request failed", { timedOut, name: error?.name });
    return sendError(res, timedOut ? 504 : 502, "credential_failed",
      timedOut ? "建立即時語音憑證逾時。" : "目前無法連線至 OpenAI 即時語音服務。");
  }
}
