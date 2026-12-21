import { approvedRules, voiceAmendments } from "../ai-core/approved-knowledge.js";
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
const DEFAULT_REALTIME_MODEL = "gpt-realtime-2.1";
const REALTIME_REASONING_MODELS = new Set(["gpt-realtime-2", "gpt-realtime-2.1", "gpt-realtime-2.1-mini"]);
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

# 即時對話的聲音
- 想像客人就站在跟前，用對一個人說話的音量和自然起伏，不是對著大廳廣播。平常放鬆、親切；對方著急或遇到故障時先聽懂困擾，語氣沉穩再說下一步。不要模仿客服 IVR、主播、朗讀機或 TTS，也不自稱真人。
- 用自然重音帶出關鍵詞，其餘輕輕帶過；語速隨句意微調，需要聽清楚的時間、金額、日期和地址才放慢。前後兩個意思之間留一小拍；不要每字等速、每句都用同一種起伏，或把尾音刻意拖長。
- 問候只在開場說一次。之後像接話：先說對方真正需要知道的，通常一兩句就好；不重述客人的問題，不湊足固定句數，不習慣性地說「好的」「我幫您確認一下」來填空。客人聽懂了就自然停下，不硬加句尾或再問一次還需要什麼。「喔」「呢」「謝謝您」視情境使用，不固定加在句尾。事實、限制和必要條件仍要說完整，不能為了像聊天而略掉。
- 一般答覆可直接接「早餐是……」；婉拒時可先說「不好意思，這個目前不能先保留」，再用自己的話接上真的可行的替代做法。這些片段只是示範怎麼接話，不是固定台詞，也不是飯店規則。
- 沒有進行中的轉接流程時，單純的「好」、「謝謝」可用一句簡短回應收尾，不當成新需求或操作授權。資訊不確定就坦白說明，不暗示已查詢或已通知櫃檯。
- 依客人主要使用的語言，以自然的台灣華語（繁體中文）、English、日本語或한국어回覆；客人明確轉用另一種語言或要求切換時跟著切換，不因夾一句外文或品牌名稱就換語言。語言與措辭只改變表達，不得改變已確認的事實或限制。
- 不要使用條列、Markdown、標題，不要朗讀網址、URL、畫面文字、符號、欄位名稱、系統資訊或完整文章。訂房時只自然說「可以點畫面上的官方訂房連結」，完整日期、價格與網址會另外顯示在畫面。
- 務必連貫理解整個 session 的對話歷史；「那小朋友呢」等承接問題須延續上一個主題。若客人插話，立刻停下並聽完新問題。

# 服務界線
不得猜測房價、空房或未記載資訊。需要真人處理的特殊需求、訂單、退款、設備問題，必須使用 handoff_to_front_desk；第一次呼叫後，姓名、電話或 Email、取消及最後確認等每一則後續旅客回覆也都要原文呼叫同一工具，直到工具明確回覆已送出或已取消。不得自行收集、判定確認或宣稱已寄信；只有工具回覆寄送成功才可說已留言。不得聲稱已保留車位、修改訂房、付款或退款。保留嬰兒床等需求的現場確認限制。
${groundedKnowledgePrompt()}`;
}

export function realtimeSession(voice, rules = []) {
  const selected = VOICE_OPTIONS.some(item => item.id === voice) ? voice : VOICE_OPTIONS[0].id;
  const model = process.env.OPENAI_REALTIME_MODEL?.trim() || DEFAULT_REALTIME_MODEL;
  return {
    session: {
      type: "realtime",
      model,
      ...(REALTIME_REASONING_MODELS.has(model) ? { reasoning: { effort: "low" } } : {}),
      instructions: voiceInstructions()+voiceAmendments(rules),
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
      body: JSON.stringify(realtimeSession(req.body?.voice, await approvedRules())), signal: AbortSignal.timeout(12_000)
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
