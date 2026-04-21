import { chromium } from "playwright";

const years = [2024, 2025, 2026];
const appTypes = [1, 2, 3, 4];
const ratedStates = [false, true];

function buildUrl(year, appType, isRated) {
  return `https://adm-api.sport.uz/gto/JTDTestResult/GetList?applicantid=0&jtdtestdirectionid=0&jtdtestagecategoryid=0&jtdtestcategorytypeid=1&jtdtestcriterialevelid=0&statusid=0&organizationid=0&jtdoblastid=0&jtdregionid=0&Search=&SortColumn=&OrderType=asc&PageNumber=1&PageLimit=20&israted=${isRated}&isschool=true&docyear=${year}&applicationjtdtesttypeid=${appType}&fromdate=01.01.${year}&todate=31.12.${year}`;
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: "artifacts/storage-state.json" });
  const page = await context.newPage();
  await page.goto("https://adm.sport.uz/jtdtests/JTDTestResult", { waitUntil: "networkidle" });

  const results = [];

  for (const year of years) {
    for (const appType of appTypes) {
      for (const isRated of ratedStates) {
        const data = await page.evaluate(async (url) => {
          const response = await fetch(url, { credentials: "include" });
          const body = await response.json();
          return { status: response.status, body };
        }, buildUrl(year, appType, isRated));

        const total = data.body?.data?.total ?? null;
        const rows = (data.body?.data?.rows || []).length;
        if (data.status !== 200 || total || rows) {
          results.push({ year, appType, isRated, status: data.status, total, rows });
        }
      }
    }
  }

  console.log(JSON.stringify(results, null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
