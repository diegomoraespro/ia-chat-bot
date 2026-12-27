import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { errorResponse } from "../lib/errors.mjs";
import { GET as getDocuments, DELETE as deleteDocuments } from "../app/api/documentos/route.js";
import { POST as postQuestion } from "../app/api/perguntar/route.js";
import { POST as postUpload } from "../app/api/upload/route.js";

test("upstream 503 is reported as a temporary AI service outage", async () => {
  const error = Object.assign(new Error("Service unavailable"), { status: 503 });
  const response = errorResponse(error, "fallback");
  const result = await response.json();

  assert.equal(response.status, 503);
  assert.match(result.erro, /Gemini API está temporariamente indisponível/);
});

test("chat rejects invalid history before making an AI request", async () => {
  const request = new Request("http://localhost/api/perguntar", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      message: "Oi",
      history: [{ role: "system", content: "não permitido" }]
    })
  });
  const response = await postQuestion(request);

  assert.equal(response.status, 400);
  assert.match((await response.json()).erro, /histórico/);
});

test("chat rejects a non-object JSON payload", async () => {
  const request = new Request("http://localhost/api/perguntar", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "null"
  });
  const response = await postQuestion(request);

  assert.equal(response.status, 400);
});

test("chat automatically uses general AI when no PDF is available", async () => {
  const originalGeminiKey = process.env.GEMINI_API_KEY;
  const originalGoogleKey = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GOOGLE_API_KEY;

  try {
    const request = new Request("http://localhost/api/perguntar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        message: "Como faço pipoca?",
        sessionId: randomUUID()
      })
    });
    const response = await postQuestion(request);

    assert.equal(response.status, 503);
    assert.match((await response.json()).erro, /Configure GEMINI_API_KEY/);
  } finally {
    if (originalGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = originalGeminiKey;
    if (originalGoogleKey === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = originalGoogleKey;
  }
});

test("upload requires a temporary session id", async () => {
  const formData = new FormData();
  formData.append("arquivos", new File(["texto"], "notas.pdf", { type: "application/pdf" }));
  const response = await postUpload(new Request("http://localhost/api/upload", {
    method: "POST",
    body: formData
  }));

  assert.equal(response.status, 400);
});

test("upload ignores non-PDF files and reports the validation warning", async () => {
  const sessionId = randomUUID();
  const formData = new FormData();
  formData.append("sessionId", sessionId);
  formData.append("arquivos", new File(["texto"], "notas.txt", { type: "text/plain" }));
  const request = new Request("http://localhost/api/upload", { method: "POST", body: formData });
  const response = await postUpload(request);
  const result = await response.json();

  assert.equal(response.status, 422);
  assert.match(result.erro, /somente arquivos PDF/);
  assert.deepEqual(result.documentos, []);
});

test("upload accounts for multipart overhead separately from the 20 MB file limit", async () => {
  const sessionId = randomUUID();
  const formData = new FormData();
  formData.append("sessionId", sessionId);
  formData.append("arquivos", new File(["texto"], "notas.txt", { type: "text/plain" }));
  const request = new Request("http://localhost/api/upload", {
    method: "POST",
    headers: { "content-length": String(20 * 1024 * 1024 + 4096) },
    body: formData
  });
  const response = await postUpload(request);
  const result = await response.json();

  assert.equal(response.status, 422);
  assert.match(result.erro, /somente arquivos PDF/);
});

test("upload rejects a file with a PDF extension but invalid PDF content", async () => {
  const sessionId = randomUUID();
  const formData = new FormData();
  formData.append("sessionId", sessionId);
  formData.append("arquivos", new File(["not a PDF"], "notas.pdf", { type: "application/pdf" }));
  const request = new Request("http://localhost/api/upload", { method: "POST", body: formData });
  const response = await postUpload(request);
  const result = await response.json();

  assert.equal(response.status, 422);
  assert.match(result.erro, /não parece ser um PDF válido/);
});

test("documents are scoped to a temporary session and can be cleared", async () => {
  const sessionId = randomUUID();
  const url = `http://localhost/api/documentos?sessionId=${sessionId}`;
  const listResponse = await getDocuments(new Request(url));
  assert.equal(listResponse.status, 200);
  assert.deepEqual((await listResponse.json()).documentos, []);

  const deleteResponse = await deleteDocuments(new Request(url, { method: "DELETE" }));
  assert.equal(deleteResponse.status, 200);
  assert.deepEqual(await deleteResponse.json(), { ok: true });
});
