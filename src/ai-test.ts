/**
 * The test model, gizlet/test: every AI endpoint answers it with fixed content, for any signed-in
 * account, without OpenRouter or credits. A handheld's Settings test uses it to check the path
 * from an app through the OS gateway, the official site or mirror and the account's session to
 * the speaker, and developers use it while building an app. Streamed replies arrive in several
 * chunks a moment apart, so a proxy that buffers them shows.
 */

export const TEST_MODEL = "gizlet/test";
export const TEST_REPLY = "Hello from Gizlet. The AI gateway works.";
export const TEST_TRANSCRIPT = "Hello from Gizlet.";
export const TEST_VOICE = "gizlet";
const CHUNK_DELAY_MS = 80;

/** The kinds of request a model serves, from the OpenRouter catalog it is listed in. */
export type ModelType = "chat" | "speech" | "transcription";

export const testModelEntry = () => ({
  id: TEST_MODEL, object: "model", created: 0, owned_by: "gizlet", types: ["chat", "speech", "transcription"] as ModelType[],
});

const noStore = { "cache-control": "no-store" };

function fail(status: number, code: string, message: string) {
  return Response.json({ error: { type: code, code, message } }, { status, headers: noStore });
}

/** Whether `request`, to one of the AI endpoints under /api/v1, names the test model. Reads a copy of the body. */
export async function asksForTestModel(request: Request): Promise<boolean> {
  const url = new URL(request.url);
  const path = url.pathname.slice("/api/v1".length);
  if (path === "/models") return false;
  if (path === "/audio/voices") return url.searchParams.get("model") === TEST_MODEL;
  const type = request.headers.get("content-type") ?? "";
  try {
    if (/^application\/json(?:\s*;|$)/i.test(type)) return (await request.clone().json<{ model?: unknown }>())?.model === TEST_MODEL;
    if (path === "/audio/transcriptions" && /^multipart\/form-data\s*;/i.test(type)) {
      return (await request.clone().formData()).get("model") === TEST_MODEL;
    }
  } catch {
    // An unreadable body is not a test request; OpenRouter answers it.
  }
  return false;
}

let tone: Uint8Array | undefined;

/** A short two-note chime: 16 kHz, mono, 16-bit PCM WAV. */
export function testSpeech(): Uint8Array {
  if (tone) return tone;
  const rate = 16000;
  const notes = [659.25, 987.77];
  const noteSamples = rate * 0.25;
  const samples = noteSamples * notes.length;
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (offset: number, text: string) => [...text].forEach((ch, i) => view.setUint8(offset + i, ch.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, bytes.length - 8, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) {
    const note = Math.floor(i / noteSamples);
    const t = (i % noteSamples) / rate;
    const envelope = Math.min(1, t / 0.01) * Math.exp(-6 * t);
    view.setInt16(44 + i * 2, Math.round(9000 * envelope * Math.sin(2 * Math.PI * notes[note]! * t)), true);
  }
  return (tone = bytes);
}

function completion() {
  return {
    id: "chatcmpl-gizlet-test", object: "chat.completion", created: Math.floor(Date.now() / 1000), model: TEST_MODEL,
    choices: [{ index: 0, message: { role: "assistant", content: TEST_REPLY }, finish_reason: "stop" }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

/** The reply as OpenAI's chat.completion.chunk events, a few words at a time. */
function streamed(signal: AbortSignal) {
  const created = Math.floor(Date.now() / 1000);
  const chunk = (delta: Record<string, string>, finish: string | null = null) =>
    `data: ${JSON.stringify({ id: "chatcmpl-gizlet-test", object: "chat.completion.chunk", created, model: TEST_MODEL, choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  const events = [
    chunk({ role: "assistant", content: "" }),
    ...TEST_REPLY.split(/(?= )/).map((words) => chunk({ content: words })),
    chunk({}, "stop"),
    "data: [DONE]\n\n",
  ];
  const encoder = new TextEncoder();
  let next = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (next > 0) await new Promise((resolve) => setTimeout(resolve, CHUNK_DELAY_MS));
      if (signal.aborted) return controller.close();
      controller.enqueue(encoder.encode(events[next++]!));
      if (next === events.length) controller.close();
    },
  });
}

/** Answers a request for the test model on `/api/v1<path>`. */
export async function testInference(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.slice("/api/v1".length);
  if (path === "/audio/voices") return Response.json({ model: TEST_MODEL, data: [{ id: TEST_VOICE }] }, { headers: noStore });
  if (path === "/audio/transcriptions") {
    const form = await request.formData().catch(() => null);
    if (!(form?.get("file") instanceof File)) return fail(400, "invalid_request", "Send the recording as the multipart field file.");
    return Response.json({ text: TEST_TRANSCRIPT }, { headers: noStore });
  }
  const body = await request.json<Record<string, unknown>>().catch(() => null);
  if (path === "/chat/completions") {
    if (!Array.isArray(body?.messages) || !body.messages.length) return fail(400, "invalid_request", "Send at least one message.");
    if (body.stream !== true) return Response.json(completion(), { headers: noStore });
    return new Response(streamed(request.signal), { headers: { ...noStore, "content-type": "text/event-stream", "x-accel-buffering": "no" } });
  }
  if (path === "/audio/speech") {
    if (typeof body?.input !== "string" || !body.input || typeof body.voice !== "string" || !body.voice) {
      return fail(400, "invalid_request", "Send input and a voice from GET /audio/voices.");
    }
    return new Response(testSpeech(), { headers: { ...noStore, "content-type": "audio/wav" } });
  }
  return fail(404, "not_found", "No such endpoint.");
}
