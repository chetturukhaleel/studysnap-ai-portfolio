import Groq from "groq-sdk";
import { getEnv } from "../config/env.js";

function createClient() {
  const { groqApiKey } = getEnv();
  if (!groqApiKey) {
    throw new Error("GROQ_API_KEY is not configured");
  }
  return new Groq({ apiKey: groqApiKey, timeout: 45_000, maxRetries: 1 });
}

export async function groqText(prompt, { json = false, system = "" } = {}) {
  const client = createClient();
  const res = await client.chat.completions.create({
    model: getEnv().groqNotesModel,
    messages: [...(system ? [{ role: "system", content: system }] : []), { role: "user", content: prompt }],
    temperature: 0.2,
    ...(json ? { response_format: { type: "json_object" }, max_completion_tokens: 2048 } : {}),
  });
  return res.choices?.[0]?.message?.content || "";
}
