import { AppError, errorResponse } from "../../../lib/errors.mjs";
import { addPdf, isValidSessionId, listDocuments } from "../../../lib/pdf-store.mjs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const maxUploadBytes = 20 * 1024 * 1024;
const maxMultipartOverhead = 1024 * 1024;
const maxRequestBytes = maxUploadBytes + maxMultipartOverhead;

function isFile(value) {
  return value !== null
    && typeof value === "object"
    && "arrayBuffer" in value
    && "name" in value
    && "size" in value;
}

export async function POST(request) {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > maxRequestBytes) {
    return Response.json({ erro: "O envio excede o limite total de 20 MB." }, { status: 413 });
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return Response.json({ erro: "Não foi possível ler os arquivos enviados." }, { status: 400 });
  }

  const sessionId = formData.get("sessionId");
  if (!isValidSessionId(sessionId)) {
    return Response.json({ erro: "Inicie uma nova pesquisa antes de enviar os arquivos." }, { status: 400 });
  }

  const files = [...formData.getAll("arquivos"), ...formData.getAll("files"), ...formData.getAll("file")]
    .filter(isFile);
  if (!files.length) {
    return Response.json({ erro: "Selecione ao menos um arquivo PDF." }, { status: 400 });
  }
  if (files.reduce((total, file) => total + file.size, 0) > maxUploadBytes) {
    return Response.json({ erro: "O tamanho total dos arquivos deve ser de no máximo 20 MB por envio." }, { status: 413 });
  }

  const documents = [];
  const warnings = [];
  let failureStatus = 422;
  for (const file of files) {
    if (!file.name.toLowerCase().endsWith(".pdf")) {
      warnings.push(`${file.name}: envie somente arquivos PDF.`);
      continue;
    }
    try {
      const document = await addPdf(sessionId, file.name, Buffer.from(await file.arrayBuffer()));
      documents.push(document);
    } catch (error) {
      if (error instanceof AppError) {
        failureStatus = Math.max(failureStatus, error.status);
        warnings.push(`${file.name}: ${error.message}`);
      } else {
        console.error("PDF upload failed", {
          errorName: error instanceof Error ? error.name : "UnknownError",
          status: error && typeof error === "object" && "status" in error ? error.status : undefined
        });
        warnings.push(`${file.name}: não foi possível processar o PDF. Verifique a chave da API e tente novamente.`);
      }
    }
  }

  const currentDocuments = await listDocuments(sessionId);
  if (!documents.length) {
    return Response.json({
      erro: warnings[0] || "Nenhum PDF foi processado.",
      detalhes: warnings.slice(1),
      documentos: currentDocuments
    }, { status: failureStatus });
  }

  return Response.json({
    mensagem: `${documents.length} PDF(s) adicionado(s) à base.`,
    documentos: currentDocuments,
    avisos: warnings
  });
}
