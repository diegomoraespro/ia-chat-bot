import { AppError, errorResponse } from "../../../lib/errors.mjs";
import { generateChatReply } from "../../../lib/gemini.mjs";
import { findRelevantChunks, hasDocuments } from "../../../lib/pdf-store.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readHistory(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value)) {
    throw new AppError(400, "O histórico da conversa está inválido.");
  }

  return value.slice(-8).map((entry) => {
    if (!entry || !["user", "assistant"].includes(entry.role)) {
      throw new AppError(400, "O histórico da conversa contém uma mensagem inválida.");
    }
    const content = typeof entry.content === "string" ? entry.content : entry.message;
    if (typeof content !== "string" || content.length > 2000) {
      throw new AppError(400, "Uma mensagem do histórico excede o limite permitido.");
    }
    return { role: entry.role, content };
  });
}

export async function POST(request) {
  let payload;
  try {
    payload = await request.json();
  } catch {
    return Response.json({ erro: "Envie uma pergunta válida em JSON." }, { status: 400 });
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return Response.json({ erro: "Envie uma pergunta válida em JSON." }, { status: 400 });
  }

  const question = typeof payload.message === "string" ? payload.message : payload.pergunta;
  if (typeof question !== "string" || !question.trim() || question.length > 2000) {
    return Response.json({ erro: "A pergunta deve ter entre 1 e 2000 caracteres." }, { status: 400 });
  }

  try {
    const history = readHistory(payload.history ?? payload.historico);
    if (payload.sessionId !== undefined && typeof payload.sessionId !== "string") {
      throw new AppError(400, "A sessão da pesquisa é inválida.");
    }
    let useRag = false;
    if (payload.sessionId) {
      try {
        useRag = hasDocuments(payload.sessionId);
      } catch (error) {
        if (!(error instanceof AppError) || error.status !== 410) throw error;
      }
    }
    const chunks = useRag
      ? await findRelevantChunks(payload.sessionId, question.trim())
      : [];
    const responseMode = useRag ? "rag" : "free";
    const reply = await generateChatReply(question.trim(), history, chunks, undefined, { mode: responseMode });
    const citations = chunks.map((chunk) => ({
      documento: chunk.document,
      pagina: chunk.page,
      trecho: chunk.text
    }));
    return Response.json({
      reply,
      resposta: reply,
      citations,
      citacoes: citations
    });
  } catch (error) {
    return errorResponse(error, "Não foi possível gerar uma resposta. Verifique a configuração da IA e tente novamente.");
  }
}
