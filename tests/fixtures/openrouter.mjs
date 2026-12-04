import { createHash, randomUUID } from "node:crypto";

const challenges = new Map();
const accounts = new Map();

function tone() {
  const samples = 1600;
  const bytes = Buffer.alloc(44 + samples * 2);
  bytes.write("RIFF");
  bytes.writeUInt32LE(bytes.length - 8, 4);
  bytes.write("WAVEfmt ", 8);
  bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20);
  bytes.writeUInt16LE(1, 22);
  bytes.writeUInt32LE(8000, 24);
  bytes.writeUInt32LE(16000, 28);
  bytes.writeUInt16LE(2, 32);
  bytes.writeUInt16LE(16, 34);
  bytes.write("data", 36);
  bytes.writeUInt32LE(samples * 2, 40);
  for (let index = 0; index < samples; index++) bytes.writeInt16LE(Math.round(4000 * Math.sin(index * Math.PI / 9)), 44 + index * 2);
  return bytes;
}

export async function fixtureOpenRouter(req, url, send, json) {
  const path = url.pathname.slice("/openrouter".length);
  if (path === "/auth") {
    const code = randomUUID();
    if (url.searchParams.get("code_challenge_method") !== "S256") return json(400, {});
    challenges.set(code, url.searchParams.get("code_challenge"));
    const callback = new URL(url.searchParams.get("callback_url"));
    callback.searchParams.set("code", code);
    return send(302, "", { location: callback.href });
  }
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const payload = Buffer.concat(chunks);
  if (path === "/api/v1/auth/keys") {
    const grant = JSON.parse(payload);
    if (createHash("sha256").update(grant.code_verifier).digest("base64url") !== challenges.get(grant.code)) return json(403, {});
    challenges.delete(grant.code);
    const key = `fixture-or-${randomUUID()}`;
    accounts.set(key, randomUUID());
    return json(200, { key });
  }
  const account = accounts.get(req.headers.authorization?.slice(7));
  if (!account) return json(401, {});
  if (path === "/api/v1/models/user") return json(200, { data: [{ id: "fixture/chat" }] });
  if (path === "/api/v1/audio/speech/models") return json(200, { data: [{ id: "fixture/tts" }] });
  // fixture/chat is listed twice, so the catalog shows one model with both types.
  if (path === "/api/v1/audio/transcriptions/models") return json(200, { data: [{ id: "fixture/asr" }, { id: "fixture/chat" }] });
  if (path === "/api/v1/audio/speech/models/fixture/tts") return json(200, { output_modalities: [{ supported_parameters: { voice: { values: ["alba"] } } }] });
  if (path === "/api/v1/chat/completions") {
    const chat = JSON.parse(payload);
    if (chat.model !== "fixture/chat" || !chat.messages?.length) return json(400, {});
    if (!chat.stream) return json(200, { system_fingerprint: account, choices: [{ message: { content: "Hello" } }] });
    return send(200, 'data: {"choices":[{"index":0,"delta":{"content":"Hello"}}]}\n\ndata: [DONE]\n\n', { "content-type": "text/event-stream" });
  }
  if (path === "/api/v1/audio/speech") {
    const speech = JSON.parse(payload);
    if (speech.voice !== "alba" || speech.model !== "fixture/tts" || !speech.input || speech.response_format !== "wav") return json(400, {});
    return send(200, tone(), { "content-type": "audio/wav" });
  }
  if (path === "/api/v1/audio/transcriptions") {
    const form = await new Response(payload, { headers: { "content-type": req.headers["content-type"] } }).formData();
    if (form.get("model") !== "fixture/asr" || !(form.get("file") instanceof File) ||
      !Buffer.from(await form.get("file").arrayBuffer()).equals(tone())) return json(400, {});
    return json(200, { text: "A tone" });
  }
  return json(404, {});
}
