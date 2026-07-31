import { test, expect } from '../fixtures/page-fixtures';
import { DASHBOARD_CARDS, PIPELINE_STAGES } from '../pages/operationHome.page';

// Credentials are loaded from .env via dotenv (configured in playwright.config.ts)
const BASE_URL = process.env.BASE_URL ?? '';
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';

function maskUsername(username: string): string {
  return `${username.slice(0, 5)}*****`;
}

function maskPassword(): string {
  return '********';
}

test('TC02 - Verify the Operations Home dashboard cards, End-to-end pipeline counts, and navigation shortcuts @smoke', async ({
  page,
  loginPage,
  operationHomePage,
  richReport,
}) => {
  richReport.scenario(
    'Verify the Operations Home dashboard after login: every stat card and End-to-end pipeline stage is displayed ' +
      'with a valid record count and those counts agree with each other (pipeline stages vs. their matching ' +
      'dashboard cards, "Needs attention"/"Active tactics" panels vs. their cards), and the dashboard\'s navigation ' +
      'shortcuts ("Review now" and "View all") land on the Data Ingestion and Tactics pages respectively.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  // The dashboard grid and pipeline card layout are width-sensitive (Tailwind lg: breakpoints).
  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in and land on Operations Home', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await operationHomePage.goto();
    await richReport.screenshot(page, 'Operations Home - Loaded', { fullPage: false });
  });

  const cardValues: Record<string, number> = {};

  await test.step('Every dashboard stat card shows a valid, non-negative record count', async () => {
    const allCards = await operationHomePage.getAllCardTexts();
    expect(
      allCards.length,
      `Expected at least ${DASHBOARD_CARDS.length} dashboard cards, found ${allCards.length}.`,
    ).toBeGreaterThanOrEqual(DASHBOARD_CARDS.length);

    for (const label of DASHBOARD_CARDS) {
      await operationHomePage.waitForStatCardNumeric(label);
      const rawValue = await operationHomePage.getStatCardValue(label);
      expect(rawValue.replace(/,/g, ''), `'${label}' card does not show a valid record count: '${rawValue}'`).toMatch(/^\d+$/);
      cardValues[label] = Number(rawValue.replace(/,/g, ''));
    }

    richReport.list('Dashboard Cards Found', allCards);
    richReport.list(
      'Parsed Card Values',
      DASHBOARD_CARDS.map((label) => `${label}: ${cardValues[label]}`),
    );
    await richReport.screenshot(page, 'Operations Home - Dashboard Cards', { fullPage: false });
  });

  let pipeline: Record<string, { value: string; sublabel: string }> = {};

  await test.step('Every End-to-end pipeline stage shows a valid count', async () => {
    pipeline = await operationHomePage.getPipelineValues();

    for (const stage of PIPELINE_STAGES) {
      expect(pipeline[stage], `Pipeline stage '${stage}' is missing from the End-to-end pipeline section.`).toBeTruthy();
      expect(
        pipeline[stage].value.replace(/,/g, ''),
        `Pipeline stage '${stage}' does not show a valid count: '${pipeline[stage].value}'`,
      ).toMatch(/^\d+$/);
    }

    richReport.list(
      'End-to-End Pipeline',
      PIPELINE_STAGES.map((stage) => `${stage}: ${pipeline[stage].value} (${pipeline[stage].sublabel})`),
    );
    await richReport.screenshot(page, 'Operations Home - Pipeline Section', { fullPage: false });
  });

  await test.step('Pipeline stages and panel subtitles cross-check against the dashboard cards', async () => {
    // Tactics/Target Lists/Send all represent the same live tactics moving through the
    // Define -> Build -> Send stages of the funnel, so they must agree with each other and
    // with the "Live Tactics" card.
    expect(
      pipeline['Tactics'].value === pipeline['Target Lists'].value &&
        pipeline['Target Lists'].value === pipeline['Send'].value &&
        pipeline['Send'].value === String(cardValues['Live Tactics']),
      'Tactics/Target Lists/Send pipeline stages should all match the Live Tactics count.',
    ).toBe(true);

    // Monitor/Ingest mirror the Ingestion Issues and Files Ingested Today cards.
    expect(
      pipeline['Monitor'].value === String(cardValues['Ingestion Issues']),
      `Monitor stage (${pipeline['Monitor'].value}) doesn't match the Ingestion Issues card (${cardValues['Ingestion Issues']}).`,
    ).toBe(true);
    expect(
      pipeline['Ingest'].value === String(cardValues['Files Ingested Today']),
      `Ingest stage (${pipeline['Ingest'].value}) doesn't match the Files Ingested Today card (${cardValues['Files Ingested Today']}).`,
    ).toBe(true);

    const needsAttention = await operationHomePage.getPanelSubtitle('Needs attention');
    const activeTactics = await operationHomePage.getPanelSubtitle('Active tactics');
    expect(
      needsAttention === `${cardValues['Ingestion Issues']} items`,
      `'Needs attention' panel (${needsAttention}) doesn't match the Ingestion Issues card (${cardValues['Ingestion Issues']}).`,
    ).toBe(true);
    expect(
      activeTactics === `${cardValues['Live Tactics']} live`,
      `'Active tactics' panel (${activeTactics}) doesn't match the Live Tactics card (${cardValues['Live Tactics']}).`,
    ).toBe(true);

    richReport.highlight(
      'Panel Cross-Check',
      { 'Needs attention': needsAttention, 'Active tactics': activeTactics, Result: 'Panel subtitles match their dashboard cards' },
      'success',
    );
  });

  await test.step('"Review now" navigates to the Data Ingestion page', async () => {
    await operationHomePage.clickReviewNowAndAssertNavigation();
    richReport.fact('Data Ingestion Navigation', `'Review now' navigated to: ${page.url()}`);
    await richReport.screenshot(page, 'Data Ingestion Page - Opened via Review Now', { fullPage: false });
  });

  await test.step('"View all" navigates to the Tactics page', async () => {
    await operationHomePage.returnHome();
    await operationHomePage.clickViewAllAndAssertNavigation();
    richReport.fact('Tactics Page Navigation', `'View all' navigated to: ${page.url()}`);
    await richReport.screenshot(page, 'Tactics Page - Opened via View All', { fullPage: false });

    richReport.highlight(
      'Navigation Shortcuts',
      { Result: '"Review now" and "View all" both navigate to the correct page' },
      'success',
    );
  });
});
