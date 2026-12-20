/*
 * Automatické testy výpočtů z tep.js (modul Měření tepu).
 *
 * Spuštění ve složce projektu:
 *   node --test
 *
 * Hodinky ani kamera tu nejsou. Místo nich vyrobíme data, která
 * vypadají stejně jako skutečná, a zkontrolujeme, že je umíme přečíst.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const code = fs.readFileSync(path.join(__dirname, "..", "tep.js"), "utf8");
const hr = vm.runInNewContext(
  code +
    "\n({ ZONES, parseHeartRateMeasurement, toBits, describeFlags, labelBytes, estimateMaxHeartRate, estimateMaxHeartRateClassic," +
    " validateAge, getZoneBounds, getZone, getPercentOfMax, getStats, getTimeInZones, toCsv," +
    " median, bpmFromTaps, resample, estimateBpmFromPpg, isFingerOnCamera, formatDuration })"
);

// ---------- Bluetooth ----------

test("Bluetooth: tep v 1 bajtu (nejběžnější zpráva)", () => {
  // flags 0 = tep v 1 bajtu, nic dalšího; tep 72
  const m = hr.parseHeartRateMeasurement([0x00, 72]);
  assert.equal(m.bpm, 72);
  assert.equal(m.contact, null);
  assert.equal(m.energy, null);
  assert.deepEqual([...m.rrIntervals], []);
});

test("Bluetooth: tep ve 2 bajtech", () => {
  // flags bit 0 = 16 bitů; 0x0104 = 260 (jen pro test čtení, ne skutečný tep)
  assert.equal(hr.parseHeartRateMeasurement([0x01, 0x04, 0x01]).bpm, 260);
  assert.equal(hr.parseHeartRateMeasurement(new Uint8Array([0x01, 150, 0])).bpm, 150);
});

test("Bluetooth: kontakt s kůží", () => {
  // bit 2 = senzor kontakt pozná, bit 1 = kontakt je
  assert.equal(hr.parseHeartRateMeasurement([0b110, 80]).contact, true);
  assert.equal(hr.parseHeartRateMeasurement([0b100, 80]).contact, false);
  assert.equal(hr.parseHeartRateMeasurement([0b010, 80]).contact, null);
});

test("Bluetooth: energie a RR intervaly (jako hrudní pás)", () => {
  // flags: 16 = RR, 8 = energie; tep 65; energie 300; RR 1024 (= 1000 ms) a 870 (= 850 ms)
  const flags = 0b11000;
  const m = hr.parseHeartRateMeasurement([flags, 65, 0x2c, 0x01, 0x00, 0x04, 0x66, 0x03]);
  assert.equal(m.bpm, 65);
  assert.equal(m.energy, 300);
  assert.deepEqual([...m.rrIntervals], [1000, 850]);
});

test("Bluetooth: příliš krátká zpráva je chyba", () => {
  assert.throws(() => hr.parseHeartRateMeasurement([0x00]));
});

test("Bluetooth: příznaky jako bity a jejich význam", () => {
  assert.equal(hr.toBits(22), "00010110");
  assert.equal(hr.toBits(0), "00000000");
  const flags = hr.describeFlags(0b10110); // kontakt umí + je, RR intervaly
  assert.deepEqual(
    [...flags.map((f) => f.on)],
    [false, true, true, false, true]
  );
  assert.equal(flags[0].text, "tep je v 1 bajtu");
});

test("Bluetooth: popisky bajtů zprávy", () => {
  assert.deepEqual([...hr.labelBytes([0, 72])], ["příznaky", "tep"]);
  assert.deepEqual([...hr.labelBytes([0b10000, 65, 0, 4])], ["příznaky", "tep", "RR 1 (dolní)", "RR 1 (horní)"]);
  assert.deepEqual(
    [...hr.labelBytes([0b01001, 1, 1, 44, 1])],
    ["příznaky", "tep (dolní)", "tep (horní)", "energie (dolní)", "energie (horní)"]
  );
});

// ---------- Maximální tep a zóny ----------

test("maximální tep podle věku", () => {
  assert.equal(hr.estimateMaxHeartRate(14), 198); // 208 − 9,8
  assert.equal(hr.estimateMaxHeartRate(40), 180); // 208 − 28
  assert.equal(hr.estimateMaxHeartRateClassic(14), 206);
});

test("kontrola věku", () => {
  assert.equal(hr.validateAge("14").value, 14);
  assert.equal(hr.validateAge(" 40 ").value, 40);
  assert.ok(hr.validateAge("").error);
  assert.ok(hr.validateAge("abc").error);
  assert.ok(hr.validateAge("14,5").error);
  assert.ok(hr.validateAge("5").error);
  assert.ok(hr.validateAge("150").error);
});

test("hranice zón navazují a jdou od 50 do 100 % maxima", () => {
  const zones = hr.getZoneBounds(200);
  assert.equal(zones.length, 5);
  assert.equal(zones[0].min, 100);
  assert.equal(zones[4].max, 200);
  for (let i = 1; i < zones.length; i++) {
    assert.equal(zones[i].min, zones[i - 1].max, "zóny na sebe navazují");
  }
});

test("ve které zóně je tep", () => {
  const max = 200;
  assert.equal(hr.getZone(90, max), null); // 45 % = odpočinek
  assert.equal(hr.getZone(100, max).id, 1); // přesně 50 %
  assert.equal(hr.getZone(139, max).id, 2);
  assert.equal(hr.getZone(140, max).id, 3); // přesně 70 % už patří do zóny 3
  assert.equal(hr.getZone(170, max).id, 4);
  assert.equal(hr.getZone(195, max).id, 5);
  assert.equal(hr.getZone(215, max).id, 5); // nad maximem pořád zóna 5
  assert.equal(hr.getPercentOfMax(150, 200), 75);
});

// ---------- Statistiky ----------

test("statistika měření: nejnižší, nejvyšší a průměr vážený časem", () => {
  // 60 tepů 10 s, pak 120 tepů 30 s → průměr (60×10 + 120×30) / 40 = 105
  const samples = [
    { t: 0, bpm: 60 },
    { t: 10, bpm: 120 },
    { t: 40, bpm: 130 },
  ];
  const stats = hr.getStats(samples);
  assert.equal(stats.min, 60);
  assert.equal(stats.max, 130);
  assert.equal(stats.avg, 105);
  assert.equal(stats.duration, 40);
  assert.equal(hr.getStats([]), null);
  assert.equal(hr.getStats([{ t: 5, bpm: 70 }]).avg, 70);
});

test("čas v zónách dá dohromady celou délku měření", () => {
  const samples = [
    { t: 0, bpm: 80 }, // max 200 → 40 % = odpočinek
    { t: 20, bpm: 130 }, // 65 % = zóna 2
    { t: 50, bpm: 185 }, // 92,5 % = zóna 5
    { t: 60, bpm: 185 },
  ];
  const time = hr.getTimeInZones(samples, 200);
  assert.equal(time[0], 20);
  assert.equal(time[2], 30);
  assert.equal(time[5], 10);
  const total = Object.values(time).reduce((a, b) => a + b, 0);
  assert.equal(total, 60);
});

test("CSV pro Excel: středník a desetinná čárka", () => {
  const csv = hr.toCsv([
    { t: 0, bpm: 70 },
    { t: 1.5, bpm: 72 },
  ]);
  assert.equal(csv, "cas_s;tep\n0,0;70\n1,5;72\n");
});

// ---------- Ťukání ----------

test("medián", () => {
  assert.equal(hr.median([3, 1, 2]), 2);
  assert.equal(hr.median([4, 1, 3, 2]), 2.5);
  assert.equal(hr.median([]), null);
});

test("tep z ťukání: pravidelně každých 0,8 s = 75 tepů", () => {
  const taps = [0, 0.8, 1.6, 2.4, 3.2, 4.0];
  assert.equal(hr.bpmFromTaps(taps), 75);
});

test("tep z ťukání: jedno vynechané ťuknutí výsledek nerozhodí", () => {
  // každou 1 s, ale mezi 3 a 5 jedno ťuknutí chybí
  const taps = [0, 1, 2, 3, 5, 6, 7];
  assert.equal(hr.bpmFromTaps(taps), 60);
});

test("tep z ťukání: málo ťuknutí = zatím žádný výsledek", () => {
  assert.equal(hr.bpmFromTaps([0, 1, 2]), null);
});

// ---------- Kamera ----------

/**
 * Vyrobí "falešný" signál z kamery: puls jako vlna s danou frekvencí,
 * k tomu pomalý posun jasu (prst se hýbe) a náhodný šum.
 * fps = kolik snímků za sekundu kamera dává (s malým kolísáním).
 */
function fakeCamera({ bpm, seconds = 10, fps = 30, noise = 0.3, drift = 5, seed = 1 }) {
  let value = seed;
  const random = () => {
    value = (value * 9301 + 49297) % 233280;
    return value / 233280;
  };
  const samples = [];
  let t = 0;
  while (t < seconds) {
    const beat = Math.sin(2 * Math.PI * (bpm / 60) * t);
    // Krev v prstu pohltí světlo, takže při úderu je obraz TMAVŠÍ (proto minus).
    const brightness = 150 - 2 * beat + drift * (t / seconds) + noise * (random() - 0.5);
    samples.push({ t, value: brightness });
    t += (1 / fps) * (0.9 + 0.2 * random()); // snímky nejsou úplně pravidelné
  }
  return samples;
}

test("převzorkování: pravidelné kroky a hodnoty na přímce", () => {
  const even = hr.resample(
    [
      { t: 0, value: 0 },
      { t: 1, value: 10 },
    ],
    4
  );
  assert.deepEqual([...even], [0, 2.5, 5, 7.5, 10]);
});

for (const bpm of [55, 72, 100, 150]) {
  test(`kamera: z falešného pulsu ${bpm} tepů spočítáme ${bpm} ± 3`, () => {
    const result = hr.estimateBpmFromPpg(fakeCamera({ bpm }));
    assert.ok(result.bpm !== null, "nějaký výsledek");
    assert.ok(Math.abs(result.bpm - bpm) <= 3, `vyšlo ${result.bpm}`);
    assert.ok(result.quality > 0.5, `kvalita ${result.quality}`);
  });
}

test("kamera: krátký záznam (pod 4 s) ještě nestačí", () => {
  assert.equal(hr.estimateBpmFromPpg(fakeCamera({ bpm: 70, seconds: 3 })).bpm, null);
});

test("kamera: rovný signál bez pulsu nedá žádný tep", () => {
  const flat = [];
  for (let t = 0; t < 10; t += 1 / 30) flat.push({ t, value: 120 });
  assert.equal(hr.estimateBpmFromPpg(flat).bpm, null);
});

test("kamera: prst na objektivu je hlavně červený", () => {
  assert.equal(hr.isFingerOnCamera(200, 40, 30), true);
  assert.equal(hr.isFingerOnCamera(120, 110, 100), false); // běžná místnost
  assert.equal(hr.isFingerOnCamera(20, 5, 5), false); // tma
});

test("délka jako m:ss", () => {
  assert.equal(hr.formatDuration(0), "0:00");
  assert.equal(hr.formatDuration(75), "1:15");
  assert.equal(hr.formatDuration(600.7), "10:00");
});
