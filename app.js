const $ = (id) => document.getElementById(id);
const screens = [...document.querySelectorAll(".screen")];
const SCAN_DURATION = 15;
const HISTORY_LIMIT = 10;
const TAB_FOR_SCREEN = { "home-screen": "tab-home", "linda-screen": "tab-clinic" };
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
  ["tab-home", "tab-clinic"].forEach(t => {
    if (t === activeTab) $(t).setAttribute("aria-current", "page");
    else $(t).removeAttribute("aria-current");
  });
  if (id === "home-screen") renderHome();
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

  const appt = store.get("lla-appointment", null);
  $("appt-card").hidden = !appt;
  if (appt) {
    const detail = $("appt-detail");
    detail.innerHTML = "<span></span><span></span>";
    detail.children[0].textContent = `${appt.name ? appt.name + " · " : ""}Preferred time: ${appt.slot}`;
    detail.children[1].textContent = `Reference ${appt.ref}`;
  }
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
  const flagged = Math.random() * 100 < probability;
  const entry = { id: `LLA-${Date.now().toString(36).toUpperCase().slice(-6)}`, ts: Date.now(), flagged };
  const history = [entry, ...store.get("lla-history", [])].slice(0, HISTORY_LIMIT);
  store.set("lla-history", history);
  const target = flagged ? "alert-screen" : "clear-screen";
  $(target).querySelector(".report-ref").textContent = entry.id;
  $(target).querySelector(".report-date").textContent = formatDate(entry.ts);
  showScreen(target);
}

/* ---------- Wiring ---------- */
document.querySelectorAll("[data-go]").forEach(btn => btn.addEventListener("click", () => showScreen(btn.dataset.go)));
$("start-scan").addEventListener("click", openScanner);
$("tab-home").addEventListener("click", () => showScreen("home-screen"));
$("tab-scan").addEventListener("click", openScanner);
$("tab-clinic").addEventListener("click", () => showScreen("linda-screen"));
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
$("scan-again").addEventListener("click", openScanner);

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
  store.remove("lla-appointment");
  $("saved-message").textContent = "Saved data cleared.";
});

/* ---------- Appointment request ---------- */
const appointmentModal = $("appointment-modal");
const closeAppointmentModal = () => {
  appointmentModal.hidden = true;
  showScreen("home-screen");
};
$("appointment-form").addEventListener("submit", event => {
  event.preventDefault();
  const form = event.currentTarget;
  const appt = {
    ref: `APT-${digits(5)}`,
    name: $("appt-name").value.trim(),
    slot: $("appt-slot").value,
    symptoms: [...form.querySelectorAll('input[name="symptom"]:checked')].map(c => c.value),
    ts: Date.now()
  };
  store.set("lla-appointment", appt);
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
renderHome();
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
window.addEventListener("pagehide", stopCamera);
