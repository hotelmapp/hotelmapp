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
