import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { classify, parse, stats, filterRows, initial, csv } from "./model.ts";
const data = JSON.parse(
  readFileSync(new URL("../conversation/data.json", import.meta.url)),
);
const rows = parse(data);
const query = (f) => filterRows(rows, { ...initial, ...f });
test("stable keys, dates and ratings", () => {
  assert.equal(rows.length, 36);
  assert.equal(new Set(rows.map((t) => t.day)).size, 14);
  assert.throws(() => parse([data[0], data[0]]));
  assert.throws(() => parse([{ ...data[0], rating: 6 }]));
  assert.throws(() => parse(null));
});
test("Turkish case folding, unknown words and balanced scores", () => {
  assert.equal(classify("HARİKA!").tone, "Olumlu");
  assert.equal(classify("HATA").tone, "Olumsuz");
  assert.equal(classify("test").tone, "Nötr");
  assert.equal(classify("harika hata").tone, "Nötr");
  assert.deepEqual(classify("ÇALIŞMIYOR!").evidence, ["çalışmıyor"]);
});
test("combined search and filters", () => {
  assert.equal(
    query({ query: "İPEK", tone: "Olumsuz", channel: "Canlı sohbet" }).length,
    1,
  );
  assert.equal(
    query({ query: "#1048", status: "Açık" })[0].subject,
    "Çift ödeme",
  );
  assert.equal(query({ period: 7 }).length, 16);
  assert.equal(query({ day: 14 }).length, 3);
  assert.equal(query({ day: 4, period: 7 }).length, 0);
});
test("summary handles empty and filtered datasets", () => {
  assert.equal(stats([]).time, "—");
  assert.equal(stats(rows.slice(0, 2)).rating, "3,5");
  assert.equal(stats(rows).closed, query({ status: "Çözüldü" }).length);
});
test("CSV escapes quotes, formulas and includes all matching rows", () => {
  assert.equal(csv(rows).split("\r\n").length, 37);
  assert.ok(csv([{ ...rows[0], name: '=A"1' }]).includes('\'=A""1'));
});
console.log(stats(rows));
