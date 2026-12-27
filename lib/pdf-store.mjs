import { PDFParse, PasswordException } from "pdf-parse";
import { AppError } from "./errors.mjs";
import { createGeminiClient, EMBEDDING_MODEL } from "./gemini.mjs";

const maxChunkLength = 1400;
const chunkOverlap = 150;
const sessionTtlMs = 30 * 60 * 1000;
const sessionStoreKey = Symbol.for("carraro.pdf-sessions");
const sessionIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const sessions = globalThis[sessionStoreKey] || new Map();
globalThis[sessionStoreKey] = sessions;

export function isValidSessionId(sessionId) {
  return typeof sessionId === "string" && sessionIdPattern.test(sessionId);
}

function scheduleSessionExpiry(sessionId, session) {
  clearTimeout(session.cleanupTimer);
  session.expiresAt = Date.now() + sessionTtlMs;
  session.cleanupTimer = setTimeout(() => {
    if (sessions.get(sessionId) === session && session.expiresAt <= Date.now()) {
      sessions.delete(sessionId);
    }
  }, sessionTtlMs);
  session.cleanupTimer.unref?.();
}

function getSession(sessionId, { create = false } = {}) {
  if (!isValidSessionId(sessionId)) {
    throw new AppError(400, "A sessão da pesquisa é inválida. Inicie uma nova pesquisa.");
  }

  let session = sessions.get(sessionId);
  if (session && session.expiresAt <= Date.now()) {
    clearTimeout(session.cleanupTimer);
    sessions.delete(sessionId);
    session = undefined;
  }
  if (!session && !create) {
    throw new AppError(410, "A pesquisa expirou. Envie o PDF novamente para continuar.");
  }
  if (!session) {
    session = { documents: [], chunks: [], expiresAt: 0, cleanupTimer: null };
    sessions.set(sessionId, session);
  }
  scheduleSessionExpiry(sessionId, session);
  return session;
}

export function chunkPageText(text, maxLength = maxChunkLength, overlap = chunkOverlap) {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  if (maxLength < 2 || overlap < 0 || overlap >= maxLength) {
    throw new RangeError("Invalid text chunk settings.");
  }

  const chunks = [];
  let start = 0;
  while (start < normalized.length) {
    let end = Math.min(start + maxLength, normalized.length);
    if (end < normalized.length) {
      const boundary = normalized.lastIndexOf(" ", end);
      if (boundary > start + Math.floor(maxLength / 2)) end = boundary;
    }

    const chunk = normalized.slice(start, end).trim();
    if (chunk) chunks.push(chunk);
    if (end >= normalized.length) break;
    start = Math.max(start + 1, end - overlap);
  }
  return chunks;
}

export function cosineSimilarity(left, right) {
  if (!left.length || left.length !== right.length) return 0;
  let dot = 0;
  let leftNorm = 0;
  let rightNorm = 0;
  for (let index = 0; index < left.length; index += 1) {
    dot += left[index] * right[index];
    leftNorm += left[index] ** 2;
    rightNorm += right[index] ** 2;
  }
  if (!leftNorm || !rightNorm) return 0;
  return dot / (Math.sqrt(leftNorm) * Math.sqrt(rightNorm));
}

function safePdfName(originalName) {
  const basename = String(originalName).split(/[\\/]/).pop() || "documento.pdf";
  const safeName = basename.replace(/[^\p{L}\p{N}._ -]/gu, "_").trim().replace(/[. ]+$/, "");
  if (!safeName || !safeName.toLowerCase().endsWith(".pdf")) {
    throw new AppError(400, "Envie um arquivo com extensão .pdf.");
  }
  return safeName;
}

export async function extractPdfChunks(buffer, documentName) {
  let parser;
  let extractionFailed = false;
  try {
    parser = new PDFParse({ data: new Uint8Array(buffer), verbosity: 0 });
    const result = await parser.getText();
    const chunks = result.pages.flatMap((page) =>
      chunkPageText(page.text).map((text) => ({
        document: documentName,
        page: page.num,
        text
      }))
    );
    if (!chunks.length) {
      throw new AppError(422, "O PDF não contém texto selecionável para consulta.");
    }
    return chunks;
  } catch (error) {
    extractionFailed = true;
    if (error instanceof AppError) throw error;
    const errorName = error instanceof Error ? error.name : "UnknownError";
    const errorMessage = error instanceof Error
      ? error.message.replace(/[\r\n\t]+/g, " ").trim().slice(0, 180)
      : String(error).replace(/[\r\n\t]+/g, " ").trim().slice(0, 180);
    console.error("PDF text extraction failed", { errorName, errorMessage });
    if (error instanceof PasswordException || errorName === "PasswordException") {
      throw new AppError(422, "Este PDF está protegido por senha. Remova a proteção e envie o arquivo novamente.");
    }

    const diagnostic = errorMessage ? `: ${errorMessage}` : "";
    throw new AppError(422, `Não foi possível interpretar o PDF (${errorName}${diagnostic}). Tente exportar uma nova cópia do arquivo.`);
  } finally {
    if (parser) {
      try {
        await parser.destroy();
      } catch (error) {
        console.error("PDF parser cleanup failed", {
          errorName: error instanceof Error ? error.name : "UnknownError"
        });
        if (!extractionFailed) {
          throw new AppError(500, "Não foi possível liberar os recursos usados para ler o PDF.");
        }
      }
    }
  }
}

async function embedTexts(texts) {
  const ai = createGeminiClient();
  const vectors = [];
  for (let start = 0; start < texts.length; start += 32) {
    const batch = texts.slice(start, start + 32);
    const response = await ai.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: batch
    });
    const batchVectors = response.embeddings?.map((embedding) => embedding.values);
    if (!batchVectors || batchVectors.length !== batch.length || batchVectors.some((vector) => !vector?.length)) {
      throw new AppError(502, "Não foi possível preparar o PDF para busca. Tente novamente.");
    }
    vectors.push(...batchVectors);
  }
  return vectors;
}

function getUniqueDocumentName(session, originalName) {
  const name = safePdfName(originalName);
  const existing = new Set(session.documents.map((document) => document.nome.toLocaleLowerCase()));
  const extensionIndex = name.toLowerCase().lastIndexOf(".pdf");
  const stem = name.slice(0, extensionIndex);
  let candidate = name;
  let suffix = 1;
  while (existing.has(candidate.toLocaleLowerCase())) {
    candidate = `${stem} (${suffix}).pdf`;
    suffix += 1;
  }
  return candidate;
}

export function createSession(sessionId) {
  getSession(sessionId, { create: true });
}

export function listDocuments(sessionId) {
  return getSession(sessionId, { create: true }).documents.map((document) => ({ ...document }));
}

export function hasDocuments(sessionId) {
  return getSession(sessionId).documents.length > 0;
}

export function deleteSession(sessionId) {
  if (!isValidSessionId(sessionId)) {
    throw new AppError(400, "A sessão da pesquisa é inválida.");
  }
  const session = sessions.get(sessionId);
  if (session) clearTimeout(session.cleanupTimer);
  sessions.delete(sessionId);
}

export async function addPdf(sessionId, originalName, buffer, embed = embedTexts) {
  getSession(sessionId, { create: true });
  if (buffer.length < 5 || buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new AppError(422, "O arquivo enviado não parece ser um PDF válido.");
  }

  const chunks = await extractPdfChunks(buffer, safePdfName(originalName));
  let vectors;
  try {
    vectors = await embed(chunks.map((chunk) => chunk.text));
  } catch (error) {
    if (error && typeof error === "object" && Number(error.status) === 429) {
      throw new AppError(429, "A Gemini API atingiu um limite de requisições ou cota ao preparar o PDF. Aguarde e tente novamente ou confira os limites do projeto no Google AI Studio.");
    }
    throw error;
  }
  chunks.forEach((chunk, index) => {
    chunk.embedding = vectors[index];
  });

  const session = getSession(sessionId, { create: true });
  const documentName = getUniqueDocumentName(session, originalName);
  session.documents.push({ nome: documentName, tamanho: buffer.length });
  session.chunks.push(...chunks.map((chunk) => ({ ...chunk, document: documentName })));
  scheduleSessionExpiry(sessionId, session);
  return { nome: documentName, tamanho: buffer.length };
}

export async function findRelevantChunks(sessionId, question, limit = 4, embed = embedTexts) {
  if (!sessionId) return [];
  const session = getSession(sessionId);
  if (!session.chunks.length) return [];

  const [queryVector] = await embed([question]);
  return session.chunks
    .map((chunk) => ({ ...chunk, score: cosineSimilarity(queryVector, chunk.embedding) }))
    .filter((chunk) => chunk.score >= 0.3)
    .sort((left, right) => right.score - left.score)
    .slice(0, limit);
}
