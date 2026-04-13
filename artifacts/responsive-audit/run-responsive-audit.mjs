import { chromium } from '@playwright/test';
import fs from 'node:fs/promises';
import path from 'node:path';

const baseUrl = process.env.AUDIT_BASE_URL ?? 'http://127.0.0.1:8082';
const outputDir = path.resolve('artifacts/responsive-audit/results');

const viewports = [
  { name: 'mobile', width: 390, height: 844 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 1080 },
];

const credentials = {
  tenant: { email: 'demo-locataire@bentofix.com', password: 'BentoDemo2026!', roleLabel: 'Locataire' },
  provider: { email: 'demo-prestataire@bentofix.com', password: 'BentoDemo2026!', roleLabel: 'Prestataire' },
};

const scenarios = [
  { role: 'tenant', route: '/dashboard', label: 'tenant-dashboard' },
  { role: 'tenant', route: '/reservations', label: 'tenant-reservations' },
  { role: 'tenant', route: '/tenant/providers/search', label: 'tenant-provider-search' },
  { role: 'provider', route: '/provider', label: 'provider-home' },
  { role: 'provider', route: '/provider/schedule', label: 'provider-schedule' },
  { role: 'provider', route: '/provider/finance', label: 'provider-finance' },
  { role: 'provider', route: '/settings/billing', label: 'provider-billing' },
  { role: 'provider', route: '/rendu-projet', label: 'project-render' },
];

async function ensureDir(dir) {
  await fs.mkdir(dir, { recursive: true });
}

async function login(page, role) {
  const creds = credentials[role];
  await page.goto(`${baseUrl}/auth?mode=login`, { waitUntil: 'networkidle' });
  await page.locator('#email').fill(creds.email);
  await page.locator('#password').fill(creds.password);

  const roleChooser = page.getByRole('button', { name: /connexion avec le rôle/i });
  if (await roleChooser.isVisible()) {
    await roleChooser.click();
    await page.getByRole('button', { name: creds.roleLabel }).click();
  }

  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1200);
}

async function collectMetrics(page) {
  return page.evaluate(() => {
    const overflowX = document.documentElement.scrollWidth - window.innerWidth;
    const fixedBottomBars = Array.from(document.querySelectorAll('nav, header, aside, footer'))
      .map((node) => {
        const element = node;
        const style = window.getComputedStyle(element);
        return {
          tag: element.tagName.toLowerCase(),
          className: element.className,
          display: style.display,
          position: style.position,
          bottom: style.bottom,
        };
      });

    return {
      overflowX,
      bodyScrollWidth: document.body.scrollWidth,
      windowInnerWidth: window.innerWidth,
      textSample: document.body.innerText.slice(0, 180),
      fixedBottomBars,
    };
  });
}

async function auditPrintIsolation(page) {
  await page.emulateMedia({ media: 'print' });
  const printState = await page.evaluate(() => {
    const navs = Array.from(document.querySelectorAll('nav, header, aside, footer')).map((node) => {
      const element = node;
      const style = window.getComputedStyle(element);
      return {
        tag: element.tagName.toLowerCase(),
        className: element.className,
        display: style.display,
        visibility: style.visibility,
      };
    });

    return navs;
  });
  await page.emulateMedia({ media: 'screen' });
  return printState;
}

const browser = await chromium.launch({ headless: true });
const summary = [];

try {
  await ensureDir(outputDir);

  for (const viewport of viewports) {
    for (const scenario of scenarios) {
      const context = await browser.newContext({ viewport, colorScheme: 'dark' });
      const page = await context.newPage();

      try {
        await login(page, scenario.role);
        await page.goto(`${baseUrl}${scenario.route}`, { waitUntil: 'networkidle' });
        await page.waitForTimeout(1000);

        const metrics = await collectMetrics(page);
        const screenshotPath = path.join(outputDir, `${scenario.label}-${viewport.name}.png`);
        await page.screenshot({ path: screenshotPath, fullPage: true });

        const item = {
          viewport: viewport.name,
          route: scenario.route,
          label: scenario.label,
          role: scenario.role,
          overflowX: metrics.overflowX,
          bodyScrollWidth: metrics.bodyScrollWidth,
          windowInnerWidth: metrics.windowInnerWidth,
          screenshot: screenshotPath,
          textSample: metrics.textSample,
          fixedBottomBars: metrics.fixedBottomBars,
        };

        if (scenario.route === '/rendu-projet') {
          item.printState = await auditPrintIsolation(page);
        }

        summary.push(item);
      } catch (error) {
        summary.push({
          viewport: viewport.name,
          route: scenario.route,
          label: scenario.label,
          role: scenario.role,
          error: error instanceof Error ? error.message : String(error),
        });
      } finally {
        await context.close();
      }
    }
  }

  await fs.writeFile(path.join(outputDir, 'summary.json'), JSON.stringify(summary, null, 2));
  console.log(JSON.stringify(summary, null, 2));
} finally {
  await browser.close();
}
