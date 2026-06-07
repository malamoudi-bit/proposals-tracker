const API = "";  // same origin

const MONTHS_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const TYPE_COLORS = {
  "Brand Experience": "#c8f135",
  "Product Launch":   "#4f9cf9",
  "Event / Show":     "#fbbf24",
  "Road Show":        "#a78bfa",
  "Interactive":      "#34d399",
  "Other":            "#6b7280",
};

let allProposals = [];
let filtered = [];

// ── Init ──────────────────────────────────────────────────────────────────────
async function init() {
  populateMonthSelects();
  await refresh();
  // Poll every 15s for new ClickUp webhooks
  setInterval(refresh, 15000);
}

function populateMonthSelects() {
  const now = new Date();
  const sel1 = document.getElementById("filterMonth");
  const sel2 = document.getElementById("m-month");
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = d.toISOString().slice(0,7);
    const label = `${MONTHS_SHORT[d.getMonth()]} ${d.getFullYear()}`;
    sel1.add(new Option(label, val));
    sel2.add(new Option(label, val));
  }
  // Default m-month to current
  sel2.value = now.toISOString().slice(0,7);
}

async function refresh() {
  try {
    const res = await fetch(`${API}/api/proposals`);
    allProposals = await res.json();
    document.getElementById("lastSync").textContent = "Last sync: " + new Date().toLocaleTimeString();
    applyFilter();
  } catch(e) {
    document.getElementById("cuStatusText").textContent = "Server offline";
    document.getElementById("cuDot").style.background = "#f87171";
    document.getElementById("lastSync").textContent = "Could not reach server";
  }
}

function applyFilter() {
  const month = document.getElementById("filterMonth").value;
  const q = document.getElementById("searchInput").value.toLowerCase();
  filtered = allProposals.filter(p => {
    const matchMonth = month === "all" || p.month === month;
    const matchQ = !q || p.name.toLowerCase().includes(q) || (p.client||"").toLowerCase().includes(q);
    return matchMonth && matchQ;
  });
  renderStats();
  renderBars();
  renderDonut();
  renderTable();
}

// ── Stats ─────────────────────────────────────────────────────────────────────
function renderStats() {
  const total = filtered.length;
  const totalVal = filtered.reduce((s,p) => s + (parseFloat(p.value)||0), 0);
  const months = [...new Set(filtered.map(p=>p.month))].length;
  const avg = total ? totalVal/total : 0;

  const cards = [
    { label: "Closed proposals", icon: "ti-file-check", val: total, delta: "this period", cls: "accent" },
    { label: "Total value", icon: "ti-coin", val: "SAR " + fmtM(totalVal), delta: formatSAR(totalVal), cls: "up" },
    { label: "Active months", icon: "ti-calendar", val: months, delta: "months tracked" },
    { label: "Avg. per proposal", icon: "ti-chart-line", val: "SAR " + fmtM(avg), delta: formatSAR(avg) },
  ];

  document.getElementById("statsGrid").innerHTML = cards.map(c => `
    <div class="stat-card">
      <div class="stat-label"><i class="ti ${c.icon}" aria-hidden="true"></i>${c.label}</div>
      <div class="stat-value">${c.val}</div>
      <div class="stat-delta ${c.cls||""}">${c.delta}</div>
    </div>
  `).join("");
}

// ── Bar chart ─────────────────────────────────────────────────────────────────
function renderBars() {
  const now = new Date();
  const slots = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth()-i, 1);
    slots.push({ key: d.toISOString().slice(0,7), label: MONTHS_SHORT[d.getMonth()] });
  }
  const counts = slots.map(s => allProposals.filter(p=>p.month===s.key).length);
  const max = Math.max(...counts, 1);
  const curMonth = now.toISOString().slice(0,7);

  document.getElementById("barsChart").innerHTML = slots.map((s,i) => `
    <div class="bar-wrap">
      <div class="bar-count">${counts[i]||""}</div>
      <div class="bar-track">
        <div class="bar-fill ${s.key===curMonth?'current':''}" style="height:${Math.max(4, (counts[i]/max)*100)}%"></div>
      </div>
    </div>
  `).join("");

  document.getElementById("chartSub").textContent = `Last 6 months · ${allProposals.length} total`;
}

// ── Donut ─────────────────────────────────────────────────────────────────────
function renderDonut() {
  const counts = {};
  filtered.forEach(p => { counts[p.type||"Other"] = (counts[p.type||"Other"]||0)+1; });
  const entries = Object.entries(counts).sort((a,b)=>b[1]-a[1]);
  const total = filtered.length;

  document.getElementById("donutNum").textContent = total;

  const cx=60, cy=60, r=46, stroke=14;
  const circ = 2*Math.PI*r;
  let offset = 0;
  let svgInner = `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#1c1f27" stroke-width="${stroke}"/>`;

  entries.forEach(([type, count]) => {
    const dash = (count/Math.max(total,1))*circ;
    const color = TYPE_COLORS[type] || "#6b7280";
    svgInner += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${stroke}" stroke-dasharray="${dash} ${circ-dash}" stroke-dashoffset="${-offset}" stroke-linecap="butt"/>`;
    offset += dash;
  });

  document.getElementById("donutSvg").innerHTML = svgInner;

  document.getElementById("donutLegend").innerHTML = entries.map(([type, count]) => `
    <div class="legend-item">
      <div class="legend-dot-wrap">
        <div class="legend-dot" style="background:${TYPE_COLORS[type]||'#6b7280'}"></div>
        <span>${type}</span>
      </div>
      <span class="legend-val">${count}</span>
    </div>
  `).join("");
}

// ── Table ─────────────────────────────────────────────────────────────────────
function renderTable() {
  document.getElementById("tableCount").textContent = filtered.length + " proposal" + (filtered.length!==1?"s":"");

  if (!filtered.length) {
    document.getElementById("tableBody").innerHTML = `
      <tr><td colspan="7">
        <div class="empty-state">
          <i class="ti ti-file-off" aria-hidden="true"></i>
          <p>No proposals found for this period.</p>
        </div>
      </td></tr>`;
    return;
  }

  const typeClass = t => {
    const map = {"Brand Experience":"accent","Product Launch":"blue","Event / Show":"amber","Road Show":"blue","Interactive":"green"};
    return "badge badge-"+(map[t]||"red");
  };

  document.getElementById("tableBody").innerHTML = filtered.map(p => `
    <tr>
      <td>
        <div class="proposal-name">${esc(p.name)}</div>
        <div class="proposal-id">${p.id}</div>
      </td>
      <td>${esc(p.client||"—")}</td>
      <td><span class="${typeClass(p.type)}">${esc(p.type||"Other")}</span></td>
      <td style="font-family:'DM Mono',monospace;font-size:12px;color:var(--muted)">${fmtMonth(p.month)}</td>
      <td class="value-cell">${formatSAR(p.value)}</td>
      <td>
        <div class="source-tag ${p.source==='clickup'?'clickup':''}">
          <i class="ti ${p.source==='clickup'?'ti-brand-clickup':'ti-user'}" aria-hidden="true"></i>
          ${p.source==='clickup'?'ClickUp':'Manual'}
        </div>
      </td>
      <td><button class="icon-btn" onclick="deleteProposal('${p.id}')" aria-label="Delete"><i class="ti ti-trash"></i></button></td>
    </tr>
  `).join("");
}

// ── CRUD ──────────────────────────────────────────────────────────────────────
async function submitManual() {
  const name = document.getElementById("m-name").value.trim();
  const client = document.getElementById("m-client").value.trim();
  if (!name || !client) { alert("Please fill in name and client."); return; }

  await fetch(`${API}/api/proposals`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      name,
      client,
      month: document.getElementById("m-month").value,
      type: document.getElementById("m-type").value,
      value: parseFloat(document.getElementById("m-value").value)||0,
    }),
  });

  closeModal();
  ["m-name","m-client","m-value"].forEach(id => document.getElementById(id).value="");
  await refresh();
}

async function deleteProposal(id) {
  if (!confirm("Delete this proposal?")) return;
  await fetch(`${API}/api/proposals/${id}`, { method: "DELETE" });
  await refresh();
}

// ── Modal ─────────────────────────────────────────────────────────────────────
function openModal() { document.getElementById("modal").classList.add("open"); }
function closeModal() { document.getElementById("modal").classList.remove("open"); }

// ── Helpers ───────────────────────────────────────────────────────────────────
function fmtM(n) {
  n = parseFloat(n)||0;
  if (n >= 1e6) return (n/1e6).toFixed(1)+"M";
  if (n >= 1e3) return (n/1e3).toFixed(0)+"K";
  return Math.round(n).toString();
}

function formatSAR(n) {
  return (parseFloat(n)||0).toLocaleString("en-SA", { maximumFractionDigits: 0 });
}

function fmtMonth(m) {
  if (!m) return "—";
  const [y,mo] = m.split("-");
  return (MONTHS_SHORT[parseInt(mo)-1]||mo)+" "+y;
}

function esc(s) {
  return String(s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
}

init();
