const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PORT = process.env.PORT || 3000;
const DB_FILE = path.join("/tmp", "proposals.json");
const CLICKUP_SECRET = process.env.CLICKUP_WEBHOOK_SECRET || "";

function loadDB() {
  if (!fs.existsSync(DB_FILE)) return { proposals: [] };
  try { return JSON.parse(fs.readFileSync(DB_FILE, "utf8")); }
  catch { return { proposals: [] }; }
}

function saveDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function verifyClickUpSignature(body, signature) {
  if (!CLICKUP_SECRET || !signature) return true;
  const hmac = crypto.createHmac("sha256", CLICKUP_SECRET).update(body).digest("hex");
  return hmac === signature;
}

function parseBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => (data += chunk));
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

function cors(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-signature");
}

function json(res, status, data) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(data));
}

function serveFile(res, filePath, contentType) {
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(404); res.end("Not found"); return; }
    res.writeHead(200, { "Content-Type": contentType });
    res.end(data);
  });
}

function extractFromClickUp(payload) {
  const history = payload.history_items || [];
  const statusChange = history.find(h => h.field === "status");
  const newStatus = statusChange?.after?.status?.toLowerCase() || "";
  const isWon = ["closed", "won", "complete", "completed", "closed - won"].includes(newStatus);
  const custom = payload.task?.custom_fields || [];
  const getField = (name) => {
    const f = custom.find(c => c.name?.toLowerCase().includes(name.toLowerCase()));
    return f?.value || f?.type_config?.options?.find(o => o.id === f.value)?.name || "";
  };
  return {
    isWon,
    proposal: {
      id: `cu_${payload.task_id || Date.now()}`,
      name: payload.task?.name || "Untitled Proposal",
      client: getField("client") || getField("brand") || getField("company") || "—",
      value: parseFloat(getField("value") || getField("budget") || getField("amount") || 0),
      type: getField("type") || getField("activation") || getField("category") || "Brand Experience",
      month: new Date().toISOString().slice(0, 7),
      closedAt: new Date().toISOString(),
      source: "clickup",
      taskId: payload.task_id,
    },
  };
}

const server = http.createServer(async (req, res) => {
  cors(res);
  if (req.method === "OPTIONS") { res.writeHead(204); res.end(); return; }
  const url = new URL(req.url, `http://localhost:${PORT}`);

  if (req.method === "GET" && url.pathname === "/") {
    return serveFile(res, path.join(__dirname, "index.html"), "text/html");
  }
  if (req.method === "GET" && url.pathname === "/app.js") {
    return serveFile(res, path.join(__dirname, "app.js"), "application/javascript");
  }
  if (req.method === "GET" && url.pathname === "/api/proposals") {
    const db = loadDB();
    return json(res, 200, db.proposals);
  }
  if (req.method === "POST" && url.pathname === "/api/proposals") {
    const body = await parseBody(req);
    let proposal;
    try { proposal = JSON.parse(body); } catch { return json(res, 400, { error: "Invalid JSON" }); }
    const db = loadDB();
    const entry = {
      id: `manual_${Date.now()}`,
      name: proposal.name || "Untitled",
      client: proposal.client || "—",
      value: parseFloat(proposal.value) || 0,
      type: proposal.type || "Brand Experience",
      month: proposal.month || new Date().toISOString().slice(0, 7),
      closedAt: new Date().toISOString(),
      source: "manual",
    };
    db.proposals.unshift(entry);
    saveDB(db);
    return json(res, 201, entry);
  }
  if (req.method === "DELETE" && url.pathname.startsWith("/api/proposals/")) {
    const id = url.pathname.split("/").pop();
    const db = loadDB();
    db.proposals = db.proposals.filter(p => p.id !== id);
    saveDB(db);
    return json(res, 200, { ok: true });
  }
  if (req.method === "POST" && url.pathname === "/webhook/clickup") {
    const body = await parseBody(req);
    const sig = req.headers["x-signature"] || "";
    if (!verifyClickUpSignature(body, sig)) return json(res, 401, { error: "Invalid signature" });
    let payload;
    try { payload = JSON.parse(body); } catch { return json(res, 400, { error: "Bad JSON" }); }
    if (payload.event !== "taskStatusUpdated") return json(res, 200, { skipped: true });
    const { isWon, proposal } = extractFromClickUp(payload);
    if (!isWon) return json(res, 200, { skipped: "status not won" });
    const db = loadDB();
    const exists = db.proposals.find(p => p.taskId === proposal.taskId);
    if (exists) return json(res, 200, { skipped: "duplicate" });
    db.proposals.unshift(proposal);
    saveDB(db);
    return json(res, 201, proposal);
  }
  res.writeHead(404); res.end("Not found");
});

server.listen(PORT, () => {
  console.log(`✅ Proposals Tracker running at http://localhost:${PORT}`);
});
