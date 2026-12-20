/*
 * tep-page.js – MĚŘENÍ TEPU NA STRÁNCE
 *
 * Tento soubor obsluhuje čtyři způsoby měření (hodinky přes Bluetooth,
 * kameru telefonu, ťukání a ukázku), kreslí graf a vypisuje výsledky.
 * Všechno počítání (čtení zpráv z hodinek, tep ze světla, zóny,
 * statistika) dělají funkce v tep.js – tenhle soubor jen pracuje se stránkou.
 *
 * Jak to drží pohromadě:
 *   Každý způsob měření, když zjistí tep, zavolá funkci addReading(bpm).
 *   Ta tep uloží do záznamu (samples) a překreslí stránku: velké číslo,
 *   zónu, graf a statistiku. Díky tomu se všechny způsoby měření
 *   chovají na stránce stejně.
 */

// ---------- Prvky stránky ----------

const $ = (id) => document.getElementById(id);

const sourcePicker = $("source-picker");
const hrValue = $("hr-value");
const hrHeart = $("hr-heart");
const hrZone = $("hr-zone");
const zoneBarSegments = $("zone-bar-segments");
const zoneBarLabels = $("zone-bar-labels");
const zoneMarker = $("zone-marker");
const ageInput = $("age");
const ageError = $("age-error");
const maxMethod = $("max-method");
const maxHrText = $("max-hr");
const heartLink = $("heart-link");
const chart = $("hr-chart");
const chartEmpty = $("chart-empty");
const zoneTimesList = $("zone-times");

// Barva pro tep pod zónou 1 (odpočinek)
const REST_COLOR = "#c3cad6";

// Když tep nepřijde déle než tolik sekund, srdíčko přestane tlouct.
const STALE_AFTER = 5;

// ---------- Stav ----------

let samples = []; // záznam měření: { t, bpm }, t = sekundy od začátku
let startTime = null; // kdy měření začalo (ms, performance.now)
let lastReadingAt = 0; // kdy přišel poslední tep (ms)
let currentBpm = null;
let maxHr = 206;
let activeSource = "bluetooth";
let wakeLock = null;

// ---------- Uložení věku (jen v tomto prohlížeči) ----------

function loadSetting(key, fallback) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback; // anonymní okno nebo zakázané úložiště – nevadí
  }
}

function saveSetting(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // nevadí, jen si to příště nebudeme pamatovat
  }
}

// ---------- Maximální tep a zóny ----------

/**
 * Přečte věk a vzorec, spočítá maximální tep a překreslí vše, co na něm závisí.
 */
function updateMaxHr() {
  const checked = validateAge(ageInput.value);
  if (checked.error) {
    ageError.textContent = checked.error;
    ageInput.setAttribute("aria-invalid", "true");
    return;
  }
  ageError.textContent = "";
  ageInput.removeAttribute("aria-invalid");

  const age = checked.value;
  maxHr =
    maxMethod.value === "tanaka" ? estimateMaxHeartRate(age) : estimateMaxHeartRateClassic(age);
  maxHrText.textContent = maxHr;
  saveSetting("tep-age", String(age));
  saveSetting("tep-max-method", maxMethod.value);

  renderZoneBar();
  renderZonesTable(age);
  renderAll();
}

/** Pruh s pěti zónami a hranicemi v tepech za minutu. */
function renderZoneBar() {
  zoneBarSegments.replaceChildren();
  zoneBarLabels.replaceChildren();
  for (const zone of getZoneBounds(maxHr)) {
    const segment = document.createElement("div");
    segment.className = "zone-segment";
    segment.style.background = zone.color;
    segment.textContent = zone.short;
    segment.dataset.zone = zone.id;
    zoneBarSegments.append(segment);

    const label = document.createElement("span");
    label.textContent = zone.min;
    zoneBarLabels.append(label);
  }
  const last = document.createElement("span");
  last.textContent = maxHr;
  zoneBarLabels.append(last);
}

/** Tabulka zón v kapitole Teorie podle zadaného věku a vzorce. */
function renderZonesTable(age) {
  const body = $("zones-table-body");
  const head = document.querySelector(".zones-table thead th:nth-child(3)");
  head.textContent = `Pro ${age} let (max ${maxHr})`;
  body.replaceChildren();
  for (const zone of getZoneBounds(maxHr)) {
    const row = document.createElement("tr");
    const cells = [zone.name.replace("Zóna ", ""), `${zone.from}–${zone.to} %`, `${zone.min}–${zone.max}`];
    cells.forEach((text, i) => {
      const cell = document.createElement("td");
      cell.textContent = text;
      if (i === 0) {
        // barevná tečka před názvem a pod ním krátký popis
        const dot = document.createElement("span");
        dot.className = "zone-dot";
        dot.style.background = zone.color;
        cell.prepend(dot);
        const desc = document.createElement("span");
        desc.className = "zone-desc";
        desc.textContent = zone.text;
        cell.append(desc);
      }
      row.append(cell);
    });
    body.append(row);
  }
}

// ---------- Záznam měření ----------

/**
 * Sem posílají tep všechny způsoby měření.
 * t = čas v sekundách od začátku měření; když ho nezadáme, vezme se
 * skutečný čas (ukázka si posílá vlastní, zrychlený čas).
 */
function addReading(bpm, t) {
  if (!(bpm >= HR_LIMITS.min && bpm <= HR_LIMITS.max)) return; // nesmysl ignorujeme

  const now = performance.now();
  if (startTime === null) startTime = now;
  const time = t ?? (now - startTime) / 1000;

  // Ze dvou údajů ve stejné chvíli necháme jen ten novější.
  const last = samples[samples.length - 1];
  if (last && time - last.t < 0.2) samples.pop();
  samples.push({ t: time, bpm });

  currentBpm = bpm;
  lastReadingAt = now;
  renderAll();
}

function resetRecord() {
  samples = [];
  startTime = null;
  currentBpm = null;
  lastReadingAt = 0;
  renderAll();
}

// ---------- Vykreslení ----------

function renderAll() {
  renderNow();
  renderStats();
  drawChart();
}

/** Velké číslo, srdíčko a zóna. */
function renderNow() {
  const fresh = currentBpm !== null && (performance.now() - lastReadingAt) / 1000 < STALE_AFTER;

  hrValue.textContent = currentBpm ?? "–";
  hrValue.classList.toggle("is-stale", currentBpm !== null && !fresh);

  // Srdíčko tluče v rytmu tepu: jeden úder trvá 60 / tep sekund.
  if (fresh) {
    hrHeart.style.animationDuration = `${60 / currentBpm}s`;
    hrHeart.classList.add("is-beating");
  } else {
    hrHeart.classList.remove("is-beating");
  }

  for (const segment of zoneBarSegments.children) segment.classList.remove("is-active");

  if (currentBpm === null) {
    hrZone.textContent = "Zatím neměříme.";
    hrZone.style.borderColor = "transparent";
    zoneMarker.hidden = true;
    heartLink.href = "srdce.html";
    return;
  }

  const zone = getZone(currentBpm, maxHr);
  const percent = getPercentOfMax(currentBpm, maxHr);
  hrZone.textContent = zone
    ? `${zone.name} · ${percent} % maxima. ${zone.text}`
    : `Pod zónou 1 (odpočinek) · ${percent} % maxima.`;
  hrZone.style.borderColor = zone ? zone.color : REST_COLOR;
  if (zone) zoneBarSegments.children[zone.id - 1].classList.add("is-active");

  // Značka na pruhu: pruh jde od 50 do 100 % maxima.
  const position = Math.min(1, Math.max(0, (percent - 50) / 50));
  zoneMarker.hidden = false;
  zoneMarker.style.left = `${position * 100}%`;

  // Odkaz na animaci srdce při tomhle tepu (posuvník tam jde od 40 do 200).
  heartLink.href = `srdce.html?bpm=${Math.min(200, Math.max(40, currentBpm))}#vizualizace`;
}

/** Statistika a čas v zónách. */
function renderStats() {
  const stats = getStats(samples);
  $("stat-duration").textContent = formatDuration(stats ? stats.duration : 0);
  $("stat-min").textContent = stats ? stats.min : "–";
  $("stat-avg").textContent = stats ? stats.avg : "–";
  $("stat-max").textContent = stats ? stats.max : "–";

  const times = getTimeInZones(samples, maxHr);
  const total = Object.values(times).reduce((a, b) => a + b, 0);
  const rows = [
    { id: 0, name: "Odpočinek", color: REST_COLOR },
    ...ZONES.map((z) => ({ id: z.id, name: z.name, color: z.color })),
  ];
  zoneTimesList.replaceChildren();
  for (const row of rows) {
    const share = total > 0 ? times[row.id] / total : 0;
    const item = document.createElement("li");
    item.innerHTML = `<span class="zone-time-name"></span>
      <span class="zone-time-bar"><span></span></span>
      <span class="zone-time-value"></span>`;
    item.querySelector(".zone-time-name").textContent = row.name;
    const fill = item.querySelector(".zone-time-bar span");
    fill.style.width = `${share * 100}%`;
    fill.style.background = row.color;
    item.querySelector(".zone-time-value").textContent = formatDuration(times[row.id]);
    zoneTimesList.append(item);
  }
}

/**
 * Graf tepu v čase. Kreslíme do <canvas>: v pozadí barevné pruhy zón,
 * přes ně čáru tepu.
 */
function drawChart() {
  const ratio = window.devicePixelRatio || 1;
  const width = chart.clientWidth;
  const height = chart.clientHeight;
  if (width === 0) return;
  chart.width = Math.round(width * ratio);
  chart.height = Math.round(height * ratio);
  const ctx = chart.getContext("2d");
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);

  chartEmpty.hidden = samples.length > 0;

  // Rozsah os: čas aspoň 1 minuta, tep od 40 (nebo méně) do maxima (nebo víc).
  const pad = { left: 34, right: 8, top: 8, bottom: 22 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const duration = samples.length ? samples[samples.length - 1].t - samples[0].t : 0;
  const t0 = samples.length ? samples[0].t : 0;
  const tMax = Math.max(60, Math.ceil(duration / 30) * 30);
  const bpmValues = samples.map((s) => s.bpm);
  const yMin = Math.min(40, ...bpmValues) - 5;
  const yMax = Math.max(maxHr, ...bpmValues) + 5;
  const x = (t) => pad.left + ((t - t0) / tMax) * plotW;
  const y = (bpm) => pad.top + (1 - (bpm - yMin) / (yMax - yMin)) * plotH;

  // Pruhy zón
  for (const zone of getZoneBounds(maxHr)) {
    const top = y(Math.min(zone.max, yMax));
    const bottom = y(Math.max(zone.min, yMin));
    ctx.fillStyle = zone.color + "2e"; // průhledná barva zóny
    ctx.fillRect(pad.left, top, plotW, bottom - top);
  }

  // Popisky os
  const style = getComputedStyle(document.body);
  ctx.fillStyle = style.getPropertyValue("--muted") || "#586174";
  ctx.strokeStyle = "rgba(0, 0, 0, 0.08)";
  ctx.font = "11px system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let bpm = Math.ceil(yMin / 20) * 20; bpm <= yMax; bpm += 20) {
    ctx.fillText(bpm, pad.left - 6, y(bpm));
    ctx.beginPath();
    ctx.moveTo(pad.left, y(bpm));
    ctx.lineTo(pad.left + plotW, y(bpm));
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "top";
  const step = tMax <= 120 ? 30 : tMax <= 600 ? 60 : 300;
  for (let t = 0; t <= tMax; t += step) {
    // poslední popisek zarovnáme doprava, ať nepřečuhuje z grafu
    ctx.textAlign = t === 0 ? "left" : t + step > tMax ? "right" : "center";
    ctx.fillText(formatDuration(t), x(t0 + t), pad.top + plotH + 6);
  }

  // Čára tepu
  if (samples.length > 0) {
    ctx.strokeStyle = "#1c2333";
    ctx.lineWidth = 2.5;
    ctx.lineJoin = "round";
    ctx.beginPath();
    samples.forEach((s, i) => (i === 0 ? ctx.moveTo(x(s.t), y(s.bpm)) : ctx.lineTo(x(s.t), y(s.bpm))));
    ctx.stroke();
    const last = samples[samples.length - 1];
    ctx.fillStyle = "#d23f3f";
    ctx.beginPath();
    ctx.arc(x(last.t), y(last.bpm), 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ---------- Přepínání způsobu měření ----------

const stoppers = {}; // každý způsob měření sem dá funkci, která ho zastaví

function selectSource(source) {
  if (source === activeSource) return;
  stoppers[activeSource]?.();
  activeSource = source;
  for (const button of sourcePicker.querySelectorAll("button")) {
    button.setAttribute("aria-pressed", String(button.dataset.source === source));
  }
  for (const panel of document.querySelectorAll(".source-panel")) {
    panel.hidden = panel.dataset.panel !== source;
  }
}

sourcePicker.addEventListener("click", (event) => {
  const button = event.target.closest("button");
  if (button) selectSource(button.dataset.source);
});

/** Při měření nenecháme telefon zhasnout obrazovku (když to prohlížeč umí). */
async function keepScreenOn(on) {
  try {
    if (on && "wakeLock" in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request("screen");
      wakeLock.addEventListener("release", () => (wakeLock = null));
    } else if (!on && wakeLock) {
      await wakeLock.release();
    }
  } catch {
    // nevadí – obrazovka jen může zhasnout
  }
}

// ---------- 1) Bluetooth: hodinky nebo hrudní pás ----------

const bt = {
  connect: $("bt-connect"),
  disconnect: $("bt-disconnect"),
  status: $("bt-status"),
  device: null,
  connected: false, // jsme připojeni a zprávy s tepem zapisujeme
  messages: 0, // kolik zpráv přišlo od připojení
  firstMessageAt: 0, // kdy přišla první (ms)
  rrSeen: 0, // kolik zpráv obsahovalo RR intervaly
};

function btStatus(text) {
  bt.status.textContent = text;
}

/**
 * Připojí se k hodinkám nebo pásu a začne poslouchat zprávy s tepem.
 * Prohlížeč sám ukáže okno se seznamem zařízení, která vysílají tep
 * (Bluetooth služba "heart_rate").
 */
async function connectBluetooth() {
  try {
    btStatus("Vyberte hodinky nebo pás v okně prohlížeče…");
    const device = await navigator.bluetooth.requestDevice({
      filters: [{ services: ["heart_rate"] }],
    });
    bt.device = device;
    device.addEventListener("gattserverdisconnected", onBluetoothDisconnected);

    btStatus(`Připojuji se k zařízení ${device.name || "bez jména"}…`);
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService("heart_rate");
    const characteristic = await service.getCharacteristic("heart_rate_measurement");
    characteristic.addEventListener("characteristicvaluechanged", onHeartRateMessage);
    await characteristic.startNotifications();
    bt.connected = true;
    bt.messages = 0;
    bt.rrSeen = 0;

    btStatus(`Připojeno: ${device.name || "zařízení"}. Čekám na první tep…`);
    bt.connect.hidden = true;
    bt.disconnect.hidden = false;
    keepScreenOn(true);
  } catch (error) {
    if (error.name === "NotFoundError") {
      btStatus(
        "Nic nevybráno. Nevidíte hodinky v seznamu? Zkontrolujte, že na nich běží vysílání tepu " +
          "a že je zapnuté Bluetooth i poloha (Android ji pro Bluetooth vyžaduje)."
      );
    } else if (error.name === "SecurityError") {
      btStatus("Prohlížeč Bluetooth nepovolil. Stránka musí běžet přes https://.");
    } else {
      btStatus(`Připojení se nepovedlo (${error.message}). Zkuste to znovu.`);
    }
    bt.device?.gatt?.disconnect();
  }
}

/** Přišla zpráva z hodinek: přečteme ji (tep.js) a tep zapíšeme. */
function onHeartRateMessage(event) {
  // Pojistka: po odpojení nebo přepnutí na jiné měření zprávy nezapisujeme.
  if (!bt.connected || activeSource !== "bluetooth") return;
  const view = event.target.value; // DataView = "okno" do bajtů zprávy
  const bytes = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
  const message = parseHeartRateMeasurement(bytes);
  showRawMessage(bytes, message);

  if (message.contact === false) {
    btStatus("Senzor se nedotýká kůže – utáhněte řemínek nebo navlhčete pás.");
    return;
  }
  if (message.bpm === 0) return; // hodinky ještě tep nenašly
  btStatus(`Připojeno: ${bt.device?.name || "zařízení"}. Přijímám tep.`);
  addReading(message.bpm);
}

/**
 * Ukáže, co přesně hodinky poslaly: bajty, příznaky v bitech a co z nich
 * program vyčetl. Jen pro zvědavce – na měření to nemá vliv.
 */
function showRawMessage(bytes, message) {
  const now = performance.now();
  if (bt.messages === 0) bt.firstMessageAt = now;
  bt.messages += 1;
  if (message.rrIntervals.length > 0) bt.rrSeen += 1;

  $("bt-raw").hidden = false;

  const labels = labelBytes(bytes);
  $("raw-bytes").replaceChildren(
    ...Array.from(bytes).map((value, i) => {
      const box = document.createElement("div");
      box.className = "byte" + (labels[i] === "tep" || labels[i].startsWith("tep ") ? " byte-hr" : "");
      box.innerHTML = '<span class="byte-value"></span><span class="byte-name"></span>';
      box.firstChild.textContent = value;
      box.lastChild.textContent = labels[i];
      return box;
    })
  );

  $("raw-bits").textContent = toBits(bytes[0]);
  $("raw-flags").replaceChildren(
    ...describeFlags(bytes[0]).map((flag) => {
      const item = document.createElement("li");
      item.textContent = `bit ${flag.bit} = ${flag.on ? 1 : 0}: ${flag.text}`;
      item.classList.toggle("is-on", flag.on);
      return item;
    })
  );

  const seconds = (now - bt.firstMessageAt) / 1000;
  const every = bt.messages > 1 ? seconds / (bt.messages - 1) : null;
  const parts = [
    `Tep: ${message.bpm}.`,
    message.contact === null ? "Dotyk s kůží: hodinky nehlásí." : `Dotyk s kůží: ${message.contact ? "ano" : "ne"}.`,
    message.energy === null ? "" : `Energie: ${message.energy} kJ.`,
    message.rrIntervals.length ? `RR intervaly: ${message.rrIntervals.join(", ")} ms.` : "",
    `Zpráv od připojení: ${bt.messages}` + (every ? `, přibližně jedna za ${formatNumberCs(every)} s.` : "."),
    `RR intervaly přišly v ${bt.rrSeen} z ${bt.messages} zpráv.`,
  ];
  $("raw-summary").textContent = parts.filter(Boolean).join(" ");
}

/** Číslo s jedním desetinným místem a desetinnou čárkou. */
function formatNumberCs(value) {
  return value.toFixed(1).replace(".", ",");
}

function onBluetoothDisconnected() {
  bt.connected = false;
  btStatus("Odpojeno. Hodinky přestaly vysílat nebo jsou moc daleko.");
  bt.connect.hidden = false;
  bt.disconnect.hidden = true;
  keepScreenOn(false);
}

function disconnectBluetooth() {
  if (bt.device?.gatt?.connected) bt.device.gatt.disconnect(); // vyvolá i onBluetoothDisconnected
  if (bt.connected) onBluetoothDisconnected();
}

if ("bluetooth" in navigator) {
  bt.connect.addEventListener("click", connectBluetooth);
  bt.disconnect.addEventListener("click", disconnectBluetooth);
} else {
  bt.connect.disabled = true;
  $("bt-unsupported").hidden = false;
}
stoppers.bluetooth = disconnectBluetooth;

// ---------- 2) Kamera telefonu ----------

const cam = {
  start: $("cam-start"),
  stop: $("cam-stop"),
  status: $("cam-status"),
  box: $("ppg-box"),
  video: $("cam-video"),
  canvas: $("ppg-canvas"),
  choice: $("cam-choice"),
  select: $("cam-select"),
  stream: null,
  running: false,
  buffer: [], // { t, red, green } za posledních několik sekund
  lastEstimate: 0,
  lastReading: 0,
  torch: false,
  loop: 0, // číslo smyčky snímků – po přepnutí kamery běží jen ta nejnovější
};

// Malé plátno, na které zmenšíme snímek z kamery a spočítáme průměrnou barvu.
const frameCanvas = document.createElement("canvas");
frameCanvas.width = 32;
frameCanvas.height = 24;
const frameCtx = frameCanvas.getContext("2d", { willReadFrequently: true });

// Kolik sekund signálu používáme na výpočet tepu.
const CAMERA_WINDOW = 10;

function camStatus(text) {
  cam.status.textContent = text;
}

/**
 * Zapne kameru. deviceId = která kamera (když ji uživatel vybral v nabídce);
 * bez něj si prohlížeč vybere zadní kameru sám.
 */
async function startCamera(deviceId) {
  if (!navigator.mediaDevices?.getUserMedia) {
    camStatus("Tento prohlížeč neumí kameru. Zkuste Chrome.");
    return;
  }
  try {
    camStatus("Zapínám kameru…");
    cam.stream = await navigator.mediaDevices.getUserMedia({
      video: {
        ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: "environment" } }),
        width: { ideal: 320 },
        height: { ideal: 240 },
        frameRate: { ideal: 30 },
      },
      audio: false,
    });
  } catch (error) {
    camStatus(
      error.name === "NotAllowedError"
        ? "Kamera nebyla povolena. Povolte ji v nastavení prohlížeče u této stránky."
        : `Kameru se nepodařilo zapnout (${error.message}).`
    );
    return;
  }

  cam.video.srcObject = cam.stream;
  await cam.video.play();

  // Blesk (svítilna). Umí ho jen některé telefony a prohlížeče.
  const track = cam.stream.getVideoTracks()[0];
  cam.torch = false;
  try {
    if (track.getCapabilities?.().torch) {
      await track.applyConstraints({ advanced: [{ torch: true }] });
      cam.torch = true;
    }
  } catch {
    cam.torch = false;
  }

  cam.running = true;
  cam.buffer = [];
  cam.box.hidden = false;
  cam.start.hidden = true;
  cam.stop.hidden = false;
  camStatus(
    cam.torch
      ? "Přiložte prst na kameru a blesk."
      : "U této kamery se blesk nezapnul. Zkuste jinou kameru, nebo měřte s lampou za prstem."
  );
  keepScreenOn(true);
  listCameras(track);
  cam.loop += 1;
  nextFrame(cam.loop);
}

/**
 * Nabídka zadních kamer. Telefony jich mívají víc (hlavní, širokoúhlá,
 * teleobjektiv) a blesk obvykle umí zapnout jen ta hlavní. Názvy kamer
 * prohlížeč prozradí až po povolení kamery, proto seznam děláme až teď.
 */
async function listCameras(track) {
  let cameras = [];
  try {
    cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
  } catch {
    return;
  }
  const back = cameras.filter((d) => /back|rear|environment|zadn/i.test(d.label));
  const list = back.length > 0 ? back : cameras;
  cam.choice.hidden = list.length < 2;
  const current = track.getSettings?.().deviceId;
  cam.select.replaceChildren(
    ...list.map((device, i) => {
      const option = document.createElement("option");
      option.value = device.deviceId;
      option.textContent = `Kamera ${i + 1}${device.label ? ` (${device.label})` : ""}`;
      option.selected = device.deviceId === current;
      return option;
    })
  );
}

/** Uživatel vybral jinou kameru: vypneme tu starou a zapneme novou. */
cam.select.addEventListener("change", () => {
  cam.running = false;
  cam.stream?.getTracks().forEach((track) => track.stop());
  startCamera(cam.select.value);
});

function stopCamera() {
  cam.running = false;
  cam.stream?.getTracks().forEach((track) => track.stop()); // zhasne i blesk
  cam.stream = null;
  cam.video.srcObject = null;
  cam.box.hidden = true;
  cam.start.hidden = false;
  cam.stop.hidden = true;
  cam.choice.hidden = true;
  keepScreenOn(false);
}

/** Počkáme na další snímek z kamery (když to prohlížeč umí, přesně na snímek). */
function nextFrame(loop) {
  if (!cam.running || loop !== cam.loop) return; // stará smyčka skončí
  const next = () => onFrame(loop);
  if (cam.video.requestVideoFrameCallback) {
    cam.video.requestVideoFrameCallback(next);
  } else {
    requestAnimationFrame(next);
  }
}

/**
 * Jeden snímek z kamery: zmenšíme ho, spočítáme průměrnou červenou
 * a zelenou barvu a přidáme je do signálu.
 */
function onFrame(loop) {
  if (!cam.running || loop !== cam.loop) return;
  const now = performance.now() / 1000;

  frameCtx.drawImage(cam.video, 0, 0, frameCanvas.width, frameCanvas.height);
  const pixels = frameCtx.getImageData(0, 0, frameCanvas.width, frameCanvas.height).data;
  let red = 0;
  let green = 0;
  let blue = 0;
  for (let i = 0; i < pixels.length; i += 4) {
    red += pixels[i];
    green += pixels[i + 1];
    blue += pixels[i + 2];
  }
  const count = pixels.length / 4;
  red /= count;
  green /= count;
  blue /= count;

  if (!isFingerOnCamera(red, green, blue)) {
    // Bez prstu signál zahodíme – začneme znovu, až prst přiložíte.
    if (cam.buffer.length) camStatus("Přiložte prst na kameru (a blesk) a nehýbejte se.");
    cam.buffer = [];
    drawPpg(null);
  } else {
    cam.buffer.push({ t: now, red, green });
    while (cam.buffer.length && now - cam.buffer[0].t > CAMERA_WINDOW) cam.buffer.shift();

    // Tep počítáme dvakrát za sekundu (výpočet je na každý snímek zbytečný).
    if (now - cam.lastEstimate > 0.5) {
      cam.lastEstimate = now;
      estimateFromCamera(now);
    }
  }
  nextFrame(loop);
}

/**
 * Spočítá tep ze signálu (tep.js). Zkusíme červenou i zelenou barvu
 * a vezmeme tu, která dává pravidelnější údery – u některých telefonů
 * je červená přesvícená (všude 255) a puls je vidět jen v zelené.
 */
function estimateFromCamera(now) {
  const seconds = now - cam.buffer[0].t;
  if (seconds < 5) {
    camStatus(`Prst je na místě. Měřím… ${Math.ceil(5 - seconds)} s`);
    drawPpg(null);
    return;
  }
  const t0 = cam.buffer[0].t;
  const fromRed = estimateBpmFromPpg(cam.buffer.map((s) => ({ t: s.t - t0, value: s.red })));
  const fromGreen = estimateBpmFromPpg(cam.buffer.map((s) => ({ t: s.t - t0, value: s.green })));
  const best = fromGreen.quality > fromRed.quality ? fromGreen : fromRed;

  drawPpg(best);
  if (best.bpm === null || best.quality < 0.5) {
    camStatus("Signál je neklidný. Nehýbejte se a na kameru netlačte.");
    return;
  }
  camStatus(`Měřím. Kvalita signálu: ${best.quality >= 0.8 ? "dobrá" : "střední"}.`);
  if (now - cam.lastReading >= 1) {
    cam.lastReading = now;
    addReading(best.bpm);
  }
}

/** Nakreslí křivku pulsu z kamery a tečky na nalezených úderech. */
function drawPpg(result) {
  const ratio = window.devicePixelRatio || 1;
  const width = cam.canvas.clientWidth;
  const height = cam.canvas.clientHeight;
  cam.canvas.width = Math.round(width * ratio);
  cam.canvas.height = Math.round(height * ratio);
  const ctx = cam.canvas.getContext("2d");
  ctx.scale(ratio, ratio);
  ctx.clearRect(0, 0, width, height);
  if (!result || result.signal.length < 2) return;

  const signal = result.signal;
  const min = Math.min(...signal);
  const max = Math.max(...signal);
  const x = (i) => (i / (signal.length - 1)) * width;
  const y = (v) => height - 6 - ((v - min) / (max - min || 1)) * (height - 12);

  ctx.strokeStyle = "#d23f3f";
  ctx.lineWidth = 2;
  ctx.beginPath();
  signal.forEach((v, i) => (i === 0 ? ctx.moveTo(x(i), y(v)) : ctx.lineTo(x(i), y(v))));
  ctx.stroke();

  ctx.fillStyle = "#1c2333";
  for (const t of result.peaks) {
    const i = Math.round(t * PPG_RATE);
    ctx.beginPath();
    ctx.arc(x(i), y(signal[i]), 3.5, 0, Math.PI * 2);
    ctx.fill();
  }
}

cam.start.addEventListener("click", () => startCamera());
cam.stop.addEventListener("click", stopCamera);
stoppers.camera = stopCamera;

// ---------- 3) Ťukání ----------

const tap = {
  button: $("tap-button"),
  status: $("tap-status"),
  times: [],
};

// Po kolika sekundách bez ťuknutí začneme počítat znovu.
const TAP_RESET_AFTER = 2.5;

tap.button.addEventListener("click", () => {
  const now = performance.now() / 1000;
  const last = tap.times[tap.times.length - 1];
  if (last !== undefined && now - last > TAP_RESET_AFTER) tap.times = [];
  tap.times.push(now);
  if (tap.times.length > 12) tap.times.shift(); // stačí posledních pár úderů

  // Krátké "zabliknutí" tlačítka jako odezva
  tap.button.classList.remove("is-tapped");
  void tap.button.offsetWidth; // trik: restart animace
  tap.button.classList.add("is-tapped");

  const bpm = bpmFromTaps(tap.times);
  if (bpm === null) {
    tap.status.textContent = `Ťuknutí: ${tap.times.length} z 5…`;
  } else {
    tap.status.textContent = "Počítám z posledních ťuknutí. Když přestanete, za chvíli se začne znovu.";
    addReading(bpm);
  }
});
stoppers.tap = () => {
  tap.times = [];
  tap.status.textContent = "";
};

// ---------- 4) Ukázka: vymyšlený trénink ----------

// Úseky tréninku: jak dlouho (s) a na jaký tep se postupně dostane.
const DEMO_PLAN = [
  { name: "klid", duration: 20, to: 72 },
  { name: "rozcvička", duration: 30, to: 125 },
  { name: "běh", duration: 45, to: 160 },
  { name: "sprint", duration: 15, to: 192 },
  { name: "odpočinek", duration: 45, to: 105 },
];
const DEMO_SPEED = 4; // ukázka běží 4× rychleji než skutečnost

const demo = {
  start: $("demo-start"),
  stop: $("demo-stop"),
  status: $("demo-status"),
  timer: null,
  time: 0,
  bpm: 70,
};

function startDemo() {
  resetRecord();
  demo.time = 0;
  demo.bpm = 70;
  demo.start.hidden = true;
  demo.stop.hidden = false;
  demo.timer = setInterval(demoTick, 1000 / DEMO_SPEED);
  demoTick();
}

function demoTick() {
  // Najdeme úsek, ve kterém ukázka právě je.
  let elapsed = demo.time;
  const part = DEMO_PLAN.find((p) => (elapsed -= p.duration) < 0);
  if (!part) {
    stopDemo();
    demo.status.textContent = "Ukázka skončila. Podívejte se na graf a čas v zónách.";
    return;
  }
  // Tep se k cíli úseku přibližuje postupně, jako u skutečného srdce.
  demo.bpm += (part.to - demo.bpm) * 0.12;
  const noise = (Math.random() - 0.5) * 3;
  demo.status.textContent = `Teď: ${part.name}`;
  addReading(Math.round(demo.bpm + noise), demo.time);
  demo.time += 1;
}

function stopDemo() {
  clearInterval(demo.timer);
  demo.timer = null;
  demo.start.hidden = false;
  demo.stop.hidden = true;
}

demo.start.addEventListener("click", startDemo);
demo.stop.addEventListener("click", () => {
  stopDemo();
  demo.status.textContent = "Ukázka zastavena.";
});
stoppers.demo = () => {
  stopDemo();
  demo.status.textContent = "";
  resetRecord(); // vymyšlená data nemícháme se skutečným měřením
};

// ---------- Tlačítka záznamu ----------

$("record-reset").addEventListener("click", resetRecord);

$("record-download").addEventListener("click", () => {
  if (samples.length === 0) return;
  const blob = new Blob([toCsv(samples)], { type: "text/csv;charset=utf-8" });
  const link = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 16).replace("T", "-").replace(":", "");
  link.href = URL.createObjectURL(blob);
  link.download = `tep-${stamp}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
});

// ---------- Start ----------

ageInput.value = loadSetting("tep-age", "14");
maxMethod.value = loadSetting("tep-max-method", "classic") === "tanaka" ? "tanaka" : "classic";
ageInput.addEventListener("input", updateMaxHr);
maxMethod.addEventListener("change", updateMaxHr);
window.addEventListener("resize", drawChart);

// Jednou za sekundu zkontrolujeme, jestli tep pořád přichází
// (když ne, srdíčko přestane tlouct a číslo zešedne).
setInterval(renderNow, 1000);

updateMaxHr();
