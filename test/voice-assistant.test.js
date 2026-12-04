import test from "node:test";
import assert from "node:assert/strict";
import { greetingEvent, languageFromText, loadSelectedVoice, saveSelectedVoice, spokenText, RealtimeVoiceSession, safeRealtimeError, VOICE_OPTIONS, VOICE_STORAGE_KEY } from "../voice-assistant.js";
import realtimeHandler, { ephemeralCredential, realtimeSession, voiceInstructions } from "../api/realtime.js";

test("supports the four guest languages", () => {
  assert.equal(languageFromText("早餐幾點？"), "zh-TW");
  assert.equal(languageFromText("What time is breakfast?"), "en");
  assert.equal(languageFromText("朝食は何時ですか？"), "ja");
  assert.equal(languageFromText("조식은 몇 시예요?"), "ko");
  assert.match(voiceInstructions(), /台灣華語（繁體中文）、English、日本語或한국어/);
  assert.match(voiceInstructions(), /客人明確轉用另一種語言或要求切換時跟著切換，不因夾一句外文或品牌名稱就換語言/);
});

test("selected voice controls the server-side realtime neural voice", () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key), setItem: (key, value) => values.set(key, value) };
  assert.equal(loadSelectedVoice(storage), "marin");
  assert.equal(saveSelectedVoice(storage, "marin"), true);
  assert.equal(values.get(VOICE_STORAGE_KEY), "marin");
  assert.equal(realtimeSession("marin").session.audio.output.voice, "marin");
  assert.equal(realtimeSession("invalid").session.audio.output.voice, "marin");
  assert.equal(VOICE_OPTIONS[0].recommended, true);
  assert.equal(VOICE_OPTIONS[0].id, "marin");
  assert.equal(VOICE_OPTIONS.some(voice => voice.id === "maple"), false);
  assert.deepEqual(VOICE_OPTIONS.map(voice => voice.id), ["marin", "coral", "cedar", "sage", "verse", "shimmer", "alloy", "ash", "ballad", "echo"]);
});

test("voice and rich screen text are separated and URLs are never spoken", () => {
  const screen = "早餐 08:00–10:00，訂房：https://example.com/book?date=2026-08-20";
  const voice = spokenText(screen, "zh-TW");
  assert.match(screen, /https:\/\//);
  assert.doesNotMatch(voice, /https?:|example\.com|2026-08-20/);
  assert.match(voice, /點畫面上的官方訂房連結/);
  assert.match(voiceInstructions(), /不要朗讀網址、URL/);
});

test("realtime session keeps context and uses semantic VAD interruption", () => {
  const session = realtimeSession("coral").session;
  assert.match(session.instructions, /整個 session 的對話歷史/);
  assert.match(session.instructions, /那小朋友呢/);
  assert.equal(session.audio.input.turn_detection.type, "semantic_vad");
  assert.equal(session.audio.input.turn_detection.eagerness, "medium");
  assert.equal(session.audio.input.turn_detection.create_response, true);
  assert.equal(session.audio.input.turn_detection.interrupt_response, true);
  assert.match(session.instructions, /愉快、爽朗、坦率、親切/);
  assert.match(session.instructions, /客服 IVR、主播、朗讀機或 TTS/);
  assert.match(session.instructions, /不重述客人的問題/);
  assert.match(session.instructions, /不要朗讀網址、URL、畫面文字/);
});

test("uses the updated speech model by default and honors a deployment override", () => {
  const key = "OPENAI_REALTIME_MODEL";
  const original = process.env[key];
  try {
    delete process.env[key];
    const { session } = realtimeSession("cedar");
    assert.equal(session.model, "gpt-realtime-2.1");
    assert.deepEqual(session.reasoning, { effort: "low" });
    assert.equal(session.audio.output.voice, "cedar");
    assert.equal(session.tools[0].name, "handoff_to_front_desk");

    process.env[key] = " gpt-realtime-1.5 ";
    const overridden = realtimeSession("marin").session;
    assert.equal(overridden.model, "gpt-realtime-1.5");
    assert.equal(Object.hasOwn(overridden, "reasoning"), false);
  } finally {
    if (original === undefined) delete process.env[key];
    else process.env[key] = original;
  }
});

test("voice delivery varies by situation without changing facts or acknowledgement routing", () => {
  const { instructions } = realtimeSession("cedar").session;
  assert.match(instructions, /對一個人說話的音量和自然起伏.*遇到故障時.*語氣沉穩/);
  assert.match(instructions, /自然重音.*語速隨句意微調.*時間、金額、日期和地址才放慢/);
  assert.match(instructions, /留一小拍.*不要每字等速/);
  assert.match(instructions, /問候只在開場說一次/);
  assert.match(instructions, /不湊足固定句數.*客人聽懂了就自然停下/);
  assert.match(instructions, /視情境使用，不固定加在句尾/);
  assert.match(instructions, /沒有進行中的轉接流程時，單純的「好」、「謝謝」.*不當成新需求或操作授權/);
  assert.match(instructions, /不得改變已確認的事實或限制/);
  assert.match(instructions, /每一則後續旅客回覆也都要原文呼叫同一工具/);
});

test("voice handoff changes delivery only and preserves the server result verbatim", async () => {
  for (const delivered of [false, true]) {
    const sent = [];
    const message = "可以，幫我送出。";
    const answer = delivered ? "已送出留言，請等候櫃檯聯繫。" : "不好意思，目前還沒送出留言。";
    const session = new RealtimeVoiceSession({ fetchImpl: async (url, options) => {
      assert.equal(url, "/api/handoff");
      assert.equal(JSON.parse(options.body).message, message);
      return { ok: true, json: async () => ({ delivered, answer }) };
    } });
    session.channel = { readyState: "open", send: value => sent.push(JSON.parse(value)) };
    await session.runHandoffTool({ call_id: "call_1", arguments: JSON.stringify({ message }) });
    assert.deepEqual(JSON.parse(sent[0].item.output), { delivered, answer });
    assert.match(sent[1].response.instructions, /verbatim at a calm, caring pace/);
    assert.match(sent[1].response.instructions, /change or embellish the reported delivery status/);
  }
});

test("speech-start relies on semantic VAD cancellation and clears buffered audio", () => {
  const sent = [];
  const states = [];
  const session = new RealtimeVoiceSession({ onState: state => states.push(state) });
  session.channel = { readyState: "open", send: value => sent.push(JSON.parse(value)) };
  session.responseActive = true;
  session.handleEvent({ type: "input_audio_buffer.speech_started" });
  assert.deepEqual(sent.map(item => item.type), ["output_audio_buffer.clear"]);
  assert.equal(states.at(-1), "user_speaking");
});

test("ignores duplicate-cancellation races but exposes safe provider diagnostics", () => {
  const errors = [];
  const warnings = [];
  const oldWarn = console.warn;
  console.warn = (_label, diagnostic) => warnings.push(diagnostic);
  const session = new RealtimeVoiceSession({ onError: error => errors.push(error) });
  try {
    session.handleEvent({ type: "error", error: { type: "invalid_request_error", code: "response_cancel_not_active", message: "Cancellation failed: no active response found" } });
    assert.equal(errors.length, 0);
    assert.equal(warnings[0].code, "response_cancel_not_active");
    session.handleEvent({ type: "error", error: { type: "invalid_request_error", code: "invalid_voice", message: "Unsupported voice", param: "audio.output.voice" } });
  } finally { console.warn = oldWarn; }
  assert.match(errors[0], /realtime_api_rejected.*invalid_voice.*Unsupported voice/);
  assert.deepEqual(safeRealtimeError({ code: "bad", message: "Bearer secret-value https://example.com/private" }), { code: "bad", type: "unknown", param: "", message: "[redacted] [url]" });
});

test("transcripts preserve user turns while provider errors fall back to text", () => {
  const turns = [];
  const errors = [];
  const session = new RealtimeVoiceSession({ onTranscript: turn => turns.push(turn), onError: error => errors.push(error) });
  session.handleEvent({ type: "conversation.item.input_audio_transcription.completed", transcript: "早餐幾點？" });
  session.handleEvent({ type: "conversation.item.input_audio_transcription.completed", transcript: "那小朋友呢？" });
  session.handleEvent({ type: "error", error: { message: "down" } });
  assert.deepEqual(turns.map(turn => turn.text), ["早餐幾點？", "那小朋友呢？"]);
  assert.match(errors[0], /文字聊天/);
});

test("ephemeral credential endpoint keeps the server API key out of its response", async () => {
  const originalKey = process.env.OPENAI_API_KEY;
  const originalFetch = global.fetch;
  process.env.OPENAI_API_KEY = "server-secret";
  let authorization;
  global.fetch = async (_url, options) => {
    authorization = options.headers.Authorization;
    return { ok: true, json: async () => ({ value: "ephemeral-secret", expires_at: 123 }) };
  };
  const result = {};
  const res = { setHeader() {}, status(code) { result.status = code; return this; }, json(body) { result.body = body; return this; } };
  try { await realtimeHandler({ method: "POST", body: { voice: "coral" } }, res); }
  finally { global.fetch = originalFetch; process.env.OPENAI_API_KEY = originalKey; }
  assert.equal(authorization, "Bearer server-secret");
  assert.equal(result.status, 200);
  assert.equal(result.body.value, "ephemeral-secret");
  assert.equal(result.body.expires_at, 123);
  assert.match(result.body.conversationId, /^voice_[A-Za-z0-9_-]+$/);
  assert.doesNotMatch(JSON.stringify(result), /server-secret/);
});

test("accepts current and staged ephemeral credential response schemas", () => {
  assert.equal(ephemeralCredential({ value: "current-secret" }), "current-secret");
  assert.equal(ephemeralCredential({ client_secret: { value: "compatible-secret" } }), "compatible-secret");
  assert.equal(ephemeralCredential({ client_secret: {} }), "");
});

test("missing Preview API key returns an explicit safe diagnostic", async () => {
  const originalKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENAI_API_KEY;
  const result = {};
  const res = { setHeader() {}, status(code) { result.status = code; return this; }, json(body) { result.body = body; return this; } };
  try { await realtimeHandler({ method: "POST", body: {} }, res); }
  finally { process.env.OPENAI_API_KEY = originalKey; }
  assert.equal(result.status, 503);
  assert.equal(result.body.diagnostic.code, "credential_failed");
  assert.equal(result.body.diagnostic.reason, "missing_api_key");
  assert.match(result.body.error, /Vercel Preview.*OPENAI_API_KEY/);
});

test("credential fetch failures expose their stage and server reason", async () => {
  const errors = [];
  const warnings = [];
  const oldWarn = console.warn;
  console.warn = (_label, detail) => warnings.push(detail);
  const session = new RealtimeVoiceSession({
    fetchImpl: async () => ({ ok: false, status: 503, json: async () => ({ error: "Preview 尚未設定 OPENAI_API_KEY", diagnostic: { code: "missing_api_key" } }) }),
    mediaDevices: { getUserMedia() {} }, RTCPeerConnectionImpl: function () {}, onError: error => errors.push(error)
  });
  try { assert.equal(await session.start(), false); } finally { console.warn = oldWarn; }
  assert.equal(warnings[0].stage, "credential_failed");
  assert.equal(warnings[0].code, "missing_api_key");
  assert.match(errors[0], /無法取得即時語音憑證.*OPENAI_API_KEY/);
  assert.match(errors[0], /文字聊天仍可繼續使用/);
});

test("microphone permission and data channel failures remain distinguishable", async () => {
  const microphoneErrors = [];
  const oldWarn = console.warn;
  console.warn = () => {};
  const denied = Object.assign(new Error("denied"), { name: "NotAllowedError" });
  const microphoneSession = new RealtimeVoiceSession({
    fetchImpl: async () => ({ ok: true, json: async () => ({ value: "ephemeral" }) }),
    mediaDevices: { getUserMedia: async () => { throw denied; } },
    RTCPeerConnectionImpl: function () {}, audioFactory: () => ({}), onError: error => microphoneErrors.push(error)
  });
  try { assert.equal(await microphoneSession.start(), false); } finally { console.warn = oldWarn; }
  assert.match(microphoneErrors[0], /麥克風權限未開啟.*權限遭拒/);

  const channelSession = new RealtimeVoiceSession({});
  channelSession.channel = { readyState: "connecting" };
  const readiness = channelSession.waitForDataChannel(100);
  channelSession.channel.onerror();
  await assert.rejects(readiness, error => error.stage === "data_channel_timeout");
});

test("mute, AI speaking, greeting, and end-session cleanup work without TTS", () => {
  const sent = [];
  let trackStopped = 0;
  const track = { enabled: true, stop() { trackStopped++; } };
  const states = [];
  const session = new RealtimeVoiceSession({ onState: state => states.push(state) });
  session.active = true;
  session.stream = { getAudioTracks: () => [track], getTracks: () => [track] };
  session.channel = { readyState: "open", send: value => sent.push(JSON.parse(value)), close() {} };
  session.pc = { close() {} };
  session.audio = { pause() {}, srcObject: {} };
  assert.equal(session.setMuted(true), true);
  assert.equal(track.enabled, false);
  assert.equal(session.setMuted(false), false);
  assert.equal(track.enabled, true);
  session.handleEvent({ type: "response.created" });
  session.handleEvent({ type: "response.output_audio.delta" });
  assert.equal(states.at(-1), "speaking");
  session.stop();
  assert.equal(trackStopped, 1);
  assert.equal(session.active, false);
  assert.equal(session.pc, null);
  assert.deepEqual(sent.slice(-2).map(item => item.type), ["response.cancel", "output_audio_buffer.clear"]);
  assert.equal(greetingEvent().type, "response.create");
  assert.deepEqual(greetingEvent().response.output_modalities, ["audio"]);
  assert.match(greetingEvent().response.instructions, /只在開場.*希堤微旅的 AI 小幫手.*說完就停，讓旅客先開口.*不重複開場/);
  assert.match(greetingEvent().response.instructions, /不補功能介紹、制式問句或第二句問候/);
});

test("successful Chromium-style WebRTC flow reaches listening and requests native audio greeting", async () => {
  const sent = [];
  const channel = { readyState: "connecting", send: value => sent.push(JSON.parse(value)), close() {} };
  class PeerConnection {
    createDataChannel() { return channel; }
    addTrack(track) { this.addedTrack = track; }
    async createOffer() { return { type: "offer", sdp: "test-offer" }; }
    async setLocalDescription(offer) { this.localDescription = offer; }
    async setRemoteDescription(answer) { this.remoteDescription = answer; channel.readyState = "open"; }
    close() {}
  }
  let fetchNumber = 0;
  const fetchImpl = async (_url, options) => ++fetchNumber === 1
    ? { ok: true, status: 200, json: async () => ({ value: "ephemeral" }) }
    : { ok: true, status: 200, text: async () => "test-answer", options };
  const track = { enabled: true, stop() {} };
  const states = [];
  const session = new RealtimeVoiceSession({
    fetchImpl, mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) },
    RTCPeerConnectionImpl: PeerConnection, audioFactory: () => ({ play: async () => {} }), onState: state => states.push(state)
  });
  assert.equal(await session.start("coral"), true);
  assert.equal(session.active, true);
  assert.equal(states.at(-1), "listening");
  assert.equal(session.pc.localDescription.sdp, "test-offer");
  assert.equal(session.pc.remoteDescription.sdp, "test-answer");
  assert.equal(sent.at(-1).type, "response.create");
  assert.deepEqual(sent.at(-1).response.output_modalities, ["audio"]);
  session.stop();
});

test("binds browser Window.fetch during realtime credential initialization", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = function (_url) {
    if (this !== globalThis) throw new TypeError("Illegal invocation");
    calls++;
    return calls === 1
      ? Promise.resolve({ ok: true, status: 200, json: async () => ({ value: "ephemeral" }) })
      : Promise.resolve({ ok: true, status: 200, text: async () => "answer-sdp" });
  };
  const channel = { readyState: "open", send() {}, close() {} };
  class PeerConnection {
    createDataChannel() { return channel; }
    addTrack() {}
    async createOffer() { return { type: "offer", sdp: "offer-sdp" }; }
    async setLocalDescription() {}
    async setRemoteDescription() {}
    close() {}
  }
  const track = { stop() {} };
  try {
    const session = new RealtimeVoiceSession({
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [track], getAudioTracks: () => [track] }) },
      RTCPeerConnectionImpl: PeerConnection, audioFactory: () => ({ play: async () => {} })
    });
    assert.equal(await session.start("coral"), true);
    assert.equal(calls, 2);
    session.stop();
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("unsupported browsers cleanly fall back without breaking text chat", async () => {
  const errors = [];
  const session = new RealtimeVoiceSession({ mediaDevices: null, RTCPeerConnectionImpl: null, onError: error => errors.push(error) });
  assert.equal(await session.start(), false);
  assert.match(errors[0], /文字聊天/);
});
