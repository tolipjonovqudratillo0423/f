import fs from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { Workbook, SpreadsheetFile } from "@oai/artifact-tool";

const DEFAULTS = {
  username: "Gto_200145748",
  password: "qwerty#123",
  year: 2026,
  applicationTypeId: 1,
  categoryTypeId: 1,
  fromDate: "01.01.2026",
  toDate: "31.12.2026",
  maxStudents: 10,
  defaultHeight: 160,
  defaultWeight: 60,
  inputCsv: "",
  outputDir: path.resolve("outputs"),
  headless: true,
};

const UNIT_REPS = 8;
const UNIT_SECONDS = 4;

function parseArgs(argv) {
  const config = { ...DEFAULTS };
  for (let i = 2; i < argv.length; i += 1) {
    const arg = argv[i];
    if (!arg.startsWith("--")) continue;
    const key = arg.slice(2);
    const value = argv[i + 1];
    i += 1;
    if (key in config) {
      if (typeof DEFAULTS[key] === "number") config[key] = Number(value);
      else if (typeof DEFAULTS[key] === "boolean") config[key] = value !== "false";
      else config[key] = value;
    }
  }
  return config;
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function loadAnthropometrics(csvPath) {
  const map = new Map();
  if (!csvPath || !(await fileExists(csvPath))) return map;
  const content = await fs.readFile(csvPath, "utf8");
  const lines = content.split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return map;
  const headers = lines[0].split(",").map((item) => item.trim().toLowerCase());
  for (const line of lines.slice(1)) {
    const cells = line.split(",").map((item) => item.trim());
    const row = Object.fromEntries(headers.map((h, idx) => [h, cells[idx] ?? ""]));
    const value = {
      height: row.height ? Number(row.height) : null,
      weight: row.weight ? Number(row.weight) : null,
    };
    for (const key of [row.applicationid, row.applicantid, row.pinfl]) {
      if (key) map.set(key, value);
    }
  }
  return map;
}

function buildListUrl(config, pageNumber, isRated, search = "") {
  return `https://adm-api.sport.uz/gto/JTDTestResult/GetList?applicantid=0&jtdtestdirectionid=0&jtdtestagecategoryid=0&jtdtestcategorytypeid=${config.categoryTypeId}&jtdtestcriterialevelid=0&statusid=0&organizationid=0&jtdoblastid=0&jtdregionid=0&Search=${encodeURIComponent(search)}&SortColumn=&OrderType=asc&PageNumber=${pageNumber}&PageLimit=20&israted=${isRated}&isschool=true&docyear=${config.year}&applicationjtdtesttypeid=${config.applicationTypeId}&fromdate=${config.fromDate}&todate=${config.toDate}`;
}

function scoreCandidates(unitId) {
  if (unitId === UNIT_REPS) {
    return Array.from({ length: 151 }, (_, i) => i);
  }
  if (unitId === UNIT_SECONDS) {
    return Array.from({ length: 391 }, (_, i) => Number(((i + 10) / 10).toFixed(1)));
  }
  return [];
}

function pickBestCandidate(rows, unitId) {
  const positive = rows.filter((row) => Number(row.jtdtestcriteriaball) > 0);
  positive.sort((a, b) => {
    const ballDiff = Number(b.jtdtestcriteriaball) - Number(a.jtdtestcriteriaball);
    if (ballDiff !== 0) return ballDiff;
    if (unitId === UNIT_SECONDS) return Number(a.inputScore) - Number(b.inputScore);
    return Number(b.inputScore) - Number(a.inputScore);
  });
  return positive[0] || null;
}

async function fetchJson(page, url, method = "GET", payload = null) {
  return page.evaluate(
    async ({ url, method, payload }) => {
      const response = await fetch(url, {
        method,
        credentials: "include",
        headers: payload ? { "Content-Type": "application/json" } : undefined,
        body: payload ? JSON.stringify(payload) : undefined,
      });

      const clone = response.clone();
      let body;
      try {
        body = await response.json();
      } catch {
        body = await clone.text();
      }

      return { status: response.status, ok: response.ok, body };
    },
    { url, method, payload },
  );
}

async function login(page, config) {
  await page.goto("https://adm.sport.uz/login", { waitUntil: "networkidle" });
  await page.locator('input[type="text"]').first().fill(config.username);
  await page.locator('input[type="password"]').first().fill(config.password);
  await Promise.all([
    page.waitForResponse((resp) => resp.url().includes("/Account/SignIn") && resp.status() === 200),
    page.waitForLoadState("networkidle").catch(() => {}),
    page.locator('button:has-text("Kirish")').click(),
  ]);
  await page.goto("https://adm.sport.uz/jtdtests/JTDTestResult", { waitUntil: "networkidle" });
}

async function fetchListPage(page, config, pageNumber, isRated, search = "") {
  return fetchJson(page, buildListUrl(config, pageNumber, isRated, search));
}

async function findTargetRows(page, config, limit) {
  const rows = [];
  for (let pageNumber = 1; pageNumber <= 25 && rows.length < limit; pageNumber += 1) {
    const response = await fetchListPage(page, config, pageNumber, false);
    const pageRows = response.body?.data?.rows || [];
    rows.push(...pageRows);
    if (pageRows.length < 20) break;
  }
  return rows.slice(0, limit);
}

async function fetchDetail(page, id, applicationId) {
  const response = await fetchJson(
    page,
    `https://adm-api.sport.uz/gto/JTDTestResult/Get?id=${id}&applicationid=${applicationId}`,
  );
  return response.body;
}

async function enrichScores(page, applicationId, tables) {
  const resultRows = [];
  for (const tableRow of tables) {
    const scans = [];
    for (const score of scoreCandidates(tableRow.unitofmeasureid)) {
      const response = await fetchJson(
        page,
        `https://adm-api.sport.uz/gto/JTDTestResult/GetJTDTestResultCriteriaLevel?applicationId=${applicationId}&jtdtestcriteriatypeid=${tableRow.jtdtestcriteriatypeid}&score=${score}`,
      );
      scans.push({ inputScore: score, ...(response.body || {}) });
    }

    const best = pickBestCandidate(scans, tableRow.unitofmeasureid);
    if (!best) {
      throw new Error(`No valid positive range for criterion ${tableRow.jtdtestcriteriatypeid}`);
    }

    resultRows.push({
      ...tableRow,
      score: best.inputScore,
      jtdtestcriterialevelid: best.jtdtestcriterialevelid,
      jtdtestcriterialevelname: best.jtdtestcriterialevelname,
      fromscore: best.fromscore,
      toscore: best.toscore,
      jtdtestcriteriaball: best.jtdtestcriteriaball,
      bestBall: best.jtdtestcriteriaball,
    });
  }
  return resultRows;
}

function applyAnthropometrics(detail, sourceMap, config) {
  const byKeys = [
    detail.applicationid,
    String(detail.applicantid || ""),
    detail.applicantpinfl,
  ];

  let chosen = null;
  for (const key of byKeys) {
    if (key && sourceMap.has(key)) {
      chosen = sourceMap.get(key);
      break;
    }
  }

  const height = detail.height ?? chosen?.height ?? config.defaultHeight ?? null;
  const weight = detail.weight ?? chosen?.weight ?? config.defaultWeight ?? null;
  return { height, weight, source: chosen ? "csv" : detail.height || detail.weight ? "existing" : "default" };
}

async function findRowByApplicationNumber(page, config, applicationNumber) {
  for (const isRated of [false, true]) {
    const response = await fetchListPage(page, config, 1, isRated, applicationNumber);
    const rows = response.body?.data?.rows || [];
    const match = rows.find((row) => row.applicationnumber === applicationNumber);
    if (match) return match;
  }
  return null;
}

function serializeScores(tables) {
  return tables
    .map(
      (row) =>
        `${row.ordernumber}. ${row.jtdtestcriteriatypename} = ${row.score} (ball ${row.jtdtestcriteriaball}, norm ${row.fromscore}-${row.toscore})`,
    )
    .join(" | ");
}

async function exportReport(reportRows, outputFile) {
  const workbook = Workbook.create();
  const sheet = workbook.worksheets.add("Report");

  const headers = [
    "Applicant",
    "PINFL",
    "ApplicationNumber",
    "ApplicationId",
    "IdBefore",
    "IdAfter",
    "StatusBefore",
    "StatusAfter",
    "LevelAfter",
    "BallBefore",
    "BallAfter",
    "Direction",
    "AgeCategory",
    "HeightUsed",
    "WeightUsed",
    "AnthroSource",
    "UpdateHttpStatus",
    "UpdateOk",
    "Error",
    "ScoresSent",
  ];

  const rows = reportRows.map((row) => [
    row.applicantname,
    row.pinfl,
    row.applicationnumber,
    row.applicationid,
    row.idBefore,
    row.idAfter,
    row.statusBefore,
    row.statusAfter,
    row.levelAfter,
    row.ballBefore,
    row.ballAfter,
    row.direction,
    row.ageCategory,
    row.heightUsed,
    row.weightUsed,
    row.anthroSource,
    row.updateHttpStatus,
    row.updateOk,
    row.error,
    row.scoresSent,
  ]);

  const matrix = [headers, ...rows];
  const lastCol = String.fromCharCode(64 + headers.length);
  sheet.getRange(`A1:${lastCol}${matrix.length}`).values = matrix;

  await fs.mkdir(path.dirname(outputFile), { recursive: true });
  const output = await SpreadsheetFile.exportXlsx(workbook);
  await output.save(outputFile);
}

async function main() {
  const config = parseArgs(process.argv);
  const anthropometrics = await loadAnthropometrics(config.inputCsv);
  const outputDir = path.resolve(config.outputDir);
  const browser = await chromium.launch({ headless: config.headless });
  const context = await browser.newContext();
  const page = await context.newPage();

  const reportRows = [];

  try {
    await login(page, config);
    const listRows = await findTargetRows(page, config, config.maxStudents);

    for (const row of listRows) {
      const entry = {
        applicantname: row.applicantname,
        pinfl: row.pinfl,
        applicationnumber: row.applicationnumber,
        applicationid: row.applicationid,
        idBefore: row.id,
        statusBefore: row.statusname || "",
        ballBefore: row.jtdtestball ?? "",
        direction: row.jtdtestdirectionname || "",
        ageCategory: row.jtdtestagecategoryname || "",
        idAfter: "",
        statusAfter: "",
        levelAfter: "",
        ballAfter: "",
        heightUsed: "",
        weightUsed: "",
        anthroSource: "",
        updateHttpStatus: "",
        updateOk: false,
        error: "",
        scoresSent: "",
      };

      try {
        const detail = await fetchDetail(page, row.id || 0, row.applicationid);
        const anthrop = applyAnthropometrics(detail, anthropometrics, config);
        if (!anthrop.height || !anthrop.weight) {
          throw new Error("Height/weight not available");
        }

        detail.height = anthrop.height;
        detail.weight = anthrop.weight;
        entry.heightUsed = anthrop.height;
        entry.weightUsed = anthrop.weight;
        entry.anthroSource = anthrop.source;

        const enrichedTables = await enrichScores(page, row.applicationid, detail.Tables || []);
        detail.Tables = enrichedTables;
        entry.scoresSent = serializeScores(enrichedTables);

        const update = await fetchJson(
          page,
          "https://adm-api.sport.uz/gto/JTDTestResult/Update",
          "POST",
          detail,
        );

        entry.updateHttpStatus = update.status;
        entry.updateOk = update.ok;
        if (!update.ok) {
          entry.error =
            typeof update.body === "object" ? update.body?.error || JSON.stringify(update.body) : String(update.body);
        }

        let verifyId = row.id || 0;
        let verifyApplicationId = row.applicationid;
        if (!verifyId) {
          const found = await findRowByApplicationNumber(page, config, row.applicationnumber);
          if (found?.id) {
            verifyId = found.id;
            verifyApplicationId = found.applicationid;
          }
        }

        let verified = null;
        if (verifyId) {
          verified = await fetchDetail(page, verifyId, verifyApplicationId);
          entry.idAfter = verified.id;
          entry.statusAfter = verified.statusname || verified.statusid || "";
          entry.levelAfter = verified.jtdtestcriterialevelname || "";
          entry.ballAfter = verified.jtdtestball ?? "";
        }

        if (!entry.error && !verified && !update.ok) {
          entry.error = "Update returned error and record not found in verification";
        }
      } catch (error) {
        entry.error = error instanceof Error ? error.message : String(error);
      }

      reportRows.push(entry);
    }

    const jsonPath = path.join(outputDir, "jtd-bot-report.json");
    const xlsxPath = path.join(outputDir, "jtd-bot-report.xlsx");
    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(jsonPath, JSON.stringify(reportRows, null, 2), "utf8");
    await exportReport(reportRows, xlsxPath);

    console.log(JSON.stringify({ reportRows, jsonPath, xlsxPath }, null, 2));
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
