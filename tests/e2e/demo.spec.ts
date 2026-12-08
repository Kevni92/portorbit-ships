import { expect, test, type Page } from '@playwright/test';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Demo = any;

/** Runs `fn` in the page with the demo automation API (`window.__demo`). */
async function demo<T>(page: Page, fn: (d: Demo, arg: any) => T | Promise<T>, arg: unknown = null): Promise<T> {
  return page.evaluate(`(${fn.toString()})(window.__demo, ${JSON.stringify(arg)})`) as Promise<T>;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(page: Page, section: string): Promise<void> {
  await page.goto(`./#${section}`);
  await page.waitForFunction(() => (window as any).__demo?.ready === true);
  await expect(page.locator(`.tab[data-section="${section}"]`)).toHaveAttribute('aria-selected', 'true');
}

let errors: string[] = [];
test.beforeEach(({ page }) => {
  errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
});
test.afterEach(() => {
  expect(errors, 'Konsolenfehler').toEqual([]);
});

test('Startseite lädt mit allen Bereichen und WebGL-Renderer', async ({ page }) => {
  await open(page, 'katalog');
  await expect(page.locator('#loading')).toBeHidden();
  await expect(page.locator('.tab')).toHaveText(['Schiffskatalog', 'Modulkatalog', 'Ausrüstung', 'Generator', 'Testflug', 'Performance']);
  await expect(page.locator('canvas')).toBeVisible();
  expect(await demo(page, (d) => d.renderer())).toMatch(/webgl|webgpu/i);
  const frames = await demo(page, (d) => d.frames());
  await wait(500);
  expect(await demo(page, (d) => d.frames())).toBeGreaterThan(frames);
});

test('Schiffskatalog zeigt alle Rollen und Größen und öffnet Details', async ({ page }) => {
  await open(page, 'katalog');
  const count = await demo(page, (d) => d.section.count());
  expect(count).toBeGreaterThanOrEqual(20);
  const items = page.getByTestId('ship-list').locator('.item');
  await expect(items).toHaveCount(count);
  const second = items.nth(1);
  const name = (await second.locator('span').first().textContent())!.trim();
  await second.click();
  await expect(page.getByTestId('selected-name')).toHaveText(name);
  await expect(page.getByTestId('ship-details')).toContainText('Slots');
});

test('Modulkatalog listet alle Module mit Details', async ({ page }) => {
  await open(page, 'module');
  expect(await demo(page, (d) => d.section.count())).toBe(76);
  const item = page.getByTestId('module-list').locator('.item', { hasText: 'Railgun M' });
  await item.click();
  await expect(page.getByTestId('selected-module')).toHaveText('Railgun M');
});

test('Ausrüstung: Einbau, Ablehnungsgrund und Energiebilanz', async ({ page }) => {
  await open(page, 'ausruestung');
  const weapon = await demo(page, (d) => d.section.slots().find((s: any) => s.kind === 'weapon').id);
  await demo(page, (d, id) => d.section.selectSlot(id), weapon);
  await expect(page.getByTestId('slot-title')).toContainText('Waffe');

  await page.getByTestId('candidates').locator('[data-module="railgun-S"] button').click();
  await expect(page.getByTestId('installed-module')).toContainText('Railgun S');
  expect(await demo(page, (d, id) => d.section.slots().find((s: any) => s.id === id).module, weapon)).toBe('railgun-S');

  const tooLarge = page.getByTestId('candidates').locator('[data-module="railgun-H"]');
  await expect(tooLarge).toHaveAttribute('data-compatible', 'false');
  await expect(tooLarge.locator('.reason')).toContainText('zu groß');
  await expect(tooLarge.locator('button')).toBeDisabled();
  await expect(page.getByTestId('energy-balance')).toContainText('MW');

  await page.getByTestId('uninstall').click();
  await expect(page.getByTestId('installed-module')).toHaveText('Slot ist leer.');
});

test('Generator ist deterministisch und Export/Import funktioniert', async ({ page }) => {
  await open(page, 'generator');
  await page.getByTestId('role').selectOption('frigate');
  await page.getByTestId('size').selectOption('L');
  await page.getByTestId('seed').fill('e2e-test');
  await page.getByTestId('seed').press('Enter');
  const name = (await page.getByTestId('generated-name').textContent())!.trim();
  const id = await demo(page, (d) => d.section.template().id);

  await page.getByTestId('random-seed').click();
  await expect(page.getByTestId('generated-name')).not.toHaveText(name);
  await page.getByTestId('seed').fill('e2e-test');
  await page.getByTestId('seed').press('Enter');
  await expect(page.getByTestId('generated-name')).toHaveText(name);
  expect(await demo(page, (d) => d.section.template().id)).toBe(id);

  for (const kind of ['recipe', 'template', 'ship']) {
    await page.getByTestId('export-kind').selectOption(kind);
    await page.getByTestId('export').click();
    const json = await page.getByTestId('json').inputValue();
    expect(JSON.parse(json).kind).toBe(kind);
    await page.getByTestId('import').click();
    await expect(page.getByTestId('generated-name')).toHaveText(name);
  }

  await page.getByTestId('json').fill('{"format":"falsch"}');
  await page.getByTestId('import').click();
  await expect(page.locator('.msg.err', { hasText: 'format muss' })).toBeVisible();
});

test('Testflug: Steuerung, Treffer, Bergbau und Hypersprung', async ({ page }) => {
  await open(page, 'testflug');
  await expect(page.getByTestId('flight-hud')).toContainText('Hülle');

  await page.locator('canvas').click({ position: { x: 300, y: 300 } });
  await page.keyboard.down('KeyW');
  await wait(800);
  await page.keyboard.up('KeyW');
  const speed = await demo(page, (d) => Math.hypot(d.section.player().state.velocity.x, d.section.player().state.velocity.y));
  expect(speed).toBeGreaterThan(5);

  await demo(page, (d) => {
    d.section.restore();
    d.section.player().state.velocity.x = 0;
    d.section.player().state.velocity.y = 0;
  });
  const target = await demo(page, (d) => d.section.placeTarget(220, 0));
  const before = await demo(page, (d) => d.section.targets()[0]);
  for (let i = 0; i < 12; i++) {
    await demo(page, (d, t) => d.section.fire(1, t), target);
    await wait(250);
  }
  const after = await demo(page, (d) => d.section.targets()[0]);
  expect(after.shield + after.hull).toBeLessThan(before.shield + before.hull);

  await page.getByTestId('fly-miner').click();
  await expect(page.getByTestId('fly-miner')).toHaveCount(0);
  await demo(page, (d) => d.section.placeAsteroid(40));
  expect(await demo(page, (d) => d.section.setMining(true))).toBeGreaterThan(0);
  await expect.poll(() => demo(page, (d) => d.section.player().state.cargo.reduce((a: number, c: any) => a + c.quantity, 0)), { timeout: 10_000 }).toBeGreaterThan(0);
  await demo(page, (d) => d.section.setMining(false));

  const sector = await demo(page, (d) => d.section.sector());
  await page.keyboard.press('KeyJ');
  await expect.poll(() => demo(page, (d) => d.section.player().state.hyperjump.phase), { timeout: 20_000 }).toBe('ready');
  await page.keyboard.press('KeyJ');
  await expect.poll(() => demo(page, (d) => d.section.sector())).toBe(sector + 1);
  await expect(page.getByTestId('flight-log')).toContainText('Sprung ausgeführt');
});

test('Performance: viele Schiffe mit LOD und Culling', async ({ page }) => {
  await open(page, 'performance');
  await demo(page, (d) => d.section.setCount(1000));
  await expect(page.getByTestId('perf-count')).toHaveText('1000');
  await expect.poll(() => demo(page, (d) => d.section.stats().render.total)).toBe(1000);
  await demo(page, (d) => d.section.fit());
  await wait(500);
  const far = await demo(page, (d) => d.section.stats().render);
  expect(far.icon + far.baked).toBeGreaterThan(0);

  await demo(page, (d) => d.section.setZoom(2));
  await wait(500);
  const near = await demo(page, (d) => d.section.stats().render);
  expect(near.culled).toBeGreaterThan(0);
  expect(near.visible).toBeLessThan(1000);

  await page.getByTestId('perf-lod').uncheck();
  await wait(300);
  expect(await demo(page, (d) => d.section.stats().render.icon)).toBe(0);
});
