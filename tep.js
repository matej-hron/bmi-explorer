/*
 * tep.js – VÝPOČTY PRO MODUL MĚŘENÍ TEPU
 *
 * Stejně jako bmi.js a srdce.js tady nic nemění webovou stránku.
 * Jsou tu jen čísla a pravidla:
 *   - jak přečíst tep z dat, která pošlou hodinky nebo hrudní pás (Bluetooth),
 *   - jak spočítat tep z kamery telefonu (z jasu prstu),
 *   - jak spočítat tep z ťukání do tlačítka,
 *   - maximální tep, tepové zóny a statistiky měření.
 * Díky tomu to můžeme vyzkoušet automatickými testy (tests/tep.test.js),
 * i když u testů žádné hodinky ani kamera nejsou.
 *
 * Se stránkou (Bluetooth, kamera, grafy) pracuje až soubor tep-page.js.
 */

// Tep, který ještě považujeme za možný. Co je mimo, je chyba měření.
const HR_LIMITS = { min: 30, max: 230 };

// Rozsah věku, pro který počítáme odhad maximálního tepu.
const AGE_LIMITS = { min: 8, max: 100 };

// Tepové zóny jako procenta maximálního tepu. Stejné rozdělení
// používají v základním nastavení hodinky Garmin.
//   from, to = od kolika do kolika procent maximálního tepu
const ZONES = [
  { id: 1, name: "Zóna 1 – velmi lehká", short: "Z1", from: 50, to: 60, color: "#8fa3b8",
    text: "Rozcvička, procházka, vyklusání." },
  { id: 2, name: "Zóna 2 – lehká", short: "Z2", from: 60, to: 70, color: "#3f8fd2",
    text: "Pohodové tempo, dá se při tom mluvit celými větami." },
  { id: 3, name: "Zóna 3 – střední", short: "Z3", from: 70, to: 80, color: "#3da66a",
    text: "Svižné tempo, mluví se už hůř. Trénuje vytrvalost." },
  { id: 4, name: "Zóna 4 – těžká", short: "Z4", from: 80, to: 90, color: "#e9a023",
    text: "Rychlé tempo, dýchá se ztěžka. Vydrží se jen pár minut." },
  { id: 5, name: "Zóna 5 – maximální", short: "Z5", from: 90, to: 100, color: "#d23f3f",
    text: "Sprint naplno. Vydrží se jen chvilku." },
];

// ---------- Bluetooth: data z hodinek nebo hrudního pásu ----------

/**
 * Přečte jednu zprávu "Heart Rate Measurement", kterou posílají hodinky
 * nebo pás standardní Bluetooth službou "Heart Rate" (0x180D).
 *
 * Zpráva je řada bajtů (čísel 0–255):
 *   bajt 0 = "příznaky" (flags) – jednotlivé bity říkají, co ve zprávě je:
 *     bit 0: tep je ve 2 bajtech (jinak v 1 bajtu)
 *     bit 1–2: jestli senzor pozná, že se dotýká kůže, a jestli se dotýká
 *     bit 3: ve zprávě je i spotřebovaná energie (2 bajty)
 *     bit 4: ve zprávě jsou RR intervaly (časy mezi údery)
 *   potom tep, případně energie a RR intervaly.
 *
 * RR interval je čas mezi dvěma údery v 1/1024 sekundy. Převedeme ho na ms.
 *
 * bytes = pole čísel nebo Uint8Array.
 * Vrátí { bpm, contact, energy, rrIntervals }.
 *   contact = true / false, nebo null, když to senzor nepozná.
 */
function parseHeartRateMeasurement(bytes) {
  const data = Array.from(bytes);
  if (data.length < 2) {
    throw new Error("Zpráva je moc krátká.");
  }

  const flags = data[0];
  const is16bit = (flags & 0b00001) !== 0;
  const contactSupported = (flags & 0b00100) !== 0;
  const contactDetected = (flags & 0b00010) !== 0;
  const hasEnergy = (flags & 0b01000) !== 0;
  const hasRr = (flags & 0b10000) !== 0;

  // Číslo ze dvou bajtů: nižší bajt je první ("little endian").
  const read16 = (i) => data[i] + data[i + 1] * 256;

  let index = 1;
  let bpm;
  if (is16bit) {
    bpm = read16(index);
    index += 2;
  } else {
    bpm = data[index];
    index += 1;
  }

  let energy = null;
  if (hasEnergy) {
    energy = read16(index);
    index += 2;
  }

  const rrIntervals = [];
  if (hasRr) {
    while (index + 1 < data.length) {
      rrIntervals.push(Math.round((read16(index) / 1024) * 1000));
      index += 2;
    }
  }

  return {
    bpm,
    contact: contactSupported ? contactDetected : null,
    energy,
    rrIntervals,
  };
}

/**
 * Číslo jako 8 bitů (nul a jedniček), např. 22 → "00010110".
 * Bit 0 je úplně vpravo.
 */
function toBits(byte) {
  return byte.toString(2).padStart(8, "0");
}

/**
 * Co znamenají jednotlivé bity prvního bajtu zprávy ("příznaky").
 * Vrátí pole { bit, on, text } pro bity 0–4 (bity 5–7 se nepoužívají).
 */
function describeFlags(flags) {
  const bit = (n) => (flags & (1 << n)) !== 0;
  return [
    { bit: 0, on: bit(0), text: bit(0) ? "tep je ve 2 bajtech" : "tep je v 1 bajtu" },
    { bit: 1, on: bit(1), text: bit(1) ? "senzor se dotýká kůže" : "dotyk s kůží nehlásí" },
    { bit: 2, on: bit(2), text: bit(2) ? "senzor umí poznat dotyk s kůží" : "senzor dotyk s kůží nepozná" },
    { bit: 3, on: bit(3), text: bit(3) ? "ve zprávě je spotřebovaná energie" : "energie ve zprávě není" },
    { bit: 4, on: bit(4), text: bit(4) ? "ve zprávě jsou RR intervaly" : "RR intervaly ve zprávě nejsou" },
  ];
}

/**
 * Popisky k jednotlivým bajtům zprávy – co který bajt znamená.
 * Např. [22, 72, 0, 4] → ["příznaky", "tep", "RR 1 (dolní)", "RR 1 (horní)"].
 */
function labelBytes(bytes) {
  const data = Array.from(bytes);
  const flags = data[0];
  const labels = ["příznaky"];
  if (flags & 0b1) labels.push("tep (dolní)", "tep (horní)");
  else labels.push("tep");
  if (flags & 0b1000) labels.push("energie (dolní)", "energie (horní)");
  let rr = 1;
  while (labels.length < data.length) {
    labels.push(flags & 0b10000 ? `RR ${rr} (dolní)` : "?");
    if (labels.length < data.length) labels.push(flags & 0b10000 ? `RR ${rr} (horní)` : "?");
    rr++;
  }
  return labels.slice(0, data.length);
}

// ---------- Maximální tep a zóny ----------

/**
 * Odhad maximálního tepu podle věku (Tanaka a kol., 2001):
 *   maximální tep ≈ 208 − 0,7 × věk
 * Příklad: 14 let → 208 − 9,8 = 198,2 → 198.
 * Je to jen průměr: u konkrétního člověka se může lišit i o 10–20 tepů.
 */
function estimateMaxHeartRate(age) {
  return Math.round(208 - 0.7 * age);
}

/**
 * Starší a známější vzorec 220 − věk. Na stránce ho ukazujeme pro srovnání.
 */
function estimateMaxHeartRateClassic(age) {
  return 220 - age;
}

/**
 * Kontrola věku z políčka. Vrátí { value } nebo { error }.
 */
function validateAge(value) {
  const text = String(value).trim();
  if (text === "") return { error: "Zadejte věk." };
  const age = Number(text.replace(",", "."));
  if (!Number.isFinite(age)) return { error: "Věk musí být číslo." };
  if (!Number.isInteger(age)) return { error: "Zadejte věk v celých letech." };
  if (age < AGE_LIMITS.min || age > AGE_LIMITS.max) {
    return { error: `Zadejte věk od ${AGE_LIMITS.min} do ${AGE_LIMITS.max} let.` };
  }
  return { value: age };
}

/**
 * Hranice zón v tepech za minutu pro daný maximální tep.
 * Vrátí pole { ...zóna, min, max } (min včetně, max bez).
 */
function getZoneBounds(maxHr) {
  return ZONES.map((zone) => ({
    ...zone,
    min: Math.round((zone.from / 100) * maxHr),
    max: Math.round((zone.to / 100) * maxHr),
  }));
}

/**
 * Ve které zóně je tep. Vrátí zónu (objekt ze ZONES) nebo null,
 * když je tep pod zónou 1 (odpočinek). Nad maximem počítáme zónu 5.
 */
function getZone(bpm, maxHr) {
  const percent = (bpm / maxHr) * 100;
  if (percent < ZONES[0].from) return null;
  for (const zone of ZONES) {
    if (percent < zone.to) return zone;
  }
  return ZONES[ZONES.length - 1];
}

/**
 * Kolik procent maximálního tepu je aktuální tep (zaokrouhleno).
 */
function getPercentOfMax(bpm, maxHr) {
  return Math.round((bpm / maxHr) * 100);
}

// ---------- Statistiky měření ----------

/**
 * Statistika ze záznamu měření.
 * samples = pole { t, bpm }, t = čas v sekundách od začátku měření.
 * Vrátí { min, max, avg, duration } nebo null, když nic nemáme.
 * Průměr počítáme vážený časem: každý údaj platí, dokud nepřijde další.
 * (Hodinky totiž nemusí posílat údaje přesně pravidelně.)
 */
function getStats(samples) {
  if (samples.length === 0) return null;
  let min = Infinity;
  let max = -Infinity;
  for (const s of samples) {
    min = Math.min(min, s.bpm);
    max = Math.max(max, s.bpm);
  }

  const duration = samples[samples.length - 1].t - samples[0].t;
  let avg;
  if (duration <= 0) {
    avg = samples.reduce((sum, s) => sum + s.bpm, 0) / samples.length;
  } else {
    let weighted = 0;
    for (let i = 0; i < samples.length - 1; i++) {
      weighted += samples[i].bpm * (samples[i + 1].t - samples[i].t);
    }
    avg = weighted / duration;
  }
  return { min, max, avg: Math.round(avg), duration };
}

/**
 * Kolik sekund strávil tep v každé zóně.
 * Vrátí objekt { 0: odpočinek, 1: ..., 5: ... } (klíč = číslo zóny).
 */
function getTimeInZones(samples, maxHr) {
  const result = { 0: 0, 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (let i = 0; i < samples.length - 1; i++) {
    const zone = getZone(samples[i].bpm, maxHr);
    result[zone ? zone.id : 0] += samples[i + 1].t - samples[i].t;
  }
  return result;
}

/**
 * Záznam měření jako text CSV (tabulka, kterou otevře Excel).
 * Oddělujeme středníkem a desetinnou čárkou, jak je zvykem v češtině.
 */
function toCsv(samples) {
  const lines = ["cas_s;tep"];
  for (const s of samples) {
    lines.push(`${s.t.toFixed(1).replace(".", ",")};${s.bpm}`);
  }
  return lines.join("\n") + "\n";
}

// ---------- Ťukání do tlačítka ----------

/**
 * Medián: prostřední hodnota po seřazení. Na rozdíl od průměru ho
 * nerozhodí jedna úplně ujetá hodnota (třeba jedno vynechané ťuknutí).
 */
function median(values) {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/**
 * Tep z ťukání: taps = časy ťuknutí v sekundách.
 * Spočítáme časy mezi ťuknutími a z jejich mediánu tep: 60 / interval.
 * Potřebujeme aspoň 5 ťuknutí (4 intervaly). Jinak vrátíme null.
 */
function bpmFromTaps(taps, minTaps = 5) {
  if (taps.length < minTaps) return null;
  const intervals = [];
  for (let i = 1; i < taps.length; i++) {
    intervals.push(taps[i] - taps[i - 1]);
  }
  const interval = median(intervals);
  if (!(interval > 0)) return null;
  return Math.round(60 / interval);
}

// ---------- Kamera: tep z jasu prstu ----------
//
// Když přiložíte prst na kameru a svítí blesk, světlo prochází prstem.
// Při každém úderu srdce do prstu přiteče trochu víc krve a ta pohltí
// trochu víc světla – obraz nepatrně ztmavne. Tomu se říká
// fotopletysmografie (PPG). Stejně měří i hodinky na zápěstí.
//
// Z kamery tedy dostáváme řadu čísel "jas prstu v čase". Zpracujeme ji
// ve třech krocích:
//   1. převzorkujeme ji na pravidelné kroky (kamera netočí úplně pravidelně),
//   2. odečteme pomalé změny (posunutí prstu, ohřátí) a vyhladíme šum,
//   3. najdeme "údolí" (nejtmavší místa = údery) a změříme vzdálenosti mezi nimi.

// Jak často signál převzorkujeme (vzorků za sekundu).
const PPG_RATE = 30;

/**
 * Převzorkuje signál na pravidelné kroky (rate vzorků za sekundu).
 * samples = pole { t, value } seřazené podle času (t v sekundách).
 * Mezi dvěma naměřenými body dopočítá hodnotu na přímce mezi nimi.
 */
function resample(samples, rate = PPG_RATE) {
  if (samples.length < 2) return [];
  const result = [];
  const start = samples[0].t;
  const end = samples[samples.length - 1].t;
  let j = 0;
  for (let t = start; t <= end; t += 1 / rate) {
    while (j < samples.length - 2 && samples[j + 1].t < t) j++;
    const a = samples[j];
    const b = samples[j + 1];
    const share = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
    result.push(a.value + (b.value - a.value) * share);
  }
  return result;
}

/**
 * Klouzavý průměr: každou hodnotu nahradí průměrem jejího okolí
 * (window vzorků). Vyhladí rychlé "zubaté" změny.
 */
function movingAverage(values, window) {
  const half = Math.floor(window / 2);
  const result = [];
  for (let i = 0; i < values.length; i++) {
    const from = Math.max(0, i - half);
    const to = Math.min(values.length - 1, i + half);
    let sum = 0;
    for (let k = from; k <= to; k++) sum += values[k];
    result.push(sum / (to - from + 1));
  }
  return result;
}

/**
 * Připraví signál z kamery: pravidelné kroky, bez pomalých změn, vyhlazený
 * a otočený (údery jsou pak "kopečky" místo "údolí").
 */
function filterPpg(samples, rate = PPG_RATE) {
  const even = resample(samples, rate);
  // Pomalé změny = průměr přes asi 1 sekundu. Odečteme je.
  const slow = movingAverage(even, Math.round(rate));
  const fast = even.map((v, i) => v - slow[i]);
  // Šum vyhladíme průměrem přes asi 0,15 sekundy a signál otočíme.
  return movingAverage(fast, Math.max(1, Math.round(rate * 0.15))).map((v) => -v);
}

/**
 * Najde vrcholy ("kopečky") v signálu.
 * Vrcholem je místo vyšší než okolí, které je dost vysoko (nad threshold)
 * a dost daleko od předchozího vrcholu (aspoň minGap vzorků) – srdce
 * nemůže bít víc než asi 200× za minutu.
 * Vrátí pole indexů.
 */
function findPeaks(values, minGap, threshold) {
  const peaks = [];
  for (let i = 1; i < values.length - 1; i++) {
    const isTop = values[i] > values[i - 1] && values[i] >= values[i + 1];
    if (!isTop || values[i] < threshold) continue;
    const last = peaks[peaks.length - 1];
    if (last !== undefined && i - last < minGap) {
      // Dva vrcholy moc blízko u sebe: necháme ten vyšší.
      if (values[i] > values[last]) peaks[peaks.length - 1] = i;
    } else {
      peaks.push(i);
    }
  }
  return peaks;
}

/**
 * Spočítá tep ze signálu kamery.
 * samples = pole { t, value } za posledních několik sekund (ideálně 8–10 s).
 * Vrátí { bpm, quality, peaks, signal }:
 *   bpm     = tep, nebo null, když se z dat nedá spočítat
 *   quality = 0 až 1, jak pravidelné jsou údery (1 = úplně pravidelné)
 *   peaks   = časy úderů v sekundách (od začátku samples)
 *   signal  = upravený signál (pro graf na stránce)
 */
function estimateBpmFromPpg(samples, rate = PPG_RATE) {
  const empty = { bpm: null, quality: 0, peaks: [], signal: [] };
  if (samples.length < 2 || samples[samples.length - 1].t - samples[0].t < 4) return empty;

  const signal = filterPpg(samples, rate);

  // Práh: vrchol musí být nad 30 % "typické výšky" signálu.
  const mean = signal.reduce((s, v) => s + v, 0) / signal.length;
  const spread = Math.sqrt(signal.reduce((s, v) => s + (v - mean) ** 2, 0) / signal.length);
  if (spread === 0) return { ...empty, signal };

  const minGap = Math.round((60 / HR_LIMITS.max) * rate * 1.2);
  const peakIndexes = findPeaks(signal, minGap, mean + 0.3 * spread);
  if (peakIndexes.length < 3) return { ...empty, signal };

  const intervals = [];
  for (let i = 1; i < peakIndexes.length; i++) {
    intervals.push((peakIndexes[i] - peakIndexes[i - 1]) / rate);
  }
  const interval = median(intervals);
  const bpm = Math.round(60 / interval);

  // Kvalita: jak moc se intervaly liší od mediánu. Malý rozdíl = dobré měření.
  const deviation = median(intervals.map((x) => Math.abs(x - interval))) / interval;
  const quality = Math.max(0, Math.min(1, 1 - deviation * 5));

  if (bpm < HR_LIMITS.min || bpm > HR_LIMITS.max) return { ...empty, signal };
  return { bpm, quality, peaks: peakIndexes.map((i) => i / rate), signal };
}

/**
 * Leží na kameře prst? Prst prosvícený bleskem je hlavně červený:
 * červená složka je silná, zelená a modrá slabé.
 * red, green, blue = průměrný jas barev v obrázku (0–255).
 */
function isFingerOnCamera(red, green, blue) {
  return red > 60 && red > green * 1.8 && red > blue * 1.8;
}

// ---------- Pomocné ----------

/**
 * Délka v sekundách jako text "m:ss", např. 75 → "1:15".
 */
function formatDuration(seconds) {
  const whole = Math.max(0, Math.floor(seconds));
  const m = Math.floor(whole / 60);
  const s = whole % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}
