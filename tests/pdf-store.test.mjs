import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import {
  addPdf,
  chunkPageText,
  cosineSimilarity,
  createSession,
  deleteSession,
  extractPdfChunks,
  findRelevantChunks,
  listDocuments
} from "../lib/pdf-store.mjs";

function createPdfWithText(text) {
  const stream = `BT /F1 14 Tf 20 100 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`
  ];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  for (const [index, object] of objects.entries()) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  pdf += offsets.slice(1).map((offset) => `${String(offset).padStart(10, "0")} 00000 n \n`).join("");
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, "ascii");
}

test("PDF text is split into bounded chunks with overlap", () => {
  const text = "alfa bravo charlie delta echo foxtrot golf hotel india juliet kilo lima";
  const chunks = chunkPageText(text, 24, 6);

  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.length <= 24));
  assert.ok(chunks[0].split(" ").some((word) => chunks[1].startsWith(word)));
});

test("default PDF chunking uses fewer, larger overlapping chunks", () => {
  const chunks = chunkPageText("palavra ".repeat(350));

  assert.ok(chunks.length <= 3);
  assert.ok(chunks.every((chunk) => chunk.length <= 1400));
});

test("cosine similarity ranks aligned vectors and guards incompatible inputs", () => {
  assert.equal(cosineSimilarity([1, 0], [1, 0]), 1);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
  assert.equal(cosineSimilarity([1], [1, 2]), 0);
  assert.equal(cosineSimilarity([0, 0], [1, 1]), 0);
});

test("PDF text extraction preserves page number and selectable content", async () => {
  const chunks = await extractPdfChunks(createPdfWithText("Prazo de dez dias."), "prazo.pdf");

  assert.equal(chunks.length, 1);
  assert.equal(chunks[0].document, "prazo.pdf");
  assert.equal(chunks[0].page, 1);
  assert.match(chunks[0].text, /Prazo de dez dias/);
});

test("PDF text extraction exposes the parser diagnostic for malformed input", async () => {
  await assert.rejects(
    () => extractPdfChunks(Buffer.from("%PDF-1.4\nnot a valid PDF"), "invalido.pdf"),
    /Não foi possível interpretar o PDF \(InvalidPDFException/
  );
});

test("temporary PDF sessions isolate documents and can be cleared", async () => {
  const firstSessionId = randomUUID();
  const secondSessionId = randomUUID();
  const embed = async (texts) => texts.map(() => [1, 0]);
  const pdfBuffer = createPdfWithText("Prazo de dez dias.");
  createSession(firstSessionId);
  createSession(secondSessionId);

  await addPdf(firstSessionId, "prazo.pdf", pdfBuffer, embed);

  assert.deepEqual(listDocuments(firstSessionId), [{ nome: "prazo.pdf", tamanho: pdfBuffer.length }]);
  assert.deepEqual(listDocuments(secondSessionId), []);
  assert.equal((await findRelevantChunks(firstSessionId, "prazo", 4, embed)).length, 1);

  deleteSession(firstSessionId);
  deleteSession(secondSessionId);
  await assert.rejects(
    () => findRelevantChunks(firstSessionId, "prazo", 4, embed),
    /A pesquisa expirou/
  );
});

test("PDF upload preserves Gemini embedding rate-limit errors", async () => {
  const sessionId = randomUUID();
  const rateLimitError = Object.assign(new Error("quota exceeded"), { status: 429 });

  try {
    await assert.rejects(
      () => addPdf(sessionId, "prazo.pdf", createPdfWithText("Prazo de dez dias."), async () => {
        throw rateLimitError;
      }),
      (error) => {
        assert.equal(error.status, 429);
        assert.match(error.message, /limite de requisições ou cota/i);
        return true;
      }
    );
  } finally {
    deleteSession(sessionId);
  }
});
