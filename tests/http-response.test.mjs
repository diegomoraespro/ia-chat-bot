import test from "node:test";
import assert from "node:assert/strict";
import { readJsonResponse } from "../lib/http-response.mjs";

test("JSON response helper reports an empty upstream response with its HTTP status", async () => {
  await assert.rejects(
    readJsonResponse(new Response(null, { status: 504 })),
    /sem conteúdo \(HTTP 504\).*logs do Vercel/
  );
});

test("JSON response helper reports non-JSON upstream responses", async () => {
  await assert.rejects(
    readJsonResponse(new Response("<html>error</html>", { status: 502 })),
    /resposta inválida \(HTTP 502\).*logs do Vercel/
  );
});
