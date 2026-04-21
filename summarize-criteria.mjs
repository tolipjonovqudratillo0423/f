import fs from "node:fs/promises";

function groupRanges(rows) {
  const positive = rows
    .filter((row) => Number(row.ball) > 0)
    .sort((a, b) => Number(a.score) - Number(b.score));

  if (!positive.length) return [];

  const groups = [];
  let current = [positive[0]];

  for (let i = 1; i < positive.length; i += 1) {
    const prev = positive[i - 1];
    const row = positive[i];
    const step = Number.isInteger(prev.score) && Number.isInteger(row.score) ? 1 : 0.1;
    const contiguous = Math.abs(Number(row.score) - Number(prev.score) - step) < 0.0001;
    if (row.ball === prev.ball && row.from === prev.from && row.to === prev.to && contiguous) {
      current.push(row);
    } else {
      groups.push(current);
      current = [row];
    }
  }
  groups.push(current);

  return groups.map((group) => ({
    enteredFrom: group[0].score,
    enteredTo: group[group.length - 1].score,
    normFrom: group[0].from,
    normTo: group[0].to,
    ball: group[0].ball,
  }));
}

async function main() {
  const raw = JSON.parse(await fs.readFile("artifacts/criteria-scan.json", "utf8"));
  const summary = {};

  for (const [name, rows] of Object.entries(raw)) {
    const ranges = groupRanges(rows);
    const best = ranges.reduce((acc, item) => (!acc || item.ball > acc.ball ? item : acc), null);
    summary[name] = { best, ranges };
  }

  console.log(JSON.stringify(summary, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
