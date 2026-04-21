import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";

const BASE_URL = "https://adm.sport.uz/jtdtests/JTDTestResult";
const LOGIN = "Gto_200145748";
const PASSWORD = "qwerty#123";
const OUT_DIR = path.resolve("artifacts");

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function dumpJson(name, value) {
  await ensureDir(OUT_DIR);
  await fs.writeFile(
    path.join(OUT_DIR, name),
    JSON.stringify(value, null, 2),
    "utf8",
  );
}

function simplifyResponse(resp) {
  return {
    url: resp.url(),
    status: resp.status(),
    ok: resp.ok(),
    method: resp.request().method(),
    resourceType: resp.request().resourceType(),
  };
}

async function main() {
  await ensureDir(OUT_DIR);

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const page = await context.newPage();

  const responses = [];
  const apiBodies = [];

  page.on("response", async (resp) => {
    const url = resp.url();
    if (!url.includes("adm-api.sport.uz")) {
      return;
    }

    const item = simplifyResponse(resp);
    responses.push(item);

    try {
      const contentType = resp.headers()["content-type"] || "";
      if (contentType.includes("application/json")) {
        const body = await resp.json();
        apiBodies.push({ ...item, body });
      }
    } catch {
      // ignore body read failures
    }
  });

  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await page.screenshot({ path: path.join(OUT_DIR, "01-initial.png"), fullPage: true });

  const initialState = await page.evaluate(() => {
    return {
      title: document.title,
      href: location.href,
      text: document.body.innerText.slice(0, 4000),
      sessionStorage: { ...sessionStorage },
      localStorage: { ...localStorage },
    };
  });
  await dumpJson("01-initial.json", initialState);

  const loginCandidates = [
    'input[type="text"]',
    'input[name*="login" i]',
    'input[name*="user" i]',
    'input[placeholder*="login" i]',
    'input[placeholder*="user" i]',
  ];
  const passwordCandidates = [
    'input[type="password"]',
    'input[name*="password" i]',
    'input[placeholder*="password" i]',
  ];

  let loginSelector = null;
  for (const selector of loginCandidates) {
    const found = await page.locator(selector).first().count();
    if (found) {
      loginSelector = selector;
      break;
    }
  }

  let passwordSelector = null;
  for (const selector of passwordCandidates) {
    const found = await page.locator(selector).first().count();
    if (found) {
      passwordSelector = selector;
      break;
    }
  }

  if (!loginSelector || !passwordSelector) {
    throw new Error("Could not find login form selectors");
  }

  await page.locator(loginSelector).first().fill(LOGIN);
  await page.locator(passwordSelector).first().fill(PASSWORD);

  const submitCandidates = [
    'button:has-text("Kirish")',
    'button:has-text("Login")',
    'button:has-text("Войти")',
    'button[type="submit"]',
    'input[type="submit"]',
  ];

  let clicked = false;
  for (const selector of submitCandidates) {
    const locator = page.locator(selector).first();
    if (await locator.count()) {
      await Promise.all([
        page.waitForLoadState("networkidle").catch(() => {}),
        locator.click(),
      ]);
      clicked = true;
      break;
    }
  }
  if (!clicked) {
    throw new Error("Could not find submit button");
  }

  await page.screenshot({ path: path.join(OUT_DIR, "02-after-login.png"), fullPage: true });

  const afterLogin = await page.evaluate(() => {
    return {
      title: document.title,
      href: location.href,
      text: document.body.innerText.slice(0, 6000),
      sessionStorage: { ...sessionStorage },
      localStorage: { ...localStorage },
    };
  });
  await dumpJson("02-after-login.json", afterLogin);

  await page.goto(BASE_URL, { waitUntil: "networkidle" });
  await page.screenshot({ path: path.join(OUT_DIR, "03-list-page.png"), fullPage: true });

  const listPage = await page.evaluate(() => {
    return {
      title: document.title,
      href: location.href,
      text: document.body.innerText.slice(0, 12000),
      sessionStorage: { ...sessionStorage },
      localStorage: { ...localStorage },
    };
  });
  await dumpJson("03-list-page.json", listPage);

  await dumpJson("responses.json", responses);
  await dumpJson("api-bodies.json", apiBodies);

  await context.storageState({ path: path.join(OUT_DIR, "storage-state.json") });
  await browser.close();
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
