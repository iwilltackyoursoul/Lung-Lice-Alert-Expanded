const $ = (id) => document.getElementById(id);
const screens = [...document.querySelectorAll(".screen")];
let stream = null;
let facingMode = "user";
let scanTimer = null;
let analysisTimer = null;
const SCAN_DURATION = 15;
let secondsLeft = SCAN_DURATION;
let probability = Number(localStorage.getItem("lla-probability") ?? 50);

const STAGES = [[0,"Calibrating scanner","Keep your face in the oval."],[4,"Reading breathing patterns","Breathe normally."],[8,"Checking for lung lice markers","This can take a few seconds."],[12,"Preparing your report","Almost done."]];
let stageIndex = -1;
function showScreen(id) {
  stopCamera();
  if (id === "linda-screen") renderAppts();
  screens.forEach(s => s.classList.toggle("active", s.id === id));
  window.scrollTo(0, 0);
}
function stopCamera() {
  if (scanTimer) { clearInterval(scanTimer); scanTimer = null; }
  if (analysisTimer) { clearTimeout(analysisTimer); analysisTimer = null; }
  $("analyzing").hidden = true;
  $("scan-overlay").classList.remove("scanning");
  if (stream) { stream.getTracks().forEach(track => track.stop()); stream = null; }
  const video = $("camera");
  if (video) video.srcObject = null;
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
    $("begin-countdown").disabled = false;
    $("scan-status-title").textContent = "Camera ready";
    $("scan-status-copy").textContent = "Press Begin when you're ready for the 15-second scan.";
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
  $("countdown").textContent = String(SCAN_DURATION);
  $("progress-fill").style.width = "0%";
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
function beginScan() {
  if (!stream) return;
  secondsLeft = SCAN_DURATION;
  $("begin-countdown").disabled = true;
  stageIndex = -1;
  $("scan-overlay").classList.add("scanning");
  $("scan-status-title").textContent = "Scanning in progress";
  $("scan-status-copy").textContent = "Please wait while your scan completes.";
  $("countdown").textContent = secondsLeft;
  $("progress-fill").style.width = "0%";
  updateStage();
  scanTimer = setInterval(() => {
    secondsLeft--;
    $("countdown").textContent = secondsLeft;
    $("progress-fill").style.width = ((SCAN_DURATION - secondsLeft) / SCAN_DURATION * 100) + "%";
    updateStage();
    if (secondsLeft <= 0) finishScan();
  }, 1000);
}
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
const fmtDate = (ts) => new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(new Date(ts));
function finishScan() {
  clearInterval(scanTimer); scanTimer = null;
  const flagged = Math.random() * 100 < probability;
  const delay = 1000 + Math.floor(Math.random() * 5001);
  $("scan-overlay").classList.remove("scanning");
  $("analyzing").hidden = false;
  $("stage-label").textContent = "Analyzing";
  $("scan-status-title").textContent = "Analyzing results";
  $("scan-status-copy").textContent = "Please keep the app open.";
  analysisTimer = setTimeout(() => {
    analysisTimer = null;
    const target = $(flagged ? "alert-screen" : "clear-screen");
    target.querySelector(".report-ref").textContent = "LLA-" + Date.now().toString(36).toUpperCase().slice(-6);
    target.querySelector(".report-date").textContent = fmtDate(Date.now());
    showScreen(target.id);
  }, delay);
}
document.querySelectorAll("[data-go]").forEach(btn => btn.addEventListener("click", () => showScreen(btn.dataset.go)));
$("start-scan").addEventListener("click", openScanner);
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
$("secret-settings").addEventListener("click", () => {
  $("probability-slider").value = probability;
  $("probability-value").textContent = probability;
  $("saved-message").textContent = "";
  showScreen("settings-screen");
});
$("probability-slider").addEventListener("input", e => $("probability-value").textContent = e.target.value);
$("save-settings").addEventListener("click", () => {
  probability = Number($("probability-slider").value);
  localStorage.setItem("lla-probability", String(probability));
  $("saved-message").textContent = `Saved! Positive flag probability is now ${probability}%.`;
});
const getAppts = () => { try { return JSON.parse(localStorage.getItem("lla-appts")) || []; } catch { return []; } };
const saveAppts = (list) => { try { localStorage.setItem("lla-appts", JSON.stringify(list)); } catch {} };
const fmtDay = (d) => new Intl.DateTimeFormat(undefined, { weekday: "short", month: "short", day: "numeric" }).format(d);
const chip = (name, value, label, req) => `<label class="chip"><input type="radio" name="${name}" value="${value}"${req ? " required" : ""}><span>${label}</span></label>`;
function renderAppts() {
  const days = [];
  for (let i = 1; days.length < 6; i++) {
    const d = new Date(); d.setDate(d.getDate() + i);
    if (d.getDay() % 6) days.push(d);
  }
  $("date-chips").innerHTML = days.map((d, i) => chip("date", d.toISOString().slice(0, 10), fmtDay(d), i === 0)).join("");
  $("time-chips").innerHTML = ["9:00 AM", "10:30 AM", "1:00 PM", "3:30 PM"].map((s, i) => chip("slot", s, s, i === 0)).join("");
  const appts = getAppts().sort((x, y) => x.ts - y.ts);
  const list = $("appt-list");
  list.innerHTML = "";
  appts.forEach(a => {
    const li = document.createElement("li");
    li.innerHTML = '<span class="grow"><strong></strong><small></small></span><button type="button">Cancel</button>';
    li.querySelector("strong").textContent = a.service;
    li.querySelector("small").textContent = `${a.when} · ${a.ref}`;
    li.querySelector("button").addEventListener("click", () => { saveAppts(getAppts().filter(x => x.ref !== a.ref)); renderAppts(); });
    list.appendChild(li);
  });
  $("appt-upcoming").hidden = appts.length === 0;
}
const appointmentModal = $("appointment-modal");
const closeAppointmentModal = () => {
  appointmentModal.hidden = true;
  renderAppts();
};
$("appointment-form").addEventListener("submit", event => {
  event.preventDefault();
  const f = new FormData(event.currentTarget);
  const [y, m, d] = f.get("date").split("-").map(Number);
  const day = new Date(y, m - 1, d);
  const appt = { ref: "APT-" + String(Math.floor(Math.random() * 100000)).padStart(5, "0"), service: $("appt-service").value, when: `${fmtDay(day)}, ${f.get("slot")}`, ts: day.getTime() };
  saveAppts([...getAppts(), appt]);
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
if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(() => {}));
}
window.addEventListener("pagehide", stopCamera);
