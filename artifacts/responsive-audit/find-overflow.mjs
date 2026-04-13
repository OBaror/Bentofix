import { chromium } from '@playwright/test';

const baseUrl = 'http://127.0.0.1:8082';
const viewport = { width: 390, height: 844 };

const scenarios = [
  {
    role: 'tenant',
    email: 'demo-locataire@bentofix.com',
    password: 'BentoDemo2026!',
    roleLabel: 'Locataire',
    route: '/reservations',
  },
  {
    role: 'provider',
    email: 'demo-prestataire@bentofix.com',
    password: 'BentoDemo2026!',
    roleLabel: 'Prestataire',
    route: '/rendu-projet',
  },
];

async function login(page, scenario) {
  await page.goto(`${baseUrl}/auth?mode=login`, { waitUntil: 'networkidle' });
  await page.locator('#email').fill(scenario.email);
  await page.locator('#password').fill(scenario.password);

  const roleChooser = page.getByRole('button', { name: /connexion avec le rôle/i });
  if (await roleChooser.isVisible()) {
    await roleChooser.click();
    await page.getByRole('button', { name: scenario.roleLabel }).click();
  }

  await page.getByRole('button', { name: /se connecter/i }).click();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1000);
}

const browser = await chromium.launch({ headless: true });

try {
  for (const scenario of scenarios) {
    const context = await browser.newContext({ viewport, colorScheme: 'dark' });
    const page = await context.newPage();
    await login(page, scenario);
    await page.goto(`${baseUrl}${scenario.route}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(1000);

    const data = await page.evaluate(() => {
      return Array.from(document.querySelectorAll('*'))
        .map((element) => {
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          return {
            tag: element.tagName.toLowerCase(),
            className: element.className,
            text: (element.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 120),
            left: Math.round(rect.left),
            right: Math.round(rect.right),
            width: Math.round(rect.width),
            display: style.display,
            position: style.position,
            overflowX: style.overflowX,
          };
        })
        .filter((entry) => entry.display !== 'none' && entry.width > 0 && entry.right > window.innerWidth + 1)
        .sort((a, b) => b.right - a.right)
        .slice(0, 15);
    });

    console.log(`\n=== ${scenario.route} ===`);
    console.log(JSON.stringify(data, null, 2));
    await context.close();
  }
} finally {
  await browser.close();
}
