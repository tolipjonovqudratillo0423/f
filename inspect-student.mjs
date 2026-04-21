import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const applicationId = "251d23b2-8c08-4efb-bba1-aeb6698eacab";
const editUrl = `https://adm.sport.uz/jtdtests/JTDTestResult/edit/id=0?applicationid=${applicationId}`;
const outDir = path.resolve("artifacts", "student");
const login = "Gto_200145748";
const password = "qwerty#123";

async function ensureDir() {
  await fs.mkdir(outDir, { recursive: true });
}

async function main() {
  await ensureDir();
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const apiBodies = [];
  page.on("response", async (resp) => {
    if (!resp.url().includes("adm-api.sport.uz")) return;
    try {
      const contentType = resp.headers()["content-type"] || "";
      if (!contentType.includes("application/json")) return;
      apiBodies.push({
        url: resp.url(),
        status: resp.status(),
        method: resp.request().method(),
        body: await resp.json(),
      });
    } catch {
      // ignore
    }
  });

  await page.goto("https://adm.sport.uz/login", { waitUntil: "networkidle" });
  await page.locator('input[type="text"]').first().fill(login);
  await page.locator('input[type="password"]').first().fill(password);
  await Promise.all([
    page.waitForLoadState("networkidle").catch(() => {}),
    page.locator('button:has-text("Kirish")').click(),
  ]);

  await page.goto("https://adm.sport.uz/jtdtests/JTDTestResult", { waitUntil: "networkidle" });
  await page.goto(editUrl, { waitUntil: "networkidle" });
  await page.screenshot({ path: path.join(outDir, "student-page.png"), fullPage: true });

  const state = await page.evaluate(() => ({
    href: location.href,
    title: document.title,
    text: document.body.innerText.slice(0, 20000),
    sessionStorage: { ...sessionStorage },
  }));

  await fs.writeFile(path.join(outDir, "student-page.json"), JSON.stringify(state, null, 2), "utf8");
  await fs.writeFile(path.join(outDir, "student-api.json"), JSON.stringify(apiBodies, null, 2), "utf8");
  console.log(JSON.stringify(state, null, 2));
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
