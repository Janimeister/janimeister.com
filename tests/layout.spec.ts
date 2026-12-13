import { readFileSync } from 'node:fs';
import { test, expect, type Page } from '@playwright/test';

// Regression checks for keyboard focus, section anchoring and responsive
// layout at specific viewport sizes. Viewports are set explicitly, so these
// run on the desktop projects only.

const ACKNOWLEDGED = JSON.stringify({ acknowledged: true, decidedAt: '2026-01-01T00:00:00.000Z' });

async function acknowledgeNotice(page: Page) {
  await page.addInitScript((value) => localStorage.setItem('janimeister.consent.v1', value), ACKNOWLEDGED);
}

/** Holds every videos.json response until `release` is called. */
async function holdFeed(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/videos.json', async (route) => {
    await gate;
    await route.fallback();
  });
  return release;
}

/** Resolves once the page has not scrolled for 15 frames (smooth scrolling is over). */
const scrollSettled = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let still = 0;
        let frames = 0;
        let lastY = window.scrollY;
        const tick = () => {
          still = window.scrollY === lastY ? still + 1 : 0;
          lastY = window.scrollY;
          frames += 1;
          if (still >= 15 || frames > 300) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );

const viewportTop = (page: Page, selector: string) =>
  page.locator(selector).evaluate((el) => Math.round(el.getBoundingClientRect().top));

test.describe('Storage notice and keyboard focus', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'viewport sizes are set explicitly');
  });

  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [1280, 720],
  ]) {
    test(`Tab never leaves focus behind the notice on a first visit at ${width}×${height}`, async ({
      page,
      browserName,
    }) => {
      test.skip(browserName === 'webkit', 'WebKit only tabs to links with a non-default setting');
      await page.setViewportSize({ width, height });
      await page.goto('/');
      await page.locator('[data-testid="video-card"]').first().waitFor();
      await expect(page.getByRole('region', { name: /a note from the bonfire/i })).toBeVisible();

      const visited = new Set<string>();
      for (let i = 0; i < 80; i++) {
        await page.keyboard.press('Tab');
        // Let the browser's focus scrolling and the notice's correction finish.
        await scrollSettled(page);
        const focus = await page.evaluate(() => {
          const el = document.activeElement;
          const notice = document.querySelector('[aria-labelledby="consent-title"]');
          if (!el || el === document.body || !notice) return null;
          const t = el.getBoundingClientRect();
          const n = notice.getBoundingClientRect();
          const hidden =
            !notice.contains(el) && t.bottom > n.top && t.top < n.bottom && t.right > n.left && t.left < n.right;
          return { name: el.outerHTML.slice(0, 160), hidden };
        });
        if (!focus || visited.has(focus.name)) break;
        visited.add(focus.name);
        expect(focus.hidden, `${focus.name} is focused behind the notice`).toBe(false);
      }
      // Skip link, notice, nav, hero, controls, cards and footer were reached.
      expect(visited.size).toBeGreaterThan(15);
      expect([...visited].some((name) => name.includes('Third Party Notices'))).toBe(true);
    });
  }

  test('the skip link keeps the start of main in view with the notice open', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByTestId('video-card').first().waitFor();
    await expect(page.getByTestId('consent-accept')).toBeVisible();

    await page.getByRole('link', { name: /skip to main content/i }).focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('main#main')).toBeFocused();
    await scrollSettled(page);
    await expect(page.locator('#home')).toBeInViewport();
    expect(await viewportTop(page, '#main')).toBeGreaterThanOrEqual(0);
  });

  test('the notice buttons come right after the skip link', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit only tabs to links with a non-default setting');
    await page.goto('/');
    await page.locator('[data-testid="video-card"]').first().waitFor();
    await expect(page.getByTestId('consent-accept')).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: /skip to main content/i })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByTestId('consent-accept')).toBeFocused();
  });

  test('the notice stays within half of a small screen, even with details open', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    await page.getByRole('button', { name: /details/i }).click();
    const box = await page.getByRole('region', { name: /a note from the bonfire/i }).boundingBox();
    expect(box!.height).toBeLessThanOrEqual(568 / 2 + 1);
    await page.getByTestId('consent-accept').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('consent-accept')).toBeInViewport();
  });
});

test.describe('Section navigation while the archive loads', () => {
  test.beforeEach(async ({ page, isMobile }) => {
    test.skip(isMobile, 'viewport sizes are set explicitly');
    await page.setViewportSize({ width: 390, height: 844 });
    await acknowledgeNotice(page);
  });

  for (const reducedMotion of ['no-preference', 'reduce'] as const) {
    test(`"The Tarnished" stays in view when the videos arrive late (${reducedMotion} motion)`, async ({ page }) => {
      await page.emulateMedia({ reducedMotion });
      const release = await holdFeed(page);
      await page.goto('/');
      await page.getByRole('button', { name: /toggle menu/i }).click();
      await page.locator('#mobile-menu a[href="#about"]').click();
      await expect(page).toHaveURL(/#about$/);
      await expect.poll(() => viewportTop(page, '#about')).toBeLessThan(120);
      await scrollSettled(page);

      release();
      await expect(page.locator('[data-testid="video-card"]').first()).toBeAttached();
      await scrollSettled(page);
      const top = await viewportTop(page, '#about');
      expect(top).toBeGreaterThanOrEqual(0);
      expect(top).toBeLessThan(120);
    });
  }

  test('a direct link to #about lands on the section after a late feed', async ({ page }) => {
    const release = await holdFeed(page);
    await page.goto('/#about');
    await scrollSettled(page);
    release();
    await expect(page.locator('[data-testid="video-card"]').first()).toBeAttached();
    await scrollSettled(page);
    const top = await viewportTop(page, '#about');
    expect(top).toBeGreaterThanOrEqual(0);
    expect(top).toBeLessThan(120);
  });

  test('scrolling away releases the section, so the page does not jump back', async ({ page }) => {
    const release = await holdFeed(page);
    await page.goto('/');
    await page.getByRole('button', { name: /toggle menu/i }).click();
    await page.locator('#mobile-menu a[href="#about"]').click();
    await expect.poll(() => viewportTop(page, '#about')).toBeLessThan(120);
    await scrollSettled(page);

    await page.mouse.move(200, 400);
    await page.mouse.wheel(0, -600);
    await expect.poll(() => viewportTop(page, '#about')).toBeGreaterThan(400);
    await scrollSettled(page);
    const scrollBefore = await page.evaluate(() => window.scrollY);

    release();
    await expect(page.locator('[data-testid="video-card"]').first()).toBeAttached();
    await scrollSettled(page);
    expect(Math.abs((await page.evaluate(() => window.scrollY)) - scrollBefore)).toBeLessThan(50);
  });
});

test.describe('Archive controls', () => {
  test.beforeEach(async ({ isMobile, page }) => {
    test.skip(isMobile, 'viewport sizes are set explicitly');
    await acknowledgeNotice(page);
  });

  for (const width of [320, 390, 640, 667, 768, 1024, 1280]) {
    test(`search and sort fit with the arrow inside the select at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto('/');
      await page.locator('[data-testid="video-card"]').first().waitFor();

      const select = await page.getByRole('combobox', { name: /sort entries/i }).boundingBox();
      const arrow = await page.locator('select + span').boundingBox();
      const search = await page.getByRole('searchbox', { name: /search bosses/i }).boundingBox();
      const viewport = await page.evaluate(() => document.documentElement.clientWidth);

      expect(arrow!.x).toBeGreaterThanOrEqual(select!.x);
      expect(arrow!.x + arrow!.width).toBeLessThanOrEqual(select!.x + select!.width);
      expect(select!.x + select!.width).toBeLessThanOrEqual(viewport);
      expect(search!.x).toBeGreaterThanOrEqual(0);
      expect(search!.x + search!.width).toBeLessThanOrEqual(viewport);
    });
  }
});

test.describe('Third party notices dialog', () => {
  test.beforeEach(({ isMobile }) => {
    test.skip(isMobile, 'viewport sizes are set explicitly');
  });

  for (const width of [320, 390]) {
    test(`content does not overflow horizontally at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/#third-party-notices');
      const content = page.locator('.notices-content');
      await expect(content).toBeVisible();
      // Open every license so their code blocks are measured too.
      await content.locator('details').evaluateAll((all) => all.forEach((d) => d.setAttribute('open', '')));
      const { scrollWidth, clientWidth } = await content.evaluate((el) => ({
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }));
      expect(scrollWidth).toBeLessThanOrEqual(clientWidth);
    });
  }

  test('shows the React version resolved in the lockfile', async ({ page }) => {
    const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    const version: string = lock.packages['node_modules/react'].version;
    await page.goto('/#third-party-notices');
    const content = page.locator('.notices-content');
    await expect(content.locator('p').filter({ hasText: 'Version:' }).first()).toContainText(`Version: ${version}`);
  });
});
