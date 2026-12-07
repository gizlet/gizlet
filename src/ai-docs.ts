const text = { type: "string" };
const binary = { type: "string", format: "binary" };
const object = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, required });
const array = (items: unknown) => ({ type: "array", items });
const json = (schema: unknown) => ({ "application/json": { schema } });
const response = (description: string, content: Record<string, unknown>) => ({ description, content });
const errors = Object.fromEntries(Object.entries({
  "401": "Supply a valid Gizlet bearer token.", "403": "Connect OpenRouter in your account.", "402": "Check your OpenRouter balance.",
  "429": "Rate limit reached.", "502": "Upstream unavailable.",
}).map(([status, description]) => [status, response(description, json(object({ error: object({ message: text, code: text }) })))]));
const body = (content: Record<string, unknown>) => ({ required: true, content });
const model = { type: "string", description: "A model ID from GET /models whose types include this endpoint's kind, or gizlet/test for fixed test responses." };
const types = { type: "array", items: { type: "string", enum: ["chat", "speech", "transcription"] }, description: "What the model serves: chat completions, speech, transcription." };

export const aiSpec = {
  openapi: "3.0.3",
  info: { title: "Gizlet AI", version: "1", description: "Connect OpenRouter on your Gizlet account page. Use your Gizlet access token to send requests billed to your connected account. Try it out sends real requests. The model gizlet/test answers every endpoint with fixed content, free and without OpenRouter." },
  servers: [{ url: "/api/v1" }],
  security: [{ gizletToken: [] }],
  components: { securitySchemes: { gizletToken: { type: "http", scheme: "bearer", description: "A Gizlet personal API key from Account → Security, or a session access token from device authorization." } } },
  paths: {
    "/models": { get: { operationId: "listModels", summary: "List chat and audio models", responses: {
      "200": response("Model catalog", json(object({ object: text, data: array(object({ id: text, owned_by: text, object: text, created: { type: "integer" }, types })) }))), ...errors,
    } } },
    "/chat/completions": { post: { operationId: "createChatCompletion", summary: "Chat or stream a response", requestBody: body(json(object({
      model, messages: array(object({ role: text, content: text }, ["role", "content"])), stream: { type: "boolean", default: false },
    }, ["model", "messages"]))), responses: {
      "200": response("Completion or SSE chunks", { ...json(object({ id: text, choices: array({ type: "object" }) })), "text/event-stream": { schema: text } }), ...errors,
    } } },
    "/audio/voices": { get: { operationId: "listVoices", summary: "List voices for a speech model", parameters: [{ name: "model", in: "query", required: true, schema: model, example: "x-ai/grok-voice-tts-1.0" }], responses: {
      "200": response("Voice IDs accepted by this model", json(object({ model, data: array(object({ id: text })) }))), ...errors,
    } } },
    "/audio/speech": { post: { operationId: "createSpeech", summary: "Generate audio", requestBody: body(json(object({
      model, voice: { ...text, description: "An ID returned by GET /audio/voices for this model." }, input: text, response_format: { ...text, example: "wav" },
    }, ["model", "input", "voice"]))), responses: {
      "200": response("Audio in the requested format", { "audio/wav": { schema: binary }, "audio/mpeg": { schema: binary }, "application/octet-stream": { schema: binary } }), ...errors,
    } } },
    "/audio/transcriptions": { post: { operationId: "createTranscription", summary: "Transcribe a recording", requestBody: body({
      "multipart/form-data": { schema: object({ model, file: binary, language: text }, ["model", "file"]) },
    }), responses: { "200": response("Transcript", json(object({ text }))), ...errors } } },
  },
};

export const aiDocs = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Gizlet AI API</title><link rel="stylesheet" href="/static/vendor/swagger-ui/swagger-ui.css"></head>
<body><div id="swagger-ui"></div><script src="/static/vendor/swagger-ui/swagger-ui-bundle.js"></script>
<script src="/static/app/ai-docs.js"></script></body></html>`;
