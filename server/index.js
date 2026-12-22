import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handleRescue } from "../lib/handle.js";

const app = express();
app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "ClassRescue backend", time: new Date().toISOString() });
});

app.post("/api/rescue", async (req, res) => {
  try {
    // LLM_API_KEY is read only here, on the server — never sent to the browser.
    const result = await handleRescue(req.body ?? {}, process.env);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err?.message ?? err) });
  }
});

// In production (vite build), the backend also serves the frontend.
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
app.use(express.static(path.join(root, "dist")));
app.get("*", (_req, res) => {
  res.sendFile(path.join(root, "dist", "index.html"), (err) => {
    if (err) res.status(404).send("Frontend not built yet. Run: npm run dev (dev mode) ya npm run build");
  });
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => console.log(`ClassRescue backend running at http://localhost:${PORT}`));
