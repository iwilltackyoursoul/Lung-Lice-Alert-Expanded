const $ = (id) => document.getElementById(id);
const screens = [...document.querySelectorAll(".screen")];
const SCAN_DURATION = 15;
let symptomCount = 0;
const HISTORY_LIMIT = 10;
const TAB_FOR_SCREEN = { "home-screen": "tab-home", "linda-screen": "tab-clinic", "messages-screen": "tab-msgs", "profile-screen": "tab-profile" };
const STAGES = [
  [0, "Calibrating scanner", "Keep your face in the oval."],
  [4, "Reading breathing patterns", "Breathe normally."],
  [8, "Checking for lung lice markers", "This can take a few seconds."],
  [12, "Preparing your report", "Almost done."]
];

let stream = null;
let facingMode = "user";
let scanTimer = null;
let secondsLeft = SCAN_DURATION;
let stageIndex = -1;

/* ---------- Storage (safe if Safari blocks it) ---------- */
const store = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
  },
  remove(key) {
    try { localStorage.removeItem(key); } catch {}
  }
};
let probability = Number(store.get("lla-probability", 50));
if (!Number.isFinite(probability)) probability = 50;

const digits = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join("");
const formatDate = (ts) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(ts));

function memberId() {
  let id = store.get("lla-member", null);
  if (!id) {
    id = `LLA-${digits(4)}-${digits(4)}`;
    store.set("lla-member", id);
  }
  return id;
}

/* ---------- Navigation ---------- */
function showScreen(id) {
  stopCamera();
  screens.forEach(s => s.classList.toggle("active", s.id === id));
  const activeTab = TAB_FOR_SCREEN[id];
  $("tabbar").hidden = !activeTab;
  Object.values(TAB_FOR_SCREEN).forEach(t => {
    if (t === activeTab) $(t).setAttribute("aria-current", "page");
    else $(t).removeAttribute("aria-current");
  });
  if (id === "home-screen") renderHome();
  if (id === "linda-screen") renderAppts();
  if (id === "messages-screen") renderMsgs();
  if (id === "profile-screen") renderProfile();
  updateBadge();
  $(id).scrollTop = 0;
}

/* ---------- Home ---------- */
const ICON_NONE = '<svg viewBox="0 0 24 24"><path d="M4 8V6a2 2 0 0 1 2-2h2M16 4h2a2 2 0 0 1 2 2v2M20 16v2a2 2 0 0 1-2 2h-2M8 20H6a2 2 0 0 1-2-2v-2M4 12h16"/></svg>';
const ICON_OK = '<svg viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const ICON_FLAG = '<svg viewBox="0 0 24 24"><path d="M12 7v6M12 17h.01"/><path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z"/></svg>';

function renderHome() {
  $("member-id").textContent = memberId();
  const history = store.get("lla-history", []);
  const last = history[0];
  const card = $("status-card");
  if (!last) {
    card.dataset.state = "none";
    $("status-icon").innerHTML = ICON_NONE;
    $("status-title").textContent = "No scans yet";
    $("status-sub").textContent = "Run a 15-second scan to check for possible exposure.";
  } else if (last.flagged) {
    card.dataset.state = "flag";
    $("status-icon").innerHTML = ICON_FLAG;
    $("status-title").textContent = "Possible exposure flagged";
    $("status-sub").textContent = `Last scan ${formatDate(last.ts)}. Consider scheduling treatment.`;
  } else {
    card.dataset.state = "clear";
    $("status-icon").innerHTML = ICON_OK;
    $("status-title").textContent = "No exposure detected";
    $("status-sub").textContent = `Last scan ${formatDate(last.ts)}.`;
  }

  const list = $("history-list");
  list.innerHTML = "";
  history.slice(0, 3).forEach(item => {
    const li = document.createElement("li");
    li.innerHTML = '<span class="dot"></span><span class="h-main"></span><span class="h-date"></span>';
    li.querySelector(".dot").classList.toggle("flag", item.flagged);
    li.querySelector(".h-main").textContent = item.flagged ? "Possible exposure" : "No exposure";
    li.querySelector(".h-date").textContent = formatDate(item.ts);
    list.appendChild(li);
  });
  $("history-title").hidden = list.hidden = history.length === 0;

  const next = store.get("lla-appts", []).filter(x => x.ts > Date.now() - 864e5).sort((x, y) => x.ts - y.ts)[0];
  $("appt-card").hidden = !next;
  if (next) $("appt-detail").textContent = `${next.service} · ${next.when} · Ref ${next.ref}`;
}

/* ---------- Camera ---------- */
function stopCamera() {
  if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
  if (stream) { stream.getTracks().forEach(track => track.stop()); stream = null; }
  const video = $("camera");
  if (video) video.srcObject = null;
  $("scan-overlay").classList.remove("scanning");
}
function setRing(percent) {
  $("ring").style.setProperty("--p", percent);
}
async function startCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    $("camera-placeholder").querySelector("strong").textContent = "Camera unavailable";
    $("camera-placeholder").querySelector("span").textContent = "Open this installed app from its secure HTTPS website in Safari.";
    return;
  }
  try {
    stopCamera();
    stream = await navigator.mediaDevices.getUserMedia({
      audio: false,
      video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 1600 } }
    });
    $("camera").srcObject = stream;
    $("camera-placeholder").hidden = true;
    $("scan-overlay").hidden = false;
    $("stage-label").textContent = "Ready";
    $("begin-countdown").disabled = false;
    $("scan-status-title").textContent = "Camera ready";
    $("scan-status-copy").textContent = "Press Begin when you’re ready for the 15-second scan.";
  } catch (err) {
    $("camera-placeholder").hidden = false;
    $("camera-placeholder").querySelector("strong").textContent = "Camera permission needed";
    $("camera-placeholder").querySelector("span").textContent = "Allow camera access in Safari settings, then try again.";
    $("scan-status-title").textContent = "Camera not connected";
    $("scan-status-copy").textContent = "No camera image is recorded or uploaded by this app.";
  }
}
function openScanner() {
  secondsLeft = SCAN_DURATION;
  stageIndex = -1;
  $("countdown").textContent = String(SCAN_DURATION);
  setRing(0);
  $("begin-countdown").disabled = true;
  $("scan-status-title").textContent = "Connecting to camera";
  $("scan-status-copy").textContent = "Please allow camera access when Safari asks.";
  $("camera-placeholder").hidden = false;
  $("camera-placeholder").querySelector("strong").textContent = "Starting camera…";
  $("camera-placeholder").querySelector("span").textContent = "Your live camera preview will appear here.";
  $("scan-overlay").hidden = true;
  showScreen("scanner-screen");
  startCamera();
}

function openCheck() {
  document.querySelectorAll('input[name="sym"]').forEach(c => c.checked = false);
  showScreen("check-screen");
}

/* ---------- Scan ---------- */
function updateStage() {
  const elapsed = SCAN_DURATION - secondsLeft;
  let idx = 0;
  STAGES.forEach((s, i) => { if (elapsed >= s[0]) idx = i; });
  if (idx === stageIndex) return;
  stageIndex = idx;
  $("stage-label").textContent = STAGES[idx][1];
  $("scan-status-title").textContent = STAGES[idx][1];
  $("scan-status-copy").textContent = STAGES[idx][2];
}
function beginScan() {
  if (!stream) return;
  secondsLeft = SCAN_DURATION;
  stageIndex = -1;
  $("begin-countdown").disabled = true;
  $("scan-overlay").classList.add("scanning");
  $("countdown").textContent = secondsLeft;
  setRing(0);
  updateStage();
  scanTimer = setInterval(() => {
    secondsLeft--;
    $("countdown").textContent = Math.max(secondsLeft, 0);
    setRing((SCAN_DURATION - secondsLeft) / SCAN_DURATION * 100);
    updateStage();
    if (secondsLeft <= 0) finishScan();
  }, 1000);
}
function finishScan() {
  clearInterval(scanTimer); scanTimer = null;
  const flagged = Math.random() * 100 < Math.min(100, probability + symptomCount * 10);
  const entry = { id: `LLA-${Date.now().toString(36).toUpperCase().slice(-6)}`, ts: Date.now(), flagged };
  const history = [entry, ...store.get("lla-history", [])].slice(0, HISTORY_LIMIT);
  store.set("lla-history", history);
  const target = flagged ? "alert-screen" : "clear-screen";
  $(target).querySelector(".report-ref").textContent = entry.id;
  $(target).querySelector(".report-date").textContent = formatDate(entry.ts);
  addMsg(flagged ? "Exposure advisory" : "Scan result: no exposure", flagged
    ? `Report ${entry.id} flagged a possible lung lice exposure. Book a consultation, limit close contact until you are seen, and seek urgent care if breathing becomes difficult. This is not a medical diagnosis.`
    : `Report ${entry.id} did not flag possible exposure. A clear result does not rule out exposure, so scan again if symptoms develop.`, "scan");
  showScreen(target);
}

/* ---------- Wiring ---------- */
document.querySelectorAll("[data-go]").forEach(btn => btn.addEventListener("click", () => showScreen(btn.dataset.go)));
$("start-scan").addEventListener("click", openCheck);
$("check-continue").addEventListener("click", () => {
  symptomCount = document.querySelectorAll('input[name="sym"]:checked').length;
  openScanner();
});
$("tab-home").addEventListener("click", () => showScreen("home-screen"));
$("tab-scan").addEventListener("click", openCheck);
$("tab-clinic").addEventListener("click", () => showScreen("linda-screen"));
$("tab-msgs").addEventListener("click", () => showScreen("messages-screen"));
$("tab-profile").addEventListener("click", () => showScreen("profile-screen"));
$("enable-camera").addEventListener("click", startCamera);
$("flip-camera").addEventListener("click", async () => {
  if (!stream) return;
  facingMode = facingMode === "user" ? "environment" : "user";
  await startCamera();
});
$("begin-countdown").addEventListener("click", beginScan);
$("schedule-home").addEventListener("click", () => showScreen("linda-screen"));
$("schedule-alert").addEventListener("click", () => showScreen("linda-screen"));
$("schedule-clear").addEventListener("click", () => showScreen("linda-screen"));
$("scan-again").addEventListener("click", openCheck);

/* ---------- Developer settings ---------- */
$("secret-settings").addEventListener("click", () => {
  $("probability-slider").value = probability;
  $("probability-value").textContent = probability;
  $("saved-message").textContent = "";
  showScreen("settings-screen");
});
$("probability-slider").addEventListener("input", e => $("probability-value").textContent = e.target.value);
$("save-settings").addEventListener("click", () => {
  probability = Number($("probability-slider").value);
  store.set("lla-probability", probability);
  $("saved-message").textContent = `Saved. Positive flag probability is now ${probability}%.`;
});
$("clear-data").addEventListener("click", () => {
  store.remove("lla-history");
  store.remove("lla-appts");
  store.remove("lla-msgs");
  $("saved-message").textContent = "Saved data cleared.";
});

/* ---------- Messages ---------- */
function addMsg(title, body, kind) {
  if (kind === "appt" && store.get("lla-notify", true) === false) return;
  store.set("lla-msgs", [{ id: Date.now() + digits(3), ts: Date.now(), title, body, read: false }, ...store.get("lla-msgs", [])].slice(0, 30));
  updateBadge();
}
function updateBadge() {
  const n = store.get("lla-msgs", []).filter(m => !m.read).length;
  $("msg-badge").hidden = n === 0;
  $("msg-badge").textContent = n;
}
function renderMsgs() {
  const msgs = store.get("lla-msgs", []);
  const list = $("msg-list");
  list.innerHTML = "";
  msgs.forEach(m => {
    const li = document.createElement("li");
    li.innerHTML = '<details><summary><i class="udot"></i><strong></strong><small></small></summary><p></p></details>';
    li.querySelector("strong").textContent = m.title;
    li.querySelector("small").textContent = formatDate(m.ts);
    li.querySelector("p").textContent = m.body;
    li.querySelector(".udot").hidden = m.read;
    li.querySelector("details").addEventListener("toggle", e => {
      if (!e.target.open || m.read) return;
      m.read = true;
      li.querySelector(".udot").hidden = true;
      store.set("lla-msgs", store.get("lla-msgs", []).map(x => x.id === m.id ? m : x));
      updateBadge();
    });
    list.appendChild(li);
  });
  $("msg-empty").hidden = msgs.length > 0;
}

/* ---------- Profile ---------- */
let confirmDelete = false;
function renderProfile() {
  $("p-name").value = store.get("lla-name", "");
  $("p-id").textContent = memberId();
  $("p-notify").checked = store.get("lla-notify", true);
  $("p-saved").textContent = "";
}
$("p-save").addEventListener("click", () => {
  store.set("lla-name", $("p-name").value.trim());
  store.set("lla-notify", $("p-notify").checked);
  $("p-saved").textContent = "Details saved.";
});
$("p-notify").addEventListener("change", e => store.set("lla-notify", e.target.checked));
$("p-delete").addEventListener("click", () => {
  if (!confirmDelete) { confirmDelete = true; $("p-delete").textContent = "Tap again to confirm"; return; }
  ["lla-history", "lla-appts", "lla-msgs", "lla-name", "lla-notify", "lla-member", "lla-welcomed"].forEach(store.remove);
  confirmDelete = false;
  $("p-delete").textContent = "Delete my data";
  showScreen("home-screen");
});

/* ---------- Appointments ---------- */
const SLOTS = ["9:00 AM", "10:30 AM", "1:00 PM", "3:30 PM"];
const fmtDay = (d) => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(d);
function chip(name, value, label, required) {
  return `<label class="chip"><input type="radio" name="${name}" value="${value}"${required ? " required" : ""}><span>${label}</span></label>`;
}
function buildBooking() {
  const days = [];
  for (let i = 1; days.length < 6; i++) {
    const d = new Date(); d.setDate(d.getDate() + i);
    if (d.getDay() !== 0 && d.getDay() !== 6) days.push(d);
  }
  $("date-chips").innerHTML = days.map((d, i) => chip("date", d.toISOString().slice(0, 10), fmtDay(d), i === 0)).join("");
  $("time-chips").innerHTML = SLOTS.map((s, i) => chip("slot", s, s, i === 0)).join("");
}
function renderAppts() {
  buildBooking();
  const appts = store.get("lla-appts", []).sort((x, y) => x.ts - y.ts);
  const list = $("appt-list");
  list.innerHTML = "";
  appts.forEach(a => {
    const li = document.createElement("li");
    li.innerHTML = '<span class="h-main"><strong></strong><br><span class="h-date"></span></span><button class="mini" type="button">Cancel</button>';
    li.querySelector("strong").textContent = a.service;
    li.querySelector(".h-date").textContent = `${a.when} · ${a.ref}`;
    li.querySelector(".mini").addEventListener("click", () => {
      store.set("lla-appts", store.get("lla-appts", []).filter(x => x.ref !== a.ref));
      addMsg("Appointment cancelled", `Your ${a.service} on ${a.when} (${a.ref}) was cancelled.`, "appt");
      renderAppts();
    });
    list.appendChild(li);
  });
  $("appt-list-title").hidden = list.hidden = appts.length === 0;
}
const appointmentModal = $("appointment-modal");
const closeAppointmentModal = () => {
  appointmentModal.hidden = true;
  showScreen("home-screen");
};
$("appointment-form").addEventListener("submit", event => {
  event.preventDefault();
  const f = new FormData(event.currentTarget);
  const [y, m, d] = f.get("date").split("-").map(Number);
  const day = new Date(y, m - 1, d);
  const appt = { ref: `APT-${digits(5)}`, service: f.get("service") || $("appt-service").value, when: `${fmtDay(day)}, ${f.get("slot")}`, ts: day.getTime() };
  store.set("lla-appts", [...store.get("lla-appts", []), appt]);
  addMsg("Appointment requested", `${appt.service} on ${appt.when}. Reference ${appt.ref}. The clinic will confirm your visit shortly.`, "appt");
  $("appointment-modal-ref").textContent = appt.ref;
  appointmentModal.hidden = false;
  $("appointment-modal-close").focus();
});
$("appointment-modal-close").addEventListener("click", closeAppointmentModal);
appointmentModal.addEventListener("click", event => {
  if (event.target === appointmentModal) closeAppointmentModal();
});
document.addEventListener("keydown", event => {
  if (event.key === "Escape" && !appointmentModal.hidden) closeAppointmentModal();
});

/* ---------- Boot ---------- */
if (!store.get("lla-welcomed", false)) {
  store.set("lla-welcomed", true);
  addMsg("Welcome to Lung Lice Alert", "Run a 15-second screening any time, review your results here, and book a visit with the clinic if you need one.", "scan");
}
renderHome();
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
window.addEventListener("pagehide", stopCamera);
