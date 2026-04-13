import process from "node:process";
import { chromium } from "@playwright/test";

const baseUrl = process.env.SMOKE_BASE_URL || "http://127.0.0.1:4173";

const roles = [
  {
    key: "tenant",
    buttonName: /demo-tenant@bentofix.com|demo-locataire@bentofix.com/i,
    routes: [
      "/dashboard",
      "/properties",
      "/tenant/dossier",
      "/tenant/applications",
      "/tickets",
      "/support",
      "/messages",
      "/settings/billing",
    ],
  },
  {
    key: "owner",
    buttonName: /demo-owner@bentofix.com|demo-proprio@bentofix.com/i,
    routes: [
      "/dashboard",
      "/properties",
      "/owner/program",
      "/owner/applications",
      "/support",
      "/messages",
      "/settings/billing",
    ],
  },
  {
    key: "provider",
    buttonName: /demo-pro@bentofix.com|demo-prestataire@bentofix.com/i,
    routes: [
      "/dashboard",
      "/provider",
      "/provider/schedule",
      "/provider/finance",
      "/planning",
      "/messages",
      "/settings/billing",
    ],
  },
];

function isIgnorableConsoleMessage(text) {
  const normalized = text.toLowerCase();
  return (
    normalized.includes("favicon") ||
    normalized.includes("react router future flag warning") ||
    normalized.includes("starttransition") ||
    normalized.includes("relativesplatpath")
  );
}

function isIgnorableFailedRequest(entry) {
  return entry.includes("HEAD ") && entry.includes("net::ERR_ABORTED");
}

async function ensurePageHealthy(page, route) {
  const response = await page.goto(`${baseUrl}${route}`, {
    waitUntil: "domcontentloaded",
    timeout: 30000,
  });

  if (!response || !response.ok()) {
    const status = response ? response.status() : "no-response";
    throw new Error(`Route ${route} failed to load with status ${status}`);
  }

  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => null);
  await page.waitForTimeout(600);

  const currentUrl = page.url();
  if (currentUrl.includes("/auth")) {
    throw new Error(`Route ${route} redirected to auth`);
  }

  const bodyText = await page.locator("body").innerText();
  const normalizedBody = bodyText.replace(/\s+/g, " ").trim();

  if (!normalizedBody) {
    throw new Error(`Route ${route} rendered an empty page`);
  }

  const forbiddenMarkers = [
    "Role non reconnu",
    "Cannot read properties of undefined",
    "Something went wrong",
    "Application error",
    "Unexpected Application Error",
  ];

  for (const marker of forbiddenMarkers) {
    if (normalizedBody.includes(marker)) {
      throw new Error(`Route ${route} rendered error marker: ${marker}`);
    }
  }
}

async function loginWithDemoRole(page, role) {
  await page.goto(`${baseUrl}/demo`, { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.getByRole("button", { name: role.buttonName }).click();
  await page.waitForURL(/\/dashboard$/, { timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => null);
  await page.waitForTimeout(800);
}

async function run() {
  const browser = await chromium.launch({ headless: true });
  const failures = [];

  try {
    for (const role of roles) {
      const context = await browser.newContext();
      const page = await context.newPage();
      const consoleErrors = [];
      const pageErrors = [];
      const failedRequests = [];
      const errorResponses = [];

      page.on("console", (message) => {
        if (message.type() === "error" && !isIgnorableConsoleMessage(message.text())) {
          consoleErrors.push(message.text());
        }
      });

      page.on("pageerror", (error) => {
        pageErrors.push(error.message);
      });

      page.on("requestfailed", (request) => {
        failedRequests.push(`${request.method()} ${request.url()} :: ${request.failure()?.errorText ?? "failed"}`);
      });

      page.on("response", async (response) => {
        const status = response.status();
        if (status < 400) return;

        const request = response.request();
        let bodySnippet = "";

        try {
          const text = await response.text();
          bodySnippet = text.replace(/\s+/g, " ").trim().slice(0, 240);
        } catch {
          bodySnippet = "<unreadable>";
        }

        errorResponses.push(`${status} ${request.method()} ${response.url()} :: ${bodySnippet}`);
      });

      try {
        console.log(`SMOKE role=${role.key} login=start`);
        await loginWithDemoRole(page, role);
        console.log(`SMOKE role=${role.key} login=ok url=${page.url()}`);

        for (const route of role.routes) {
          await ensurePageHealthy(page, route);
          console.log(`SMOKE role=${role.key} route=${route} status=ok`);
        }

        if (pageErrors.length > 0) {
          throw new Error(`Page errors for ${role.key}: ${pageErrors.join(" | ")}`);
        }

        const actionableFailedRequests = failedRequests.filter(
          (entry) => !entry.includes("favicon") && !isIgnorableFailedRequest(entry)
        );
        if (actionableFailedRequests.length > 0) {
          throw new Error(`Failed requests for ${role.key}: ${actionableFailedRequests.join(" | ")}`);
        }

        if (errorResponses.length > 0) {
          throw new Error(`HTTP error responses for ${role.key}: ${errorResponses.join(" | ")}`);
        }

        if (consoleErrors.length > 0) {
          throw new Error(`Console errors for ${role.key}: ${consoleErrors.join(" | ")}`);
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        failures.push(`[${role.key}] ${message}`);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }

  if (failures.length > 0) {
    console.error("SMOKE failures detected");
    for (const failure of failures) {
      console.error(`- ${failure}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log("SMOKE all authenticated demo flows passed");
}

run().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});