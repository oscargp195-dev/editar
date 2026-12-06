{
const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids.filter((k) => k != null)); return e; };
const api = async (path, opts = {}) => {
  const r = await fetch(path, { headers: opts.body && !(opts.body instanceof Blob) ? { "content-type": "application/json" } : {}, ...opts });
  if (!r.ok) { let m = r.statusText; try { m = (await r.json()).error || m; } catch {} throw new Error(m); }
  return r.headers.get("content-type")?.includes("json") ? r.json() : r;
};
const STEPS = [["product", "Product"], ["script", "Script"], ["voice", "Voice"], ["images", "Photos"], ["render", "Render"], ["done", "Ready"]];
const LABEL = { queued: "Waiting", product: "Reading product", script: "Writing script", voice: "Recording voice", images: "Cutting photos", render: "Rendering", done: "Ready", failed: "Failed" };
let jobs = [];
let current = location.hash.slice(1) || null;
let detailKey = "";

// ---------- new job ----------
$("newForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("newMsg").textContent = "";
  try {
    const j = await api("/api/jobs", { method: "POST", body: JSON.stringify({ url: $("url").value.trim() }) });
    $("url").value = "";
    select(j.id);
    refresh();
  } catch (err) { $("newMsg").textContent = err.message; }
});
$("toggleManual").addEventListener("click", () => { $("manualForm").hidden = !$("manualForm").hidden; });
const readFile = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res({ name: f.name, data: r.result }); r.onerror = rej; r.readAsDataURL(f); });
$("manualForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  $("newMsg").textContent = "Uploading…";
  try {
    const images = await Promise.all([...$("mImages").files].slice(0, 8).map(readFile));
    const manual = { title: $("mTitle").value, price: $("mPrice").value, description: $("mDesc").value, images };
    const j = await api("/api/jobs", { method: "POST", body: JSON.stringify({ manual }) });
    $("manualForm").reset(); $("manualForm").hidden = true; $("newMsg").textContent = "";
    select(j.id); refresh();
  } catch (err) { $("newMsg").textContent = err.message; }
});

// ---------- list ----------
function renderList() {
  const ul = $("jobs");
  ul.replaceChildren(...jobs.map((j) => {
    const run = !["done", "failed", "queued"].includes(j.status);
    const pill = el("span", { className: "pill " + (j.status === "done" ? "done" : j.status === "failed" ? "failed" : run ? "run" : ""), textContent: j.status === "queued" && j.queued > 0 ? `Waiting (${j.queued + 1} in line)` : LABEL[j.status] });
    const thumb = el("span", { className: "thumb" });
    if (j.thumb) thumb.style.backgroundImage = `url("/files/${encodeURIComponent(j.id)}/${encodeURIComponent(j.thumb)}")`;
    const body = el("span", {}, el("div", { className: "jt", textContent: j.title }), pill);
    if (run) { const b = el("div", { className: "bar" }, el("i")); b.firstChild.style.width = Math.round(j.progress * 100) + "%"; body.append(b); }
    const btn = el("button", { type: "button" }, thumb, body);
    btn.setAttribute("aria-current", String(j.id === current));
    btn.addEventListener("click", () => select(j.id));
    return el("li", {}, btn);
  }));
  $("noJobs").hidden = jobs.length > 0;
}

function select(id) { current = id; history.replaceState(null, "", "#" + id); detailKey = ""; renderList(); loadDetail(); }
window.addEventListener("hashchange", () => { current = location.hash.slice(1) || null; detailKey = ""; loadDetail(); });

// ---------- detail ----------
async function loadDetail() {
  const box = $("detail");
  if (!current) return;
  let j;
  try { j = await api("/api/jobs/" + encodeURIComponent(current)); } catch { box.replaceChildren(el("div", { className: "empty big", textContent: "This product is gone." })); return; }
  const isLive = !!j.live && j.status === "product";
  const key = [j.status, Math.round(j.progress * 50), j.videos.length, isLive ? "live" : j.log.length, j.error, isLive].join("|");
  if (key === detailKey) return;
  const openState = [...box.querySelectorAll("details")].map((d) => d.open);
  detailKey = key;
  const files = (f) => `/files/${encodeURIComponent(j.id)}/${f.split("/").map(encodeURIComponent).join("/")}`;
  const title = j.script?.product_short || j.product?.title || "Product";
  const busy = !["done", "failed"].includes(j.status);
  const act = (label, from, cls = "") => { const b = el("button", { className: "btn " + cls, textContent: label, disabled: busy }); b.addEventListener("click", () => retry(j.id, from)); return b; };
  const del = el("button", { className: "btn ghost danger", textContent: "Delete", disabled: busy && j.status !== "queued" });
  del.addEventListener("click", async () => { if (del.dataset.sure) { await api("/api/jobs/" + encodeURIComponent(j.id), { method: "DELETE" }); current = null; history.replaceState(null, "", "#"); box.replaceChildren(el("div", { className: "empty big", textContent: "Deleted." })); refresh(); } else { del.dataset.sure = "1"; del.textContent = "Tap again to delete"; } });
  const head = el("div", { className: "dhead" },
    el("div", {}, el("h2", { textContent: title }), j.url ? el("div", { className: "src", textContent: j.url }) : el("div", { className: "src", textContent: "Added by hand" })),
    el("div", { className: "acts" }, act("New hooks and script", "script"), act("Redo voices", "voice", "ghost"), act("Render again", "render", "ghost"), del));
  const idx = STEPS.findIndex(([s]) => s === j.status);
  const failedAt = j.status === "failed" ? lastStep(j) : -1;
  const steps = el("ol", { className: "steps" }, ...STEPS.map(([s, label], i) => {
    const li = el("li", { textContent: label + (s === j.status && j.status !== "done" && j.progress ? ` ${Math.round(j.progress * 100)}%` : "") });
    if (j.status === "done" || (idx >= 0 && i < idx) || (failedAt >= 0 && i < failedAt)) li.className = "ok";
    if (s === j.status && j.status !== "done") li.className = "now";
    if (i === failedAt) li.className = "err";
    return li;
  }));
  const parts = [head, steps];
  if (j.error) parts.push(el("div", { className: "error", textContent: j.error }));
  if (isLive) parts.push(livePanel(j.id));
  if (j.status === "queued") parts.push(el("p", { className: "empty", textContent: j.queued > 0 ? `Waiting for ${j.queued} other product(s) to finish.` : "Starting…" }));
  if (j.videos.length) {
    parts.push(el("div", { className: "vids" }, ...j.videos.map((v) => el("div", { className: "vid" },
      el("video", { src: files(v.file) + "?v=" + encodeURIComponent(j.log.length), controls: true, preload: "metadata", playsInline: true }),
      el("b", { textContent: `Hook ${v.hook}: ${v.screen}` }),
      el("q", { textContent: v.voice }),
      el("a", { href: files(v.file), download: `${title}-hook-${v.hook}.mp4`, textContent: "Download MP4" })))));
  }
  if (j.script) {
    const s = j.script;
    const dl = el("dl", { className: "script" });
    const add = (k, v) => dl.append(el("dt", { textContent: k }), el("dd", { textContent: v }));
    s.hooks.forEach((h, i) => add(`Hook ${i + 1}`, `${h.screen} | ${h.voice}`));
    add(`Chat with ${s.chat.contact}`, s.chat.messages.map((m) => (m.from === "me" ? "Yo: " : s.chat.contact + ": ") + m.text).join("  ·  "));
    add("Story voice", s.chat.voice);
    add("Turn", `${s.turn.notice} | ${s.turn.voice}`);
    s.specs.forEach((x, i) => add(`Spec ${i + 1}`, `${x.value} ${x.label} | ${x.voice}`));
    add("Call to action", `${s.cta.screen} | ${s.cta.voice}`);
    if (j.usage) add("Claude usage", `${j.usage.model}: ${j.usage.input + j.usage.cacheRead + j.usage.cacheWrite} tokens in, ${j.usage.output} out`);
    parts.push(el("details", {}, el("summary", { textContent: "Script" }), dl));
  }
  parts.push(el("details", {}, el("summary", { textContent: "Log" }), el("pre", { textContent: j.log.join("\n") })));
  box.replaceChildren(...parts);
  box.querySelectorAll("details").forEach((d, i) => { d.open = !!openState[i]; });
}
function lastStep(j) {
  const order = ["product", "script", "voice", "images", "render"];
  let last = 0;
  for (const line of j.log) order.forEach((s, i) => { if ((s === "script" && line.includes("Writing the script")) || (s === "voice" && line.includes("Voice ")) || (s === "render" && line.includes("Rendering"))) last = Math.max(last, i); });
  if (!j.script) return j.product ? 1 : 0;
  return last;
}
async function retry(id, from) {
  try { await api(`/api/jobs/${encodeURIComponent(id)}/retry`, { method: "POST", body: JSON.stringify({ from }) }); detailKey = ""; refresh(); } catch (e) { alertBox(e.message); }
}
function alertBox(m) { $("newMsg").textContent = m; }

// ---------- polling ----------
async function refresh() {
  try { jobs = await api("/api/jobs"); renderList(); if (current) await loadDetail(); } catch {}
}
setInterval(refresh, 2500);
refresh();

async function checkWorker() {
  try {
    const h = await api("/api/worker/health");
    $("wDot").className = "dot " + (h.ok && h.voicestudio ? "ok" : h.ok ? "warn" : "bad");
    $("wText").textContent = h.ok ? (h.voicestudio ? "AI PC online" : "AI PC online, VoiceStudio closed") : "AI PC offline";
    return h;
  } catch { $("wDot").className = "dot bad"; $("wText").textContent = "Dashboard offline"; }
}
checkWorker(); setInterval(checkWorker, 20000);
$("workerBtn").addEventListener("click", openSettings);

// ---------- settings ----------
let settings = null;
async function openSettings() {
  settings = await api("/api/settings");
  $("sWorkerUrl").value = settings.workerUrl; $("sWorkerToken").value = settings.workerToken;
  $("sSpeed").value = settings.ttsSpeed; $("sSpeedOut").textContent = "×" + settings.ttsSpeed;
  $("sModel").value = settings.claudeModel; $("sEffort").value = settings.claudeEffort; $("sHooks").value = settings.hooks;
  $("sCutout").checked = settings.useCutout; $("sAlign").checked = settings.useAlign; $("sClip").checked = settings.useClip;
  $("sWol").checked = settings.wol.enabled; $("sMac").value = settings.wol.mac; $("sBcast").value = settings.wol.broadcast;
  $("settings").showModal();
  const h = await checkWorker();
  $("sHealth").textContent = h?.ok ? `Connected. VoiceStudio: ${h.voicestudio ? "yes" : "no"} · Whisper: ${h.align ? "yes" : "no"} · Cutout: ${h.cutout ? "yes" : "no"}` : `Not connected${h?.error ? ": " + h.error : ""}`;
  const sel = $("sVoice");
  sel.replaceChildren(el("option", { value: "", textContent: "Automatic: first Spanish voice" }));
  try {
    const vs = await api("/api/worker/voices");
    vs.forEach((v) => sel.append(el("option", { value: v.id, textContent: v.name || v.id })));
  } catch {}
  if (settings.voice && ![...sel.options].some((o) => o.value === settings.voice)) sel.append(el("option", { value: settings.voice, textContent: settings.voice }));
  sel.value = settings.voice;
}
$("openSettings").addEventListener("click", openSettings);
$("sSpeed").addEventListener("input", () => { $("sSpeedOut").textContent = "×" + $("sSpeed").value; });
function formSettings() {
  return {
    workerUrl: $("sWorkerUrl").value.trim(), workerToken: $("sWorkerToken").value, voice: $("sVoice").value,
    ttsSpeed: Number($("sSpeed").value), claudeModel: $("sModel").value, claudeEffort: $("sEffort").value, hooks: Number($("sHooks").value),
    useCutout: $("sCutout").checked, useAlign: $("sAlign").checked, useClip: $("sClip").checked,
    wol: { enabled: $("sWol").checked, mac: $("sMac").value.trim(), broadcast: $("sBcast").value.trim() || "255.255.255.255" },
  };
}
$("saveSettings").addEventListener("click", async (e) => {
  e.preventDefault();
  await api("/api/settings", { method: "PUT", body: JSON.stringify(formSettings()) });
  $("settings").close(); checkWorker();
});
$("preview").addEventListener("click", async () => {
  $("previewMsg").textContent = "Generating…";
  try {
    await api("/api/settings", { method: "PUT", body: JSON.stringify({ workerUrl: $("sWorkerUrl").value.trim(), workerToken: $("sWorkerToken").value }) });
    const r = await api("/api/worker/preview", { method: "POST", body: JSON.stringify({ voice: $("sVoice").value }) });
    const blob = await r.blob();
    const a = $("previewAudio"); a.src = URL.createObjectURL(blob); a.hidden = false;
    $("previewMsg").textContent = "Voice: " + (r.headers.get("x-voice") || "automatic");
    a.play().catch(() => {});
  } catch (err) { $("previewMsg").textContent = err.message; }
});
$("wakeNow").addEventListener("click", async () => {
  try { await api("/api/settings", { method: "PUT", body: JSON.stringify({ wol: formSettings().wol }) }); await api("/api/worker/wake", { method: "POST" }); $("wakeMsg").textContent = "Packet sent. The PC takes about a minute."; }
  catch (err) { $("wakeMsg").textContent = err.message; }
});


// ---------- live browser (solve TikTok's captcha or log in) ----------
function livePanel(id) {
  const base = "/api/jobs/" + encodeURIComponent(id) + "/live";
  const img = el("img", { className: "liveimg", id: "liveImg", alt: "TikTok page", draggable: false });
  let chain = Promise.resolve();
  const send = (body) => { chain = chain.then(() => fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {})); return chain; };
  const pos = (e) => { const r = img.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
  let down = null, lastMove = 0, moved = false;
  img.addEventListener("pointerdown", (e) => { e.preventDefault(); img.setPointerCapture(e.pointerId); down = pos(e); moved = false; send({ type: "down", ...down }); });
  img.addEventListener("pointermove", (e) => { if (!down) return; const now = Date.now(); if (now - lastMove < 40) return; lastMove = now; moved = true; send({ type: "move", ...pos(e) }); });
  img.addEventListener("pointerup", (e) => { if (!down) return; send({ type: "up", ...pos(e) }); down = null; setTimeout(refreshLive, 300); });
  img.addEventListener("wheel", (e) => { e.preventDefault(); send({ type: "scroll", dy: e.deltaY }); }, { passive: false });
  const txt = el("input", { placeholder: "Type here, then Send (for logins)", autocomplete: "off" });
  const btn = (label, fn, cls = "ghost") => { const b = el("button", { className: "btn " + cls, textContent: label }); b.addEventListener("click", fn); return b; };
  const sendText = () => { if (txt.value) { send({ type: "text", text: txt.value }); txt.value = ""; } };
  txt.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); sendText(); } });
  return el("div", { className: "live" },
    el("p", { innerHTML: "<b>TikTok wants a check.</b> Solve it on the picture below: tap, or drag the slider. If it asks you to log in, tap the field and type with the box. Tap <b>Done</b> when you see the product." }),
    img,
    el("div", { className: "liverow" }, txt, btn("Send", sendText), btn("Enter", () => send({ type: "key", key: "Enter" })), btn("⌫", () => send({ type: "key", key: "Backspace" }))),
    el("div", { className: "liverow" }, btn("▲ Scroll", () => send({ type: "scroll", dy: -500 })), btn("▼ Scroll", () => send({ type: "scroll", dy: 500 })), btn("Back", () => send({ type: "back" })), btn("Done", () => send({ type: "done" }), "")));
}
let liveBusy = false;
async function refreshLive() {
  const img = document.getElementById("liveImg");
  if (!img || liveBusy) return;
  liveBusy = true;
  try {
    const r = await fetch("/api/jobs/" + encodeURIComponent(current) + "/live.jpg?t=" + Date.now());
    if (r.ok) { const u = URL.createObjectURL(await r.blob()); const old = img.src; img.src = u; if (old.startsWith("blob:")) URL.revokeObjectURL(old); }
  } catch {} finally { liveBusy = false; }
}
setInterval(refreshLive, 700);
}
