/**
 * 7 Alem Auth API + Discord Bot + Aiven MySQL
 */

require("dotenv").config();

const express = require("express");
const cors = require("cors");
const { v4: uuidv4 } = require("uuid");
const store = require("./store");
const { startDiscordBot } = require("./bot");

const app = express();
const PORT = process.env.PORT || 3000;
const ADMIN_SECRET = process.env.ADMIN_SECRET || "troque-este-secret";
const PRODUCT_NAME = process.env.PRODUCT_NAME || "7 Alem External";

app.use(cors());
app.use(express.json({ limit: "32kb" }));

function requireAdmin(req, res, next) {
  const secret = req.header("X-Admin-Secret") || "";
  if (!secret || secret !== ADMIN_SECRET) {
    return res.status(401).json({ success: false, message: "Unauthorized" });
  }
  next();
}

app.get("/health", async (_req, res) => {
  try {
    const p = store.getPool();
    await p.query("SELECT 1");
    res.json({
      ok: true,
      product: PRODUCT_NAME,
      db: "mysql",
      discord: Boolean(process.env.DISCORD_TOKEN),
      time: new Date().toISOString()
    });
  } catch (err) {
    res.status(500).json({ ok: false, message: err.message });
  }
});

app.post("/api/check", async (req, res) => {
  try {
    const key = store.normalizeKey(req.body?.key);
    if (!key) {
      return res.status(400).json({ success: false, exists: false, message: "Key vazia." });
    }

    const entry = await store.getKey(key);
    if (!entry) {
      return res.json({ success: true, exists: false, message: "Login nao encontrado." });
    }
    if (!entry.active) {
      return res.json({ success: true, exists: false, message: "Key desativada." });
    }
    if (store.isExpired(entry)) {
      return res.json({ success: true, exists: false, message: "Key expirada." });
    }

    return res.json({
      success: true,
      exists: true,
      message: "Login encontrado.",
      username: entry.username || null,
      expiresAt: entry.expiresAt
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, exists: false, message: "Erro interno." });
  }
});

app.post("/api/auth", async (req, res) => {
  try {
    const key = store.normalizeKey(req.body?.key);
    const hwid = String(req.body?.hwid || "").trim();
    const product = String(req.body?.product || PRODUCT_NAME).trim();

    if (!key) {
      return res.status(400).json({ success: false, message: "Digite sua key." });
    }
    if (!hwid || hwid === "unknown") {
      return res.status(400).json({ success: false, message: "HWID invalido." });
    }
    if (product && product !== PRODUCT_NAME) {
      return res.status(403).json({
        success: false,
        message: `Produto invalido. Esperado: ${PRODUCT_NAME}`
      });
    }

    const result = await store.bindOrCheckHwid(key, hwid);
    if (!result.ok) {
      return res.status(result.code || 403).json({ success: false, message: result.message });
    }

    return res.json({
      success: true,
      message: "Login realizado com sucesso!",
      username: result.username,
      expiresAt: result.expiresAt,
      sessionId: uuidv4()
    });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: "Erro interno." });
  }
});

app.post("/api/admin/create-key", requireAdmin, async (req, res) => {
  try {
    const result = await store.createKey({
      days: Number(req.body?.days ?? 30),
      maxDevices: Number(req.body?.maxDevices ?? 1),
      note: String(req.body?.note || ""),
      username: String(req.body?.username || "User"),
      key: req.body?.key
    });
    const status = result.success ? 200 : result.message.includes("existe") ? 409 : 400;
    return res.status(status).json(result);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: "Erro interno." });
  }
});

app.get("/api/admin/keys", requireAdmin, async (_req, res) => {
  try {
    return res.json({ success: true, keys: await store.listKeys() });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: "Erro interno." });
  }
});

app.delete("/api/admin/keys/:key", requireAdmin, async (req, res) => {
  try {
    const result = await store.deleteKey(req.params.key);
    return res.status(result.success ? 200 : 404).json(result);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: "Erro interno." });
  }
});

app.post("/api/admin/reset-hwid", requireAdmin, async (req, res) => {
  try {
    const result = await store.resetHwid(req.body?.key);
    return res.status(result.success ? 200 : 404).json(result);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ success: false, message: "Erro interno." });
  }
});

async function main() {
  await store.initSchema();
  console.log("[MySQL] schema ok (Aiven)");

  app.listen(PORT, async () => {
    console.log(`[7 Alem Auth] listening on :${PORT}`);
    console.log(`[7 Alem Auth] product=${PRODUCT_NAME}`);

    try {
      await startDiscordBot();
    } catch (err) {
      console.error("[Discord] falha ao iniciar bot:", err.message || err);
    }
  });
}

main().catch((err) => {
  console.error("[Fatal]", err);
  process.exit(1);
});
