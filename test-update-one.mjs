import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

const applicationId = "251d23b2-8c08-4efb-bba1-aeb6698eacab";
const outFile = path.resolve("artifacts", "test-update-one.json");
const defaultHeight = 145;
const defaultWeight = 40;

function candidates(unitId) {
  if (unitId === 8) {
    return Array.from({ length: 151 }, (_, i) => i);
  }
  if (unitId === 4) {
    return Array.from({ length: 391 }, (_, i) => Number(((i + 10) / 10).toFixed(1)));
  }
  return [];
}

function bestRow(rows, unitId) {
  const positive = rows.filter((row) => Number(row.jtdtestcriteriaball) > 0);
  if (!positive.length) return null;
  positive.sort((a, b) => {
    const ballDiff = Number(b.jtdtestcriteriaball) - Number(a.jtdtestcriteriaball);
    if (ballDiff !== 0) return ballDiff;
    if (unitId === 4) return Number(a.inputScore) - Number(b.inputScore);
    return Number(b.inputScore) - Number(a.inputScore);
  });
  return positive[0];
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: "artifacts/storage-state.json" });
  const page = await context.newPage();
  await page.goto("https://adm.sport.uz/jtdtests/JTDTestResult", { waitUntil: "networkidle" });

  const detail = await page.evaluate(async ({ applicationId }) => {
    const response = await fetch(
      `https://adm-api.sport.uz/gto/JTDTestResult/Get?id=0&applicationid=${applicationId}`,
      { credentials: "include" },
    );
    return response.json();
  }, { applicationId });

  detail.height = defaultHeight;
  detail.weight = defaultWeight;

  for (const row of detail.Tables) {
    const scans = [];
    for (const score of candidates(row.unitofmeasureid)) {
      const result = await page.evaluate(async ({ applicationId, typeId, score }) => {
        const response = await fetch(
          `https://adm-api.sport.uz/gto/JTDTestResult/GetJTDTestResultCriteriaLevel?applicationId=${applicationId}&jtdtestcriteriatypeid=${typeId}&score=${score}`,
          { credentials: "include" },
        );
        return response.json();
      }, { applicationId, typeId: row.jtdtestcriteriatypeid, score });

      scans.push({ inputScore: score, ...result });
    }

    const best = bestRow(scans, row.unitofmeasureid);
    if (!best) {
      throw new Error(`No positive score found for criterion ${row.jtdtestcriteriatypeid}`);
    }

    row.score = best.inputScore;
    row.jtdtestcriterialevelid = best.jtdtestcriterialevelid;
    row.jtdtestcriterialevelname = best.jtdtestcriterialevelname;
    row.fromscore = best.fromscore;
    row.toscore = best.toscore;
    row.jtdtestcriteriaball = best.jtdtestcriteriaball;
    if (row.Status === 0) {
      row.Status = 2;
    }
  }

  const updateResponse = await page.evaluate(async (payload) => {
    const response = await fetch("https://adm-api.sport.uz/gto/JTDTestResult/Update", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });

    let body;
    try {
      body = await response.json();
    } catch {
      body = await response.text();
    }

    return { status: response.status, ok: response.ok, body };
  }, detail);

  const verify = await page.evaluate(async ({ applicationId }) => {
    const response = await fetch(
      `https://adm-api.sport.uz/gto/JTDTestResult/Get?id=0&applicationid=${applicationId}`,
      { credentials: "include" },
    );
    return response.json();
  }, { applicationId });

  const output = { detailSent: detail, updateResponse, verify };
  await fs.writeFile(outFile, JSON.stringify(output, null, 2), "utf8");
  console.log(JSON.stringify(output, null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
