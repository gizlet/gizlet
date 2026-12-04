import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import OpenAI, { toFile } from "openai";
import pg from "pg";

const TEST_REPLY = "Hello from Gizlet. The AI gateway works.";
const DAY = 24 * 60 * 60 * 1000;

/** gizlet/test answers every endpoint with fixed content for a signed-in account, before it connects a provider. */
async function verifyTestModel({ base, client }) {
  const messages = [{ role: "user", content: "Hi" }];
  const stranger = new OpenAI({ apiKey: "not-a-session", baseURL: `${base}/api/v1`, maxRetries: 0 });
  await assert.rejects(stranger.chat.completions.create({ model: "gizlet/test", messages }), { status: 401 });
  const reply = await client.chat.completions.create({ model: "gizlet/test", messages });
  assert.equal(reply.choices[0].message.content, TEST_REPLY);
  const started = Date.now();
  const arrivals = [];
  let streamed = "";
  for await (const chunk of await client.chat.completions.create({ model: "gizlet/test", messages, stream: true })) {
    arrivals.push(Date.now() - started);
    streamed += chunk.choices[0]?.delta?.content ?? "";
  }
  assert.equal(streamed, TEST_REPLY);
  assert.ok(arrivals.length >= 5, `${arrivals.length} chunks`);
  assert.ok(arrivals.at(-1) - arrivals[0] >= 200, `chunks arrived over ${arrivals.at(-1) - arrivals[0]} ms`);
  await assert.rejects(client.chat.completions.create({ model: "gizlet/test", messages: [] }), { status: 400 });
  const voices = await client.get("/audio/voices", { query: { model: "gizlet/test" } });
  assert.deepEqual(voices.data, [{ id: "gizlet" }]);
  const speech = await client.audio.speech.create({ model: "gizlet/test", input: "Hi", voice: "gizlet", response_format: "wav" });
  const chime = Buffer.from(await speech.arrayBuffer());
  assert.equal(chime.toString("ascii", 8, 12), "WAVE");
  assert.equal(chime.readUInt32LE(40), chime.length - 44);
  assert.ok(chime.length > 10_000);
  await assert.rejects(client.audio.speech.create({ model: "gizlet/test", input: "", voice: "gizlet" }), { status: 400 });
  const file = await toFile(chime, "chime.wav", { type: "audio/wav" });
  assert.equal((await client.audio.transcriptions.create({ file, model: "gizlet/test" })).text, "Hello from Gizlet.");
}

/** A console's session lasts until it is signed out, and reading it moves its "last active" time once a day. */
async function verifyDeviceSession({ database, userId, device, call, client }) {
  const { rows: consoles } = await database.query(`SELECT id, "expiresAt" FROM session WHERE "userId" = $1 AND "clientId" = 'gizlet-os'`, [userId]);
  assert.equal(consoles.length, 1);
  const [session] = consoles;
  assert.ok(session.expiresAt.valueOf() > Date.now() + 50 * 365 * DAY, `console session ends ${session.expiresAt.toISOString()}`);
  const { rows: browsers } = await database.query(`SELECT "expiresAt" FROM session WHERE "userId" = $1 AND "clientId" IS NULL`, [userId]);
  assert.ok(browsers.length && browsers.every((row) => row.expiresAt.valueOf() < Date.now() + 8 * DAY), "browser sessions keep their week");
  const staleThenRead = async (read) => {
    await database.query(`UPDATE session SET "updatedAt" = now() - interval '3 days' WHERE id = $1`, [session.id]);
    await read();
    const { rows: [after] } = await database.query(`SELECT "updatedAt", "expiresAt" FROM session WHERE id = $1`, [session.id]);
    assert.ok(Date.now() - after.updatedAt.valueOf() < 60_000, `last active ${after.updatedAt.toISOString()}`);
    assert.equal(after.expiresAt.valueOf(), session.expiresAt.valueOf());
  };
  await staleThenRead(async () => assert.equal((await call("GET", "/api/v1/auth/get-session", { token: device })).status, 200));
  await staleThenRead(() => client.chat.completions.create({ model: "gizlet/test", messages: [{ role: "user", content: "Hi" }] }));
  const devices = await (await call("GET", "/api/v1/me/devices", { token: device })).json();
  assert.equal(new Date(devices.devices[0].last_active_at).toDateString(), new Date().toDateString());
}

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
  await verifyTestModel({ base, client });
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
    await verifyDeviceSession({ database, userId: user.id, device, call, client });
  } finally {
    await database.end();
  }

  const models = await client.models.list();
  assert.deepEqual(models.data.map(({ id, types }) => ({ id, types })), [
    { id: "fixture/chat", types: ["chat", "transcription"] },
    { id: "fixture/tts", types: ["speech"] },
    { id: "fixture/asr", types: ["transcription"] },
    { id: "gizlet/test", types: ["chat", "speech", "transcription"] },
  ]);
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
