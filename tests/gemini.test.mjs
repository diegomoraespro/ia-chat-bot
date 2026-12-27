import test from "node:test";
import assert from "node:assert/strict";
import { CHAT_MODEL, generateChatReply } from "../lib/gemini.mjs";

test("retries a normal chat request once after a 503", async () => {
  let calls = 0;
  const ai = {
    models: {
      async generateContent(request) {
        calls += 1;
        assert.equal(request.model, CHAT_MODEL);
        assert.match(request.contents.at(-1).parts[0].text, /Converse naturalmente/);
        if (calls === 1) {
          throw Object.assign(new Error("Service unavailable"), { status: 503 });
        }
        return { text: "Coloque o milho e um pouco de óleo em uma panela." };
      }
    }
  };

  const reply = await generateChatReply("Como faço pipoca?", [], [], ai);

  assert.equal(reply, "Coloque o milho e um pouco de óleo em uma panela.");
  assert.equal(calls, 2);
});
