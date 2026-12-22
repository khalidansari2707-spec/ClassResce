import { handleRescue } from "../lib/handle.js";

export default async function handler(req, res) {
  if (req.method !== "POST") {
    res.status(405).json({ error: "Method not allowed" });
    return;
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : req.body ?? {};
    const result = await handleRescue(body, process.env); // LLM_API_KEY lives only here (server env)
    res.status(200).json(result);
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
}
