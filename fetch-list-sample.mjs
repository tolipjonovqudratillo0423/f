import { chromium } from "playwright";
import fs from "node:fs/promises";
import path from "node:path";

const OUT_FILE = path.resolve("artifacts", "list-sample.json");
const URL =
  "https://adm-api.sport.uz/gto/JTDTestResult/GetList?applicantid=0&jtdtestdirectionid=0&jtdtestagecategoryid=0&jtdtestcategorytypeid=1&jtdtestcriterialevelid=0&statusid=0&organizationid=0&jtdoblastid=0&jtdregionid=0&Search=&SortColumn=&OrderType=asc&PageNumber=1&PageLimit=20&israted=false&isschool=true&docyear=2026&applicationjtdtesttypeid=1&fromdate=01.01.2026&todate=31.12.2026";

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: "artifacts/storage-state.json" });
  const page = await context.newPage();
  await page.goto("https://adm.sport.uz/jtdtests/JTDTestResult", { waitUntil: "networkidle" });
  const body = await page.evaluate(async (url) => {
    const response = await fetch(url, { credentials: "include" });
    return response.json();
  }, URL);

  await fs.writeFile(OUT_FILE, JSON.stringify(body, null, 2), "utf8");
  console.log(JSON.stringify(body.data.rows.slice(0, 3), null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
