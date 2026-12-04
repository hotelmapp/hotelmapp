import { renderGuestImages } from "./guest-images.js";
import { RealtimeVoiceSession, VOICE_OPTIONS, loadSelectedVoice, saveSelectedVoice } from "./voice-assistant.js";

export const VOICE_STATUS = Object.freeze({
  idle: "語音待命 / Voice chat ready",
  connecting: "連線中… / Connecting…",
  listening: "正在聆聽 / Listening",
  user_speaking: "正在聽您說話 / Listening to you",
  answering: "AI 正在思考 / Preparing a reply",
  speaking: "AI 正在說話 / AI is speaking",
  muted: "麥克風已靜音 / Microphone muted"
});

const MICROPHONE_LABEL = "🎙️ 靜音 / Mute";
const UNMUTE_LABEL = "🔇 解除靜音 / Unmute";

export class VoiceMode {
  constructor({ root, home, storage = globalThis.localStorage, sessionFactory, onClose }) {
    this.root = root; this.home = home; this.storage = storage; this.onClose = onClose || (() => {});
    this.status = root.querySelector("[data-voice-status]");
    this.orb = root.querySelector("[data-voice-orb]");
    this.error = root.querySelector("[data-voice-error]");
    this.images = root.querySelector("[data-voice-images]");
    this.transcript = root.querySelector("[data-voice-transcript]");
    this.muteButton = root.querySelector("[data-voice-mute]");
    this.voiceSelector = root.querySelector("[data-voice-selector]");
    this.sessionFactory = sessionFactory || (callbacks => new RealtimeVoiceSession(callbacks));
    this.muteButton.textContent = MICROPHONE_LABEL;
    this.renderState("idle");
    for (const voice of VOICE_OPTIONS) {
      const option = this.root.ownerDocument.createElement("option");
      option.textContent = `${voice.label} — ${voice.description}`; option.value = voice.id;
      this.voiceSelector.append(option);
    }
    this.voiceSelector.value = loadSelectedVoice(storage);
    this.root.querySelector("[data-voice-end]").addEventListener("click", () => this.close());
    this.muteButton.addEventListener("click", () => this.toggleMute());
    this.voiceSelector.addEventListener("change", () => this.changeVoice());
  }

  async open() {
    this.root.hidden = false;
    this.root.setAttribute("aria-hidden", "false");
    this.home?.setAttribute("inert", "");
    document.body.classList.add("voice-mode-open");
    this.error.textContent = "";
    this.transcript.replaceChildren();
    renderGuestImages(this.images, "");
    this.session = this.sessionFactory({
      onState: state => this.renderState(state),
      onTranscript: turn => this.addTranscript(turn),
      onError: message => {
        this.error.textContent = `${message}\nIf the issue continues, end voice chat and type your question on the home screen.`;
      }
    });
    const connected = await this.session.start(this.voiceSelector.value);
    if (!connected) this.renderState("idle");
    return connected;
  }

  renderState(state) {
    this.root.dataset.state = state;
    this.orb.dataset.state = state;
    this.status.textContent = VOICE_STATUS[state] || state;
  }

  addTranscript(turn) {
    if (turn.role === "user") renderGuestImages(this.images, turn.text, { keepOnUnmatched: true });
    const line = document.createElement("p");
    const speaker = turn.role === "assistant" ? "AI" : "您 / You";
    line.textContent = `${speaker}：${turn.text}`;
    this.transcript.append(line);
  }

  toggleMute() {
    if (!this.session?.active) return;
    const muted = this.session.setMuted(!this.session.muted);
    this.muteButton.setAttribute("aria-pressed", String(muted));
    this.muteButton.textContent = muted ? UNMUTE_LABEL : MICROPHONE_LABEL;
  }

  async changeVoice() {
    saveSelectedVoice(this.storage, this.voiceSelector.value);
    if (!this.session?.active) return;
    this.session.stop();
    this.error.textContent = "";
    await this.session.start(this.voiceSelector.value);
  }

  close() {
    this.session?.stop();
    this.session = null;
    this.root.hidden = true;
    this.root.setAttribute("aria-hidden", "true");
    this.home?.removeAttribute("inert");
    document.body.classList.remove("voice-mode-open");
    this.muteButton.setAttribute("aria-pressed", "false");
    this.muteButton.textContent = MICROPHONE_LABEL;
    this.renderState("idle");
    this.onClose();
  }
}
