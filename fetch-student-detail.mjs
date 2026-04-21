import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const id = 0;
const applicationId = "251d23b2-8c08-4efb-bba1-aeb6698eacab";
const outFile = path.resolve("artifacts", "student-detail.json");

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

  await fs.writeFile(outFile, JSON.stringify(data, null, 2), "utf8");
  console.log(JSON.stringify(data, null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
