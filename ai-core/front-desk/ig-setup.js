import { randomBytes, createHash } from "node:crypto";
import { FrontDeskError } from "./store.js";

// A short-lived challenge only for the IG callback handshake. Never expose
// Page credentials or use this code to authorize inbound events or replies.
function setupKey(store, env) {
  const account = env.META_INSTAGRAM_ACCOUNT_ID?.trim();
  if (!/^[1-9]\d+$/.test(account || "") || !env.META_INSTAGRAM_ACCESS_TOKEN?.trim()) {
    throw new FrontDeskError("ig_not_configured", 503);
  }
  return store.key("instagram_verify", account);
}
const digest = value => createHash("sha256").update(value).digest("hex");
export async function issueSetupCode(store, env) {
  const code = randomBytes(32).toString("hex");
  if (await store.command(["SET", setupKey(store, env), digest(code), "EX", "600"]) !== "OK") {
    throw new FrontDeskError("ig_setup_unavailable", 503);
  }
  return code;
}
export async function verifySetupCode(store, env, query) {
  const code = query?.["hub.verify_token"], challenge = query?.["hub.challenge"];
  if (query?.["hub.mode"] !== "subscribe" || typeof code !== "string" || !/^[0-9a-f]{64}$/.test(code)
      || typeof challenge !== "string" || !/^\d{1,64}$/.test(challenge)) return null;
  const key = setupKey(store, env);
  const valid = await store.command(["EVAL",
    "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
    "1", key, digest(code)]);
  return Number(valid) === 1 ? challenge : null;
}

// A test authorizes one fixed question, never a session or arbitrary guest input.
export const IG_TEST_HOLD = "hold-until-internal-test";
const testQuestion = "請問最早幾點可以入住？";
function probeKey(store, env) {
  if (env.META_INSTAGRAM_TEST_SENDER_ID !== IG_TEST_HOLD || !env.META_INSTAGRAM_APP_SECRET?.trim()) {
    throw new FrontDeskError("ig_test_disabled", 409);
  }
  setupKey(store, env);
  return store.key("instagram_probe", env.META_INSTAGRAM_ACCOUNT_ID.trim());
}
export async function issueProbe(store, env) {
  const phrase = "HM-IG-" + randomBytes(12).toString("hex") + " " + testQuestion;
  if (await store.command(["SET", probeKey(store, env), digest(phrase), "EX", "600"]) !== "OK") {
    throw new FrontDeskError("ig_setup_unavailable", 503);
  }
  return phrase;
}
export async function consumeProbe(store, env, text) {
  if (!store || !/^HM-IG-[0-9a-f]{24} /.test(text) || !text.endsWith(testQuestion)) return null;
  const ok = await store.command(["EVAL",
    "if redis.call('GET',KEYS[1])==ARGV[1] then return redis.call('DEL',KEYS[1]) end return 0",
    "1", probeKey(store, env), digest(text)]);
  return Number(ok) === 1 ? testQuestion : null;
}
