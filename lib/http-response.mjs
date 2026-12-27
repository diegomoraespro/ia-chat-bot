export async function readJsonResponse(response) {
  const body = await response.text();
  if (!body.trim()) {
    throw new Error(`O servidor respondeu sem conteúdo (HTTP ${response.status}). Consulte os logs do Vercel.`);
  }

  let result;
  try {
    result = JSON.parse(body);
  } catch {
    throw new Error(`O servidor retornou uma resposta inválida (HTTP ${response.status}). Consulte os logs do Vercel.`);
  }

  if (!result || typeof result !== "object" || Array.isArray(result)) {
    throw new Error(`O servidor retornou uma resposta inválida (HTTP ${response.status}). Consulte os logs do Vercel.`);
  }
  return result;
}
