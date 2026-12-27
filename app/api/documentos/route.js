import { AppError, errorResponse } from "../../../lib/errors.mjs";
import { deleteSession, isValidSessionId, listDocuments } from "../../../lib/pdf-store.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function readSessionId(request) {
  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!isValidSessionId(sessionId)) {
    throw new AppError(400, "A sessão da pesquisa é inválida. Inicie uma nova pesquisa.");
  }
  return sessionId;
}

export async function GET(request) {
  try {
    return Response.json({ documentos: listDocuments(readSessionId(request)) });
  } catch (error) {
    return errorResponse(error, "Não foi possível carregar os documentos.");
  }
}

export async function DELETE(request) {
  try {
    deleteSession(readSessionId(request));
    return Response.json({ ok: true });
  } catch (error) {
    return errorResponse(error, "Não foi possível encerrar a pesquisa.");
  }
}
