import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

const applicationId = "251d23b2-8c08-4efb-bba1-aeb6698eacab";
const criteria = [
  { typeId: 152, unitId: 8, name: "situps30" },
  { typeId: 151, unitId: 8, name: "line_jumps" },
  { typeId: 149, unitId: 4, name: "slalom_10m" },
  { typeId: 150, unitId: 4, name: "classic_3m" },
  { typeId: 60, unitId: 4, name: "shuttle_3x10" },
];

function candidates(unitId) {
  const list = [];
  if (unitId === 8) {
    for (let i = 0; i <= 150; i += 1) list.push(i);
  } else if (unitId === 4) {
    for (let i = 10; i <= 400; i += 1) list.push(Number((i / 10).toFixed(1)));
  }
  return list;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: "artifacts/storage-state.json" });
  const page = await context.newPage();
  await page.goto("https://adm.sport.uz/jtdtests/JTDTestResult", { waitUntil: "networkidle" });

  const results = {};

  for (const criterion of criteria) {
    const rows = [];
    for (const score of candidates(criterion.unitId)) {
      const data = await page.evaluate(async ({ applicationId, typeId, score }) => {
        const response = await fetch(
          `https://adm-api.sport.uz/gto/JTDTestResult/GetJTDTestResultCriteriaLevel?applicationId=${applicationId}&jtdtestcriteriatypeid=${typeId}&score=${score}`,
          { credentials: "include" },
        );
        return { status: response.status, body: await response.json() };
      }, { applicationId, typeId: criterion.typeId, score });

      const body = data.body || {};
      if (body.jtdtestcriteriaball != null || body.fromscore != null || body.toscore != null) {
        rows.push({
          score,
          ball: body.jtdtestcriteriaball,
          from: body.fromscore,
          to: body.toscore,
          levelId: body.jtdtestcriterialevelid,
          levelName: body.jtdtestcriterialevelname,
        });
      }
    }
    results[criterion.name] = rows;
  }

  const out = path.resolve("artifacts", "criteria-scan.json");
  await fs.writeFile(out, JSON.stringify(results, null, 2), "utf8");
  console.log(JSON.stringify(results, null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
