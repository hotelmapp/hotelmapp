export const VOICE_OPTIONS = Object.freeze([
  { id: "marin", label: "海風 Marin", description: "明亮專業（推薦）", recommended: true },
  { id: "coral", label: "珊瑚 Coral", description: "爽朗親切、自然有精神" },
  { id: "cedar", label: "雪松 Cedar", description: "自然穩定" },
  { id: "sage", label: "鼠尾草 Sage", description: "溫暖俐落" },
  { id: "verse", label: "詩語 Verse", description: "輕快口語" },
  { id: "shimmer", label: "微光 Shimmer", description: "清晰沉穩" },
  { id: "alloy", label: "合金 Alloy", description: "中性自然" },
  { id: "ash", label: "灰燼 Ash", description: "沉著直接" },
  { id: "ballad", label: "歌謠 Ballad", description: "柔和流暢" },
  { id: "echo", label: "回聲 Echo", description: "清楚有精神" }
]);

export const VOICE_STORAGE_KEY = "hotelmapp.voice.v3";

export function languageFromText(text) {
  if (/[\uac00-\ud7af]/u.test(text)) return "ko";
  if (/[\u3040-\u30ff]/u.test(text)) return "ja";
  if (/[a-z]/iu.test(text) && !/[\u3400-\u9fff]/u.test(text)) return "en";
  return "zh-TW";
}

export function spokenText(text, language = languageFromText(text)) {
  let result = String(text || "")
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]*\)/giu, "$1")
    .replace(/https?:\/\/[^\s<>"']+/giu, "")
    .replace(/<[^>]*>/gu, " ").replace(/```[\s\S]*?```/gu, " ").replace(/`[^`]*`/gu, " ")
    .replace(/^\s{0,3}(?:#{1,6}|[-*+] |\d+[.)] )/gmu, "").replace(/[|*_~]/gu, "").replace(/\s+/gu, " ").trim();
  if (/https?:\/\//iu.test(text)) {
    const prompt = { "zh-TW": "您可以點畫面上的官方訂房連結。", en: "You can use the official booking link on screen.", ja: "画面の公式予約リンクをご利用ください。", ko: "화면의 공식 예약 링크를 이용해 주세요." }[language];
    result = `${result} ${prompt || ""}`.trim();
  }
  return result;
}

export function loadSelectedVoice(storage) {
  try {
    const selected = storage?.getItem(VOICE_STORAGE_KEY);
    return VOICE_OPTIONS.some(voice => voice.id === selected) ? selected : VOICE_OPTIONS[0].id;
  } catch { return VOICE_OPTIONS[0].id; }
}

export function saveSelectedVoice(storage, voice) {
  if (!VOICE_OPTIONS.some(option => option.id === voice)) return false;
  try { storage?.setItem(VOICE_STORAGE_KEY, voice); return true; } catch { return false; }
}

export class RealtimeConnectionError extends Error {
  constructor(stage, message, details = {}) {
    super(message); this.name = "RealtimeConnectionError"; this.stage = stage; this.details = details;
  }
}

export function greetingEvent() {
  return { type: "response.create", response: { output_modalities: ["audio"], instructions: "沿用本次語音對話的說話方式，只在開場用一句自然的台灣華語主動問候，表明自己是希堤微旅的 AI 小幫手，再邀請旅客開口。用像在櫃檯面前說話的音量與語速，自我介紹後稍停一下；不拉長尾音，不要像 IVR 或主播。客人開始說話後，改依客人主要使用的語言回覆，不重複開場。" } };
}

export function safeRealtimeError(error = {}) {
  const clean = value => String(value || "")
    .replace(/(?:Bearer\s+|api[_ -]?key[=:]?\s*)[A-Za-z0-9._-]+/giu, "[redacted]")
    .replace(/https?:\/\/\S+/giu, "[url]").replace(/\s+/gu, " ").trim().slice(0, 180);
  return { code: clean(error.code) || "unknown", type: clean(error.type) || "unknown", param: clean(error.param), message: clean(error.message) };
}

export function isBenignCancellationError(error = {}) {
  const diagnostic = safeRealtimeError(error);
  return /cancel|active response/iu.test(`${diagnostic.code} ${diagnostic.message}`) && /not|no |already|cannot|failed/iu.test(`${diagnostic.code} ${diagnostic.message}`);
}

const CONNECTION_MESSAGES = Object.freeze({
  credential_failed: "無法取得即時語音憑證",
  microphone_denied: "麥克風權限未開啟",
  microphone_failed: "無法開啟麥克風",
  peer_connection_failed: "無法建立即時語音連線",
  sdp_failed: "即時語音連線協商失敗",
  data_channel_timeout: "即時語音資料連線逾時",
  audio_playback_failed: "無法播放即時語音",
  realtime_api_rejected: "OpenAI 拒絕即時語音連線",
  unsupported: "此瀏覽器不支援即時語音"
});

// A single WebRTC connection carries microphone audio in and model audio out.
// OpenAI's server VAD owns turn boundaries, so no browser STT/TTS pipeline is involved.
export class RealtimeVoiceSession {
  constructor({ fetchImpl = globalThis.fetch, mediaDevices = globalThis.navigator?.mediaDevices,
    RTCPeerConnectionImpl = globalThis.RTCPeerConnection, audioFactory, onState, onTranscript, onError }) {
    // Window.fetch is a Web IDL method and some Chromium/Edge builds reject it
    // when it is later invoked as `session.fetch(...)` with the session as
    // `this`. Preserve Window as the receiver for the native implementation.
    this.fetch = fetchImpl === globalThis.fetch
      ? globalThis.fetch.bind(globalThis)
      : (...args) => fetchImpl(...args);
    this.mediaDevices = mediaDevices;
    this.RTCPeerConnection = RTCPeerConnectionImpl;
    this.audioFactory = audioFactory || (() => new Audio());
    this.onState = onState || (() => {});
    this.onTranscript = onTranscript || (() => {});
    this.onError = onError || (() => {});
    this.active = false;
    this.muted = false;
    this.responseActive = false;
    this.starting = false;
    this.state = "idle";
  }

  setState(state) { this.state = state; this.onState(state); }
  send(event) { if (this.channel?.readyState === "open") this.channel.send(JSON.stringify(event)); }
  diagnose(stage, details = {}) {
    // Never log credentials, SDP, transcript content, or the server prompt.
    console.warn?.("[voice/realtime]", { stage, ...details });
  }

  waitForDataChannel(timeoutMs = 8_000) {
    if (this.channel?.readyState === "open") return Promise.resolve();
    return new Promise((resolve, reject) => {
      this.channelTimer = setTimeout(() => reject(new RealtimeConnectionError("data_channel_timeout", "連線逾時")), timeoutMs);
      this.channel.onopen = () => { clearTimeout(this.channelTimer); this.channelTimer = null; resolve(); };
      this.channel.onerror = () => { clearTimeout(this.channelTimer); this.channelTimer = null; reject(new RealtimeConnectionError("data_channel_timeout", "資料通道無法開啟")); };
      this.channel.onclose = () => {
        if (!this.active) return;
        this.diagnose("data_channel_timeout", { reason: "closed" });
        this.onError("即時語音連線已中斷，文字聊天仍可繼續使用。");
        this.stop();
      };
    });
  }

  async runHandoffTool(event) {
    let args;
    try { args = JSON.parse(event.arguments || "{}"); } catch { args = {}; }
    let output;
    try {
      const response = await this.fetch("/api/handoff", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ channel: "voice", conversationId: this.conversationId, message: args.message }), signal: this.abortController?.signal });
      const body = await response.json().catch(() => ({}));
      output = { delivered: response.ok && body.delivered === true, answer: body.answer || "不好意思，目前無法把留言送到櫃台，請直接聯絡櫃台。" };
    } catch { output = { delivered: false, answer: "不好意思，目前無法把留言送到櫃台，請直接聯絡櫃台。" }; }
    this.send({ type: "conversation.item.create", item: { type: "function_call_output", call_id: event.call_id, output: JSON.stringify(output) } });
    this.send({ type: "response.create", response: { instructions: "Speak the tool answer verbatim at a calm, caring pace, with brief pauses at natural phrase boundaries. Do not paraphrase, add greetings or fillers, or change or embellish the reported delivery status. Do not claim any other hotel operation was completed." } });
  }

  persistTurn(role, content) {
    if (!this.conversationId || typeof content !== "string" || !content.trim()) return;
    void this.fetch("/api/conversation", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ conversationId: this.conversationId, role, content }), signal: this.abortController?.signal }).catch(() => {});
  }

  handleEvent(event) {
    if (event.type === "input_audio_buffer.speech_started") {
      // Clear already-buffered sound as well as cancelling generation: this is true barge-in.
      // semantic_vad + interrupt_response already cancels the active response
      // before this server event arrives. A second response.cancel creates an
      // invalid_request_error ("no active response") and was the source of the
      // misleading realtime_api_rejected banner.
      this.send({ type: "output_audio_buffer.clear" });
      this.setState("user_speaking");
    } else if (event.type === "input_audio_buffer.speech_stopped") {
      this.setState("answering");
    } else if (event.type === "response.created") {
      this.responseActive = true;
      this.setState("answering");
    } else if (event.type === "response.output_audio.delta" || event.type === "response.audio.delta" ||
      event.type === "response.output_audio_transcript.delta" || event.type === "response.audio_transcript.delta") {
      this.setState("speaking");
    } else if (event.type === "response.function_call_arguments.done" && event.name === "handoff_to_front_desk") {
      void this.runHandoffTool(event);
    } else if (event.type === "response.done") {
      this.responseActive = false;
      this.setState("listening");
    } else if (event.type === "conversation.item.input_audio_transcription.completed" && event.transcript?.trim()) {
      const transcript = event.transcript.trim();
      this.persistTurn("user", transcript);
      this.onTranscript({ role: "user", text: transcript });
    } else if ((event.type === "response.output_audio_transcript.done" || event.type === "response.audio_transcript.done") && event.transcript?.trim()) {
      const transcript = event.transcript.trim();
      this.persistTurn("assistant", transcript);
      this.onTranscript({ role: "assistant", text: spokenText(transcript) });
    } else if (event.type === "error") {
      const diagnostic = safeRealtimeError(event.error);
      if (isBenignCancellationError(event.error)) {
        this.diagnose("barge_in_cancel_race_ignored", diagnostic);
        return;
      }
      this.diagnose("realtime_api_rejected", diagnostic);
      const detail = [diagnostic.code, diagnostic.message].filter(value => value && value !== "unknown").join(" — ");
      this.onError(`realtime_api_rejected：${detail || "即時語音服務回報錯誤"}。文字聊天仍可繼續使用。`);
    }
  }

  async start(voice = VOICE_OPTIONS[0].id) {
    if (this.active || this.starting) return true;
    if (!this.mediaDevices?.getUserMedia || !this.RTCPeerConnection) {
      this.diagnose("unsupported");
      this.onError("此瀏覽器不支援即時語音，請改用最新版 Chrome、Edge 或 Safari；文字聊天仍可使用。"); return false;
    }
    this.starting = true;
    this.abortController = new AbortController();
    this.setState("connecting");
    try {
      const tokenResponse = await this.fetch("/api/realtime", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ voice }), signal: this.abortController.signal });
      const token = await tokenResponse.json().catch(() => ({}));
      if (!tokenResponse.ok || !token.value) {
        throw new RealtimeConnectionError(token?.diagnostic?.code === "realtime_api_rejected" ? "realtime_api_rejected" : "credential_failed", token.error || "伺服器未回傳憑證", {
          status: tokenResponse.status, code: token?.diagnostic?.code
        });
      }
      this.conversationId = token.conversationId || null;
      try { this.pc = new this.RTCPeerConnection(); }
      catch (error) { throw new RealtimeConnectionError("peer_connection_failed", "瀏覽器無法建立 RTCPeerConnection", { name: error?.name }); }
      this.pc.onconnectionstatechange = () => {
        const connectionState = this.pc?.connectionState;
        if (connectionState === "failed" || connectionState === "disconnected") {
          this.diagnose("peer_connection_failed", { connectionState });
          this.onError("即時語音連線已中斷，文字聊天仍可繼續使用。");
        }
      };
      this.audio = this.audioFactory();
      this.audio.autoplay = true;
      this.pc.ontrack = event => {
        const stream = event.streams?.[0] || (globalThis.MediaStream ? new MediaStream([event.track]) : null);
        this.audio.srcObject = stream;
        const playback = this.audio.play?.();
        playback?.catch?.(error => {
          this.diagnose("audio_playback_failed", { name: error?.name });
          this.onError("audio_playback_failed：請點一下畫面後重試；文字聊天仍可繼續使用。");
        });
      };
      try {
        this.stream = await this.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      } catch (error) {
        const denied = error?.name === "NotAllowedError" || error?.name === "SecurityError";
        throw new RealtimeConnectionError(denied ? "microphone_denied" : "microphone_failed", denied ? "麥克風權限遭拒" : "無法取得麥克風", { name: error?.name });
      }
      for (const track of this.stream.getTracks()) this.pc.addTrack(track, this.stream);
      this.channel = this.pc.createDataChannel("oai-events");
      this.channel.onmessage = message => { try { this.handleEvent(JSON.parse(message.data)); } catch { /* ignore malformed provider events */ } };
      const offer = await this.pc.createOffer();
      await this.pc.setLocalDescription(offer);
      const sdpResponse = await this.fetch("https://api.openai.com/v1/realtime/calls", {
        method: "POST", headers: { Authorization: `Bearer ${token.value}`, "Content-Type": "application/sdp" }, body: offer.sdp, signal: this.abortController.signal
      });
      if (!sdpResponse.ok) {
        const providerError = await sdpResponse.text().catch(() => "");
        throw new RealtimeConnectionError("sdp_failed", "OpenAI 拒絕 SDP", { status: sdpResponse.status, providerError: providerError.slice(0, 160) });
      }
      await this.pc.setRemoteDescription({ type: "answer", sdp: await sdpResponse.text() });
      await this.waitForDataChannel();
      this.starting = false;
      this.active = true;
      this.setState("listening");
      this.send(greetingEvent());
      return true;
    } catch (error) {
      if (error?.name === "AbortError" && !this.starting) return false;
      const stage = error?.stage || "peer_connection_failed";
      this.diagnose(stage, error?.details || { name: error?.name });
      this.stop();
      const reason = error?.message && error.message !== CONNECTION_MESSAGES[stage] ? `：${error.message}` : "";
      this.onError(`${CONNECTION_MESSAGES[stage] || "即時語音初始化失敗"}${reason}。文字聊天仍可繼續使用。`);
      return false;
    }
  }

  interrupt() { this.handleEvent({ type: "input_audio_buffer.speech_started" }); }
  setMuted(muted) {
    this.muted = Boolean(muted);
    for (const track of this.stream?.getAudioTracks?.() || []) track.enabled = !this.muted;
    this.setState(this.muted ? "muted" : "listening");
    return this.muted;
  }
  stop() {
    this.active = false;
    this.starting = false;
    this.responseActive = false;
    this.send({ type: "response.cancel" });
    this.send({ type: "output_audio_buffer.clear" });
    this.abortController?.abort?.();
    clearTimeout(this.channelTimer);
    for (const track of this.stream?.getTracks?.() || []) track.stop();
    this.channel?.close?.(); this.pc?.close?.();
    if (this.audio) { this.audio.pause?.(); this.audio.srcObject = null; }
    this.stream = this.channel = this.pc = this.audio = this.abortController = this.channelTimer = this.conversationId = null;
    this.setState("idle");
  }
}
