import { chromium } from "playwright";

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: "artifacts/storage-state.json" });
  const page = await context.newPage();
  await page.goto("https://adm.sport.uz/jtdtests/JTDTestResult", { waitUntil: "networkidle" });

  const editable = [];

  for (let pageNumber = 1; pageNumber <= 10; pageNumber += 1) {
    const url =
      `https://adm-api.sport.uz/gto/JTDTestResult/GetList?applicantid=0&jtdtestdirectionid=0&jtdtestagecategoryid=0&jtdtestcategorytypeid=1&jtdtestcriterialevelid=0&statusid=0&organizationid=0&jtdoblastid=0&jtdregionid=0&Search=&SortColumn=&OrderType=asc&PageNumber=${pageNumber}&PageLimit=20&israted=false&isschool=true&docyear=2026&applicationjtdtesttypeid=1&fromdate=01.01.2026&todate=31.12.2026`;

    const body = await page.evaluate(async (u) => {
      const response = await fetch(u, { credentials: "include" });
      return response.json();
    }, url);

    for (const row of body.data.rows || []) {
      if (row.id) {
        editable.push({
          id: row.id,
          applicationid: row.applicationid,
          applicantname: row.applicantname,
          statusid: row.statusid,
          statusname: row.statusname,
          jtdtestball: row.jtdtestball,
          height: row.height,
          weight: row.weight,
        });
      }
    }

    if (editable.length >= 20) break;
  }

  console.log(JSON.stringify(editable, null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
