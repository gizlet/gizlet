import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import OpenAI, { toFile } from "openai";
import pg from "pg";

export async function verifyAi({ base, site, web, device, call }) {
  const path = "/api/v1/me/openrouter";
  const mirror = { "x-forwarded-host": "mirror.test" };
  const client = new OpenAI({ apiKey: device, baseURL: `${base}/api/v1`, defaultHeaders: mirror, maxRetries: 0 });
  const startLink = async (token) => {
    const start = await call("POST", path, { token, origin: site, headers: mirror, body: {} });
    assert.equal(start.status, 200);
    const { url } = await start.json();
    const authorized = await fetch(url, { redirect: "manual" });
    const callback = new URL(authorized.headers.get("location"));
    assert.equal(callback.origin, "https://mirror.test");
    return callback.pathname + callback.search;
  };
  assert.equal((await call("GET", "/api/v1/models")).status, 401);
  await assert.rejects(client.models.list(), { status: 403 });
  const callback = await startLink(web);
  const finish = (token, headers) => call("GET", callback, { token, headers });
  assert.match((await finish(device, mirror)).headers.get("location"), /error=/);
  assert.match((await finish(web, {})).headers.get("location"), /error=/);
  assert.equal((await finish(web, mirror)).headers.get("location"), "/account#profile");
  assert.match((await finish(web, mirror)).headers.get("location"), /error=/);
  assert.ok((await (await call("GET", path, { token: device })).json()).connected_at);
  const database = new pg.Client({ connectionString: process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE });
  await database.connect();
  try {
    const { user } = await (await call("GET", "/api/v1/me", { token: device })).json();
    const { rows } = await database.query("SELECT encrypted_key, verifier, attempt FROM openrouter_connection WHERE user_id=$1", [user.id]);
    assert.equal(rows.length, 1);
    assert.match(rows[0].encrypted_key, /^[\w-]{60,}$/);
    assert.ok(!Buffer.from(rows[0].encrypted_key, "base64url").includes(Buffer.from("fixture-or-")));
    assert.equal(rows[0].verifier, null);
    assert.equal(rows[0].attempt, null);
  } finally {
    await database.end();
  }

  const models = await client.models.list();
  assert.deepEqual(models.data.map((model) => model.id), ["fixture/chat", "fixture/tts", "fixture/asr"]);
  const chat = await client.chat.completions.create({ model: "fixture/chat", messages: [{ role: "user", content: "Hello" }], stream: true });
  let text = "";
  for await (const chunk of chat) text += chunk.choices[0].delta.content;
  assert.equal(text, "Hello");
  const voices = await client.get("/audio/voices", { query: { model: "fixture/tts" } });
  const speech = await client.audio.speech.create({ model: "fixture/tts", input: "Hello", voice: voices.data[0].id, response_format: "wav" });
  const audio = Buffer.from(await speech.arrayBuffer());
  assert.equal(audio.toString("ascii", 8, 12), "WAVE");
  assert.equal(audio.readUInt32LE(40), audio.length - 44);
  const file = await toFile(audio, "test.wav", { type: "audio/wav" });
  assert.equal((await client.audio.transcriptions.create({ file, model: "fixture/asr" })).text, "A tone");

  const accountSeenByProvider = async (sdk) => {
    const reply = await sdk.chat.completions.create({ model: "fixture/chat", messages: [{ role: "user", content: "Hello" }] });
    assert.ok(reply.system_fingerprint);
    return reply.system_fingerprint;
  };
  const firstProviderAccount = await accountSeenByProvider(client);
  const email = `ai-second-${Date.now()}@example.com`;
  const register = () => call("POST", "/api/v1/auth/sign-up/email", { origin: site, body: { email, password: "another test password", name: "Second player" } });
  let signup = await register();
  if (signup.status === 429) {
    const seconds = Number(signup.headers.get("retry-after") ?? signup.headers.get("x-retry-after") ?? 60);
    assert.ok(Number.isFinite(seconds) && seconds >= 0 && seconds <= 120);
    await delay((seconds + 1) * 1000);
    signup = await register();
  }
  assert.equal(signup.status, 200);
  const mail = await (await call("GET", `/api/v1/dev/mail?to=${encodeURIComponent(email)}`)).json();
  const verification = new URL(mail.link);
  const verified = await call("GET", verification.pathname + verification.search);
  const secondToken = verified.headers.get("set-auth-token");
  assert.ok(secondToken);
  const second = new OpenAI({ apiKey: secondToken, baseURL: `${base}/api/v1`, maxRetries: 0 });
  await assert.rejects(accountSeenByProvider(second), { status: 403 });
  const secondCallback = await startLink(secondToken);
  const linked = await call("GET", secondCallback, { token: secondToken, headers: mirror });
  assert.equal(linked.headers.get("location"), "/account#profile");
  const secondProviderAccount = await accountSeenByProvider(second);
  assert.notEqual(secondProviderAccount, firstProviderAccount);
  assert.equal(await accountSeenByProvider(client), firstProviderAccount);
  assert.equal((await call("DELETE", path, { token: web, origin: "https://untrusted.test" })).status, 403);
  assert.equal((await call("DELETE", path, { token: web, origin: site })).status, 204);
  assert.equal((await (await call("GET", path, { token: device })).json()).connected_at, null);
  await assert.rejects(client.models.list(), { status: 403 });
  assert.equal(await accountSeenByProvider(second), secondProviderAccount);
  assert.equal((await call("DELETE", path, { token: secondToken, origin: site })).status, 204);
}
