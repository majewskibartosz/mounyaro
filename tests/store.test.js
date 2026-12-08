"use strict";
var test = require("node:test");
var assert = require("node:assert");
var harness = require("./extract.js");

var KEY = "mounjaro.v1";

test("migration: pre-sandbagging data loads unchanged, setting defaults to false", function () {
  var old = {
    schemaVersion: 1,
    settings: { lang: "en", currency: "EUR", showDoseWeeks: false },
    injLog: [
      { id: "a", date: "2026-08-01", substance: "trt", dose: 25, unit: "mg", site: "belly_ul" },
      { id: "b", date: "2026-08-04", substance: "mounjaro", dose: 5, unit: "mg", site: null }
    ]
  };
  var ls = harness.fakeLocalStorage();
  ls.setItem(KEY, JSON.stringify(old));
  var STORE = harness.loadStore(ls);
  STORE.load();
  assert.strictEqual(STORE.state.settings.sandbagging, false);
  // old values survive the merge
  assert.strictEqual(STORE.state.settings.lang, "en");
  assert.strictEqual(STORE.state.settings.currency, "EUR");
  assert.strictEqual(STORE.state.settings.showDoseWeeks, false);
  // entries untouched: no sandbag key invented on old data
  assert.strictEqual(STORE.state.injLog.length, 2);
  assert.ok(!("sandbag" in STORE.state.injLog[0]));
});

test("fresh state: sandbagging defaults to false", function () {
  var STORE = harness.loadStore();
  STORE.load();
  assert.strictEqual(STORE.state.settings.sandbagging, false);
  assert.strictEqual(STORE.state.injLog.length, 0);
});

test("round-trip: sandbag flag and setting survive load -> save", function () {
  var data = {
    schemaVersion: 1,
    settings: { sandbagging: true },
    injLog: [{ id: "c", date: "2026-08-06", substance: "trt", dose: 50, unit: "mg", site: "belly_lr", sandbag: true }]
  };
  var ls = harness.fakeLocalStorage();
  ls.setItem(KEY, JSON.stringify(data));
  var STORE = harness.loadStore(ls);
  STORE.load();
  assert.strictEqual(STORE.state.settings.sandbagging, true);
  assert.strictEqual(STORE.state.injLog[0].sandbag, true);
  STORE.save();
  var persisted = JSON.parse(ls.getItem(KEY));
  assert.strictEqual(persisted.settings.sandbagging, true);
  assert.strictEqual(persisted.injLog[0].sandbag, true);
});

test("migration: a backup without condition episodes gains an empty list", function () {
  var old = {
    schemaVersion: 1,
    settings: { lang: "pl" },
    journal: [{ id: "j1", ts: "2026-08-17T04:45:00.000Z", text: "note" }]
  };
  var ls = harness.fakeLocalStorage();
  ls.setItem(KEY, JSON.stringify(old));
  var STORE = harness.loadStore(ls);
  STORE.load();
  assert.deepStrictEqual(Array.from(STORE.state.conditions), []);
  assert.strictEqual(STORE.state.journal.length, 1);
});

test("condition episodes survive a load/save round-trip, open one included", function () {
  var eps = [
    { id: "e1", type: "illness", start: "2026-07-01", end: "2026-07-06", label: "angina", severity: 3, symptoms: [] },
    { id: "e2", type: "chronic", start: "2026-08-17", end: null, label: "łokieć tenisisty", severity: 1, symptoms: [] }
  ];
  var ls = harness.fakeLocalStorage();
  ls.setItem(KEY, JSON.stringify({ schemaVersion: 1, conditions: eps }));
  var STORE = harness.loadStore(ls);
  STORE.load();
  STORE.save();
  var out = JSON.parse(ls.getItem(KEY));
  // Since mj-v186 a load also hands every condition an icon and a colour slot,
  // so the round-trip adds those two fields on top of what went in -- everything
  // else has to come back byte for byte.
  out.conditions.forEach(function (c, i) {
    assert.ok(c.icon, "condition " + i + " got an icon");
    assert.ok(c.tone, "condition " + i + " got a colour slot");
    var bare = Object.assign({}, c);
    delete bare.icon; delete bare.tone;
    assert.deepStrictEqual(bare, eps[i]);
  });
  assert.notStrictEqual(out.conditions[0].tone, out.conditions[1].tone,
    "two conditions never share a colour");
});

test("a condition that already has an icon and a colour keeps them", function () {
  var eps = [
    { id: "e1", type: "chronic", start: "2026-07-01", end: null, label: "plecy", symptoms: [], icon: "🦴", tone: "p5" },
    { id: "e2", type: "chronic", start: "2026-07-02", end: null, label: "jelita", symptoms: [] }
  ];
  var ls = harness.fakeLocalStorage();
  ls.setItem(KEY, JSON.stringify({ schemaVersion: 1, conditions: eps }));
  var STORE = harness.loadStore(ls);
  STORE.load();
  var out = Array.from(STORE.state.conditions);
  assert.strictEqual(out[0].icon, "🦴");
  assert.strictEqual(out[0].tone, "p5");
  assert.notStrictEqual(out[1].tone, "p5", "the free slot is picked around the taken one");
});

test("migration: a legacy illness backup becomes typed conditions, and old key is dropped", function () {
  var eps = [
    { id: "e1", start: "2026-07-01", end: "2026-07-06", label: "angina", severity: 3 },
    { id: "e2", start: "2026-08-17", end: null, label: "", severity: 1 }
  ];
  var ls = harness.fakeLocalStorage();
  ls.setItem(KEY, JSON.stringify({ schemaVersion: 1, illness: eps }));
  var STORE = harness.loadStore(ls);
  STORE.load();
  var out = Array.from(STORE.state.conditions);
  assert.strictEqual(out.length, 2);
  out.forEach(function (c) { assert.strictEqual(c.type, "illness"); assert.deepStrictEqual(Array.from(c.symptoms), []); });
  assert.strictEqual(out[0].id, "e1");
  assert.strictEqual(out[0].label, "angina");
  assert.strictEqual(STORE.state.illness, undefined);
  STORE.save();
  var saved = JSON.parse(ls.getItem(KEY));
  assert.strictEqual(saved.illness, undefined);
});

test("migration: legacy illness is ignored once conditions already has entries", function () {
  var ls = harness.fakeLocalStorage();
  ls.setItem(KEY, JSON.stringify({
    schemaVersion: 1,
    illness: [{ id: "old", start: "2026-01-01", end: null, label: "", severity: null }],
    conditions: [{ id: "new", type: "chronic", start: "2026-08-01", end: null, label: "kolano", severity: null, symptoms: [] }]
  }));
  var STORE = harness.loadStore(ls);
  STORE.load();
  var out = Array.from(STORE.state.conditions);
  assert.strictEqual(out.length, 1);
  assert.strictEqual(out[0].id, "new");
});

// ---- peptides: one record per blend ----

function pepRow(id, date, name, dose) {
  var e = { id: id, ts: date + "T09:00:00.000Z", date: date, substance: "peptide", dose: dose, unit: "j" };
  if (name) e.name = name;
  return e;
}

test("migration: a backup without a peptide list gains an empty one", function () {
  var ls = harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify({ schemaVersion: 1, weightLog: [] }) });
  var STORE = harness.loadStore(ls);
  STORE.load();
  assert.deepStrictEqual(Array.from(STORE.state.inj.peptides), []);
});

test("migration: the legacy single-peptide config becomes one peptide, its rows untouched", function () {
  var old = {
    schemaVersion: 1,
    inj: { peptide: { unit: "j", cycleDays: 56, cycleStart: "2026-07-01", name: "KLOW" } },
    injLog: [pepRow("a", "2026-08-01", null, 10), pepRow("b", "2026-08-02", null, 10)]
  };
  var STORE = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(old) }));
  STORE.load();
  var peps = Array.from(STORE.state.inj.peptides);
  assert.strictEqual(peps.length, 1);
  assert.strictEqual(peps[0].id, "peptide");          // so existing rows need no rewrite
  assert.strictEqual(peps[0].name, "KLOW");
  assert.strictEqual(peps[0].cycleDays, 56);
  assert.strictEqual(peps[0].cycleStart, "2026-07-01");
  assert.strictEqual(STORE.state.injLog[0].substance, "peptide");
});

test("migration: each distinct blend name becomes its own peptide and its rows are re-stamped", function () {
  var old = {
    schemaVersion: 1,
    inj: { peptide: { unit: "j", cycleDays: null, cycleStart: null, name: "" } },
    injLog: [
      pepRow("a", "2026-08-01", "BPC-157", 250),
      pepRow("b", "2026-08-02", "TB-500", 2),
      pepRow("c", "2026-08-03", "BPC-157", 250)
    ]
  };
  var STORE = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(old) }));
  STORE.load();
  var peps = Array.from(STORE.state.inj.peptides);
  var names = peps.map(function (p) { return p.name; }).sort();
  assert.deepStrictEqual(names, ["BPC-157", "TB-500"]);
  // every row now points at a peptide, and the two BPC rows share one
  var log = Array.from(STORE.state.injLog);
  assert.strictEqual(log[0].substance, log[2].substance);
  assert.notStrictEqual(log[0].substance, log[1].substance);
  assert.strictEqual(log.filter(function (e) { return e.substance === "peptide"; }).length, 0);
  // colours are distinct so the cards can be told apart
  assert.notStrictEqual(peps[0].color, peps[1].color);
});

test("migration: named and unnamed rows coexist — unnamed stay on the legacy id", function () {
  var old = {
    schemaVersion: 1,
    inj: { peptide: { unit: "j", cycleDays: null, cycleStart: null, name: "" } },
    injLog: [pepRow("a", "2026-08-01", "BPC-157", 250), pepRow("b", "2026-08-02", null, 10)]
  };
  var STORE = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(old) }));
  STORE.load();
  var peps = Array.from(STORE.state.inj.peptides);
  assert.strictEqual(peps.length, 2);
  assert.strictEqual(peps[0].id, "peptide");
  var log = Array.from(STORE.state.injLog);
  assert.strictEqual(log[1].substance, "peptide");     // the unnamed row never moved
  assert.notStrictEqual(log[0].substance, "peptide");
});

test("dates filed a day early are repaired from the shot's own timestamp", function () {
  // What the old save wrote for a shot taken at 00:29: the ts is right, the
  // date is the UTC slice of it, which east of Greenwich is the day before.
  var when = new Date(2026, 8, 24, 0, 29, 0);
  var saved = {
    schemaVersion: 1,
    inj: { peptides: [] },
    injLog: [
      { id: "a", ts: when.toISOString(), date: when.toISOString().slice(0, 10), substance: "x", dose: 1.5 },
      { id: "b", ts: new Date(2026, 8, 22, 23, 56, 0).toISOString(), date: "2026-09-22", substance: "x", dose: 1.5 },
      { id: "c", date: "2026-09-20", substance: "x", dose: 1.5 }]   // legacy row, no ts
  };
  var STORE = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(saved) }));
  STORE.load();
  var log = Array.from(STORE.state.injLog);
  assert.strictEqual(log[0].date, "2026-09-24", "recomputed from its own ts");
  assert.strictEqual(log[1].date, "2026-09-22", "one that was already right is left alone");
  assert.strictEqual(log[2].date, "2026-09-20", "and one with no ts has nothing to recompute from");
  // idempotent: loading what was just saved changes nothing further
  var again = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(STORE.state) }));
  again.load();
  assert.deepStrictEqual(Array.from(again.state.injLog).map(function (e) { return e.date; }),
                         ["2026-09-24", "2026-09-22", "2026-09-20"]);
});

test("vialTrack: switched off it survives, left alone it never appears", function () {
  var saved = {
    schemaVersion: 1,
    inj: { peptides: [
      { id: "p1", name: "KPV", unit: "mcg", intervalDays: 1, vialTrack: false, vials: [] },
      { id: "p2", name: "Selank", unit: "mcg", intervalDays: 1, vials: [] }] },
    injLog: []
  };
  var STORE = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(saved) }));
  STORE.load();
  var peps = Array.from(STORE.state.inj.peptides);
  assert.strictEqual(peps[0].vialTrack, false, "the compound that was switched off stays off");
  // only the deviation is stored: a compound nobody touched must not grow the
  // field, or every old record would quietly gain one on the next save
  assert.ok(!("vialTrack" in peps[1]), "and the other one has no such field at all");
});

test("migration: runs once — a second load does not duplicate peptides", function () {
  var ls = harness.fakeLocalStorage({
    "mounjaro.v1": JSON.stringify({
      schemaVersion: 1,
      inj: { peptide: { unit: "j", cycleDays: null, cycleStart: null, name: "KLOW" } },
      injLog: [pepRow("a", "2026-08-01", null, 10)]
    })
  });
  var STORE = harness.loadStore(ls);
  STORE.load();
  STORE.save();
  var STORE2 = harness.loadStore(ls);
  STORE2.load();
  assert.strictEqual(Array.from(STORE2.state.inj.peptides).length, 1);
  assert.strictEqual(STORE2.state.inj.peptides[0].name, "KLOW");
});

// ---- Mounjaro as the Tirzepatyd peptide card ----

function mjRow(id, date) {
  return { id: id, ts: date + "T08:00:00.000Z", date: date, substance: "mounjaro",
           dose: 5, unit: "mg", pos: { x: 3, y: -2 }, site: "belly_ur" };
}

test("tirzepatyd: Mounjaro history gains a card without touching a single row", function () {
  var old = { schemaVersion: 1, calc: { intervalDays: 3.5 },
              jab: { history: ["2026-08-18", "2026-08-21"] },
              injLog: [mjRow("a", "2026-08-18"), mjRow("b", "2026-08-21")] };
  var STORE = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(old) }));
  STORE.load();
  var peps = Array.from(STORE.state.inj.peptides);
  assert.strictEqual(peps.length, 1);
  assert.strictEqual(peps[0].id, "mounjaro");          // same id => same rows, no copies
  assert.strictEqual(peps[0].name, "Tirzepatyd");
  assert.strictEqual(peps[0].color, "#0ea5a4");
  assert.strictEqual(peps[0].unit, "mg");
  // the injections themselves are untouched — spots included
  var log = Array.from(STORE.state.injLog);
  assert.strictEqual(log.length, 2);
  log.forEach(function (e) { assert.strictEqual(e.substance, "mounjaro"); });
  assert.deepStrictEqual(Object.assign({}, log[0].pos), { x: 3, y: -2 });
});

test("tirzepatyd: a card also appears for legacy jab.history with no injLog rows", function () {
  var old = { schemaVersion: 1, jab: { history: ["2026-07-01"] }, injLog: [] };
  var STORE = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(old) }));
  STORE.load();
  assert.strictEqual(Array.from(STORE.state.inj.peptides)[0].id, "mounjaro");
});

test("tirzepatyd: no card for a backup that never used Mounjaro", function () {
  var old = { schemaVersion: 1, injLog: [{ id: "t", date: "2026-08-01", substance: "trt", dose: 25, unit: "mg" }] };
  var STORE = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(old) }));
  STORE.load();
  assert.deepStrictEqual(Array.from(STORE.state.inj.peptides), []);
});

test("tirzepatyd: the card is added once and never duplicated", function () {
  var ls = harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify({
    schemaVersion: 1, jab: { history: [] }, injLog: [mjRow("a", "2026-08-18")] }) });
  var S1 = harness.loadStore(ls); S1.load();
  S1.state.inj.peptides[0].name = "Tirzepatyd (mój)";   // a rename must survive
  S1.save();
  var S2 = harness.loadStore(ls); S2.load();
  var peps = Array.from(S2.state.inj.peptides);
  assert.strictEqual(peps.length, 1);
  assert.strictEqual(peps[0].name, "Tirzepatyd (mój)");
});

test("tirzepatyd: the card sits alongside peptides the user already had", function () {
  var old = { schemaVersion: 2,
    inj: { peptides: [{ id: "pep1", name: "BPC-157", color: "#38bdf8", unit: "mcg",
                        intervalDays: 1, cycleDays: null, cycleStart: null, archived: false }] },
    injLog: [mjRow("a", "2026-08-18")] };
  var STORE = harness.loadStore(harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify(old) }));
  STORE.load();
  var ids = Array.from(STORE.state.inj.peptides).map(function (p) { return p.id; });
  assert.deepStrictEqual(ids, ["pep1", "mounjaro"]);
});

test("settings: the Mounjaro tab defaults to on and survives a round-trip", function () {
  var ls = harness.fakeLocalStorage({ "mounjaro.v1": JSON.stringify({ schemaVersion: 1, injLog: [] }) });
  var S1 = harness.loadStore(ls); S1.load();
  assert.strictEqual(S1.state.settings.showMounjaroTab, true);
  S1.state.settings.showMounjaroTab = false; S1.save();
  var S2 = harness.loadStore(ls); S2.load();
  assert.strictEqual(S2.state.settings.showMounjaroTab, false);
});

function loadWith(obj) {
  var ls = harness.fakeLocalStorage();
  ls.setItem(KEY, JSON.stringify(obj));
  var STORE = harness.loadStore(ls);
  STORE.load();
  return STORE;
}

test("peptide tones: legacy hexes backfill to identity slots, unknown ones do not", function () {
  var STORE = loadWith({ inj: { peptides: [
    { id: "peptide", name: "KLOW", color: "#f59e0b", unit: "j" },
    { id: "mounjaro", name: "Tirzepatyd", color: "#0ea5a4", unit: "mg" },
    { id: "p3", name: "BPC-157", color: "#38BDF8", unit: "mcg" },   // case-insensitive
    { id: "p9", name: "Ręcznie", color: "#123456", unit: "mcg" } ] } });
  var peps = Array.from(STORE.state.inj.peptides);
  assert.strictEqual(peps[0].tone, "p1");
  assert.strictEqual(peps[1].tone, "brand");
  assert.strictEqual(peps[2].tone, "p2");
  assert.strictEqual(peps[3].tone, undefined, "an unrecognised hex is left alone, not guessed");
  // the stored hexes survive untouched, so an export stays readable and a
  // rollback still paints
  assert.strictEqual(peps[0].color, "#f59e0b");
  assert.strictEqual(peps[3].color, "#123456");
});

test("peptide tones: a tone already set is never overwritten", function () {
  var STORE = loadWith({ inj: { peptides: [
    { id: "p1", name: "X", tone: "p7", color: "#f59e0b", unit: "j" } ] } });
  assert.strictEqual(STORE.state.inj.peptides[0].tone, "p7");
});

test("peptide migration hands out a distinct tone per blend", function () {
  var STORE = loadWith({ injLog: [
    { id: "a", date: "2026-08-01", substance: "peptide", name: "KLOW", dose: 25, unit: "j" },
    { id: "b", date: "2026-08-02", substance: "peptide", name: "BPC", dose: 250, unit: "mcg" },
    { id: "c", date: "2026-08-03", substance: "peptide", dose: 1, unit: "j" } ] });
  var tones = Array.from(STORE.state.inj.peptides).map(function (p) { return p.tone; });
  assert.strictEqual(tones.length, 3);
  assert.strictEqual(new Set(tones).size, 3, "two blends must never share an identity slot");
  tones.forEach(function (t) { assert.match(t, /^p[1-8]$/); });
});

test("migration: a backup without weightFrom loads switched off; a set one round-trips", function () {
  var ls = harness.fakeLocalStorage();
  ls.setItem(KEY, JSON.stringify({ schemaVersion: 1, settings: { lang: "pl" }, weightLog: [] }));
  var STORE = harness.loadStore(ls);
  STORE.load();
  assert.strictEqual(STORE.state.settings.weightFrom.on, false);
  assert.strictEqual(STORE.state.settings.weightFrom.date, null);

  var ls2 = harness.fakeLocalStorage();
  ls2.setItem(KEY, JSON.stringify({ schemaVersion: 1,
    settings: { weightFrom: { on: true, date: "2026-11-13" } }, weightLog: [] }));
  var S2 = harness.loadStore(ls2);
  S2.load();
  S2.save();
  var back = JSON.parse(ls2.getItem(KEY));
  assert.strictEqual(back.settings.weightFrom.on, true);
  assert.strictEqual(back.settings.weightFrom.date, "2026-11-13");
});
