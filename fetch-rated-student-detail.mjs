import { chromium } from "playwright";

const id = 497785346;
const applicationId = "230132f8-8604-4023-bb3b-15d227b14a4b";

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({ storageState: "artifacts/storage-state.json" });
  const page = await context.newPage();
  await page.goto("https://adm.sport.uz/jtdtests/JTDTestResult", { waitUntil: "networkidle" });

  const data = await page.evaluate(async ({ id, applicationId }) => {
    const response = await fetch(
      `https://adm-api.sport.uz/gto/JTDTestResult/Get?id=${id}&applicationid=${applicationId}`,
      { credentials: "include" },
    );
    return { status: response.status, body: await response.json() };
  }, { id, applicationId });

  console.log(JSON.stringify(data, null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
