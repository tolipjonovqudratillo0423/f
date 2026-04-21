import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

const id = 497818496;
const applicationId = "2714ca9f-f848-405d-834f-c4cb0fa479c5";
const outFile = path.resolve("artifacts", "test-update-existing.json");

function candidates(unitId) {
  if (unitId === 8) return Array.from({ length: 151 }, (_, i) => i);
  if (unitId === 4) return Array.from({ length: 391 }, (_, i) => Number(((i + 10) / 10).toFixed(1)));
  return [];
}

function pickBest(rows, unitId) {
  const positive = rows.filter((row) => Number(row.jtdtestcriteriaball) > 0);
  positive.sort((a, b) => {
    const ballDiff = Number(b.jtdtestcriteriaball) - Number(a.jtdtestcriteriaball);
    if (ballDiff !== 0) return ballDiff;
    return unitId === 4
      ? Number(a.inputScore) - Number(b.inputScore)
      : Number(b.inputScore) - Number(a.inputScore);
  });
  return positive[0];
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: "artifacts/storage-state.json" });
  const page = await context.newPage();
  await page.goto("https://adm.sport.uz/jtdtests/JTDTestResult", { waitUntil: "networkidle" });

  const detail = await page.evaluate(async ({ id, applicationId }) => {
    const response = await fetch(
      `https://adm-api.sport.uz/gto/JTDTestResult/Get?id=${id}&applicationid=${applicationId}`,
      { credentials: "include" },
    );
    return response.json();
  }, { id, applicationId });

  for (const row of detail.Tables) {
    const rows = [];
    for (const score of candidates(row.unitofmeasureid)) {
      const result = await page.evaluate(async ({ applicationId, typeId, score }) => {
        const response = await fetch(
          `https://adm-api.sport.uz/gto/JTDTestResult/GetJTDTestResultCriteriaLevel?applicationId=${applicationId}&jtdtestcriteriatypeid=${typeId}&score=${score}`,
          { credentials: "include" },
        );
        return response.json();
      }, { applicationId, typeId: row.jtdtestcriteriatypeid, score });
      rows.push({ inputScore: score, ...result });
    }

    const best = pickBest(rows, row.unitofmeasureid);
    row.score = best.inputScore;
    row.jtdtestcriterialevelid = best.jtdtestcriterialevelid;
    row.jtdtestcriterialevelname = best.jtdtestcriterialevelname;
    row.fromscore = best.fromscore;
    row.toscore = best.toscore;
    row.jtdtestcriteriaball = best.jtdtestcriteriaball;
  }

  const updateResponse = await page.evaluate(async (payload) => {
    const response = await fetch("https://adm-api.sport.uz/gto/JTDTestResult/Update", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    return { status: response.status, body: await response.json() };
  }, detail);

  const verify = await page.evaluate(async ({ id, applicationId }) => {
    const response = await fetch(
      `https://adm-api.sport.uz/gto/JTDTestResult/Get?id=${id}&applicationid=${applicationId}`,
      { credentials: "include" },
    );
    return response.json();
  }, { id, applicationId });

  const out = { sent: detail, updateResponse, verify };
  await fs.writeFile(outFile, JSON.stringify(out, null, 2), "utf8");
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
