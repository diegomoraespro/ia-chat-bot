export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "AppError";
    this.status = status;
  }
}

export function errorResponse(error, fallbackMessage) {
  if (error instanceof AppError) {
    return Response.json({ erro: error.message }, { status: error.status });
  }

  const status = error && typeof error === "object" ? Number(error.status) : NaN;
  const upstreamMessage = {
    429: "A API da IA atingiu um limite de uso. Aguarde e tente novamente ou confira a cota do projeto.",
    503: "A Gemini API está temporariamente indisponível. Tente novamente em alguns instantes."
  }[status];

  console.error("Request failed", {
    errorName: error instanceof Error ? error.name : "UnknownError",
    status: Number.isFinite(status) ? status : undefined,
    errorMessage: error instanceof Error ? error.message.slice(0, 300) : undefined
  });
  if (upstreamMessage) {
    return Response.json({ erro: upstreamMessage }, { status });
  }
  return Response.json({ erro: fallbackMessage }, { status: 500 });
}
