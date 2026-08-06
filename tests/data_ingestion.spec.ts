import { test, expect } from '../fixtures/page-fixtures';
import { BY_SOURCE_COLUMNS, FILES_STATUS_OPTIONS, SUMMARY_CARDS, columnTotal } from '../pages/dataIngestion.page';
import type { DataIngestionPage } from '../pages/dataIngestion.page';
import type { RichReport } from '../utils/rich-report';
import type { Page } from '@playwright/test';

// Credentials are loaded from .env via dotenv (configured in playwright.config.ts)
const BASE_URL = process.env.BASE_URL ?? '';
const ADMIN_USERNAME = process.env.APP_USERNAME ?? '';
const ADMIN_PASSWORD = process.env.APP_PASSWORD ?? '';
const OPERATIONS_USERNAME = process.env.OPERATIONS_ROLE_USERNAME ?? '';
const OPERATIONS_PASSWORD = process.env.OPERATIONS_ROLE_PASSWORD ?? '';
const BUSINESS_USERNAME = process.env.BUSINESS_ROLE_USERNAME ?? '';
const BUSINESS_PASSWORD = process.env.BUSINESS_ROLE_PASSWORD ?? '';

/** Every Data Ingestion smoke scenario, in the order they're verified - reused so a role without
 * access (Business) can report each one as N/A instead of running it. */
const SCENARIO_NAMES = [
  'Open Data Ingestion',
  'Verify Summary Cards',
  'Verify By Source Table',
  'Cross Check Total Events',
  'Cross Check Files Completed',
  'Cross Check In Flight',
  'Cross Check Failed / Quarantined',
  'Verify Files Filter',
  'Search Files',
  'Search by Blob',
  'Search by Error',
  'Configuration Tab',
  'Auto Refresh',
  'Run Now',
];

function maskUsername(username: string): string {
  return `${username.slice(0, 5)}*****`;
}

function maskPassword(): string {
  return '********';
}

const SCENARIO_TEXT =
  'Verify the Data Ingestion (Ingest Monitor) page: the summary cards and By source table are populated and ' +
  "agree with each other (Total Events, Files Completed, In Flight, and Failed/Quarantined each cross-checked " +
  "against the By source table's matching column totals), the Files grid's status filters each narrow the grid " +
  "to rows whose own Status column actually matches the selected filter, the search box narrows and restores " +
  "the grid, the Configuration tab's controls are visible and interactable without saving anything, the header " +
  "Auto-refresh checkbox toggles correctly, and Run Now queues a new ingest run. If any individual scenario " +
  'fails, the remaining scenarios still run - every failure found is reported together at the end.';

/**
 * Runs every Data Ingestion smoke scenario for one already-logged-in role: page load, summary
 * cards, the By source table, all four card-vs-table cross checks, the Files grid's status
 * filters (verified against the actual per-row Status column, not just row count) and search, the
 * Configuration tab's controls, the header Auto-refresh checkbox, and Run Now.
 *
 * Each scenario is caught individually and recorded rather than aborting the run - matching the
 * source report, where a failing cross-check (a known side effect of this being a live,
 * continuously-ingesting system) never prevented the remaining scenarios from still being
 * exercised and reported. The suite only fails at the very end, with a full summary.
 */
async function runDataIngestionSmokeSuite(
  { page, dataIngestionPage, richReport }: { page: Page; dataIngestionPage: DataIngestionPage; richReport: RichReport },
  role: string,
): Promise<void> {
  const failures: string[] = [];

  async function runScenario(name: string, fn: () => Promise<void>): Promise<void> {
    await test.step(`[${role}] ${name}`, async () => {
      try {
        await fn();
      } catch (err) {
        const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
        failures.push(`${name}: ${reason}`);
        richReport.highlight(`${role} - ${name}`, { Result: `FAIL - ${reason}` }, 'failure');
        await richReport.screenshot(page, `Data Ingestion - ${role} - ${name} - failure`, { fullPage: false });
      }
    });
  }

  const cardValues: Record<string, number> = {};
  SUMMARY_CARDS.forEach((label) => (cardValues[label] = Number.NaN));
  let bySourceHeaders: string[] = [];
  let bySourceRows: string[][] = [];

  await runScenario('Open Data Ingestion', async () => {
    await dataIngestionPage.goto();
    await richReport.screenshot(page, `Data Ingestion - ${role} - page loaded`, { fullPage: false });
  });

  await runScenario('Verify Summary Cards', async () => {
    for (const label of SUMMARY_CARDS) {
      cardValues[label] = await dataIngestionPage.getSummaryCardValue(label);
    }
    richReport.list(`${role} - Summary Cards`, SUMMARY_CARDS.map((label) => `${label}: ${cardValues[label]}`));
    await richReport.screenshot(page, `Data Ingestion - ${role} - summary cards`, { fullPage: false });
  });

  await runScenario('Verify By Source Table', async () => {
    bySourceHeaders = await dataIngestionPage.getBySourceColumnHeaders();
    await dataIngestionPage.assertBySourceColumnsPresent(BY_SOURCE_COLUMNS);
    bySourceRows = await dataIngestionPage.getBySourceRows();
    expect(bySourceRows.length, `'By source' table has no rows for ${role}.`).toBeGreaterThan(0);

    richReport.list(`${role} - By Source Columns`, bySourceHeaders);
    await dataIngestionPage.highlightBySourceCard();
    await richReport.screenshot(page, `Data Ingestion - ${role} - By Source table`, { fullPage: false });
    await dataIngestionPage.clearBySourceCardHighlight();
  });

  await runScenario('Cross Check Total Events', async () => {
    const eventsStoredSum = columnTotal(bySourceHeaders, bySourceRows, 'Events stored');
    await richReport.screenshot(page, `Data Ingestion - ${role} - Cross Check Total Events`, { fullPage: false });
    expect(
      eventsStoredSum,
      `Events stored sum (${eventsStoredSum}) must equal Total Events card (${cardValues['Total events']}).`,
    ).toBe(cardValues['Total events']);
    richReport.highlight(
      `${role} - Cross Check Total Events`,
      { 'Total Events Card': String(cardValues['Total events']), 'Events Stored Sum': String(eventsStoredSum), Result: 'PASS' },
      'success',
    );
  });

  await runScenario('Cross Check Files Completed', async () => {
    const completedSum = columnTotal(bySourceHeaders, bySourceRows, 'Completed');
    await richReport.screenshot(page, `Data Ingestion - ${role} - Cross Check Files Completed`, { fullPage: false });
    expect(
      completedSum,
      `Completed sum (${completedSum}) must equal Files Completed card (${cardValues['Files completed']}).`,
    ).toBe(cardValues['Files completed']);
    richReport.highlight(
      `${role} - Cross Check Files Completed`,
      { 'Files Completed Card': String(cardValues['Files completed']), 'Completed Sum': String(completedSum), Result: 'PASS' },
      'success',
    );
  });

  await runScenario('Cross Check In Flight', async () => {
    const processingSum = columnTotal(bySourceHeaders, bySourceRows, 'Processing');
    await richReport.screenshot(page, `Data Ingestion - ${role} - Cross Check In Flight`, { fullPage: false });
    expect(
      processingSum,
      `Processing sum (${processingSum}) must equal In Flight card (${cardValues['In flight']}).`,
    ).toBe(cardValues['In flight']);
    richReport.highlight(
      `${role} - Cross Check In Flight`,
      { 'In Flight Card': String(cardValues['In flight']), 'Processing Sum': String(processingSum), Result: 'PASS' },
      'success',
    );
  });

  await runScenario('Cross Check Failed / Quarantined', async () => {
    const failedSum = columnTotal(bySourceHeaders, bySourceRows, 'Failed');
    await richReport.screenshot(page, `Data Ingestion - ${role} - Cross Check Failed / Quarantined`, { fullPage: false });
    expect(
      failedSum,
      `Failed sum (${failedSum}) must equal Failed / Quarantined card (${cardValues['Failed / quarantined']}).`,
    ).toBe(cardValues['Failed / quarantined']);
    richReport.highlight(
      `${role} - Cross Check Failed / Quarantined`,
      { 'Failed / Quarantined Card': String(cardValues['Failed / quarantined']), 'Failed Sum': String(failedSum), Result: 'PASS' },
      'success',
    );
  });

  await runScenario('Verify Files Filter', async () => {
    await dataIngestionPage.assertFilesGridDisplayed();
    await dataIngestionPage.highlightFilesCard();
    const allRowCount = await dataIngestionPage.getFilesGridRowCount();
    richReport.fact(`${role} - Files filter All`, `${allRowCount} row(s)`);
    await richReport.screenshot(page, `Data Ingestion - ${role} - Files filter All`, { fullPage: false });
    await dataIngestionPage.clearFilesCardHighlight();

    const statusOptions = await dataIngestionPage.getFilesStatusFilterOptionNames();
    await dataIngestionPage.assertFilesStatusOptionsPresent(FILES_STATUS_OPTIONS);
    richReport.list(`${role} - Files Status Filter Options`, statusOptions);

    for (const label of FILES_STATUS_OPTIONS.filter((option) => option !== 'All')) {
      await dataIngestionPage.selectFilesStatusFilter(label);
      await dataIngestionPage.assertFilesGridRowsVisible();
      const rowCount = await dataIngestionPage.getFilesGridRowCount();
      richReport.fact(`${role} - ${label} Filter`, `${rowCount} row(s) displayed.`);
      await dataIngestionPage.assertFilesGridStatusMatches(label);

      await dataIngestionPage.highlightFilesStatusFilter(label);
      await richReport.screenshot(page, `Data Ingestion - ${role} - Files filter ${label}`, { fullPage: false });
      await dataIngestionPage.clearFilesStatusFilterHighlight(label);

      await dataIngestionPage.selectFilesStatusFilter('All');
    }
    richReport.highlight(`${role} - Verify Files Filter`, { Result: 'Every status filter narrowed the grid to matching rows only.' }, 'success');
  });

  await runScenario('Search Files', async () => {
    const sourceValues = await dataIngestionPage.getFilesGridSourceValues();
    const searchTerm = sourceValues.find((value) => value.length > 0) ?? '';
    expect(searchTerm, `Could not derive a search term from the ${role} Files grid.`).not.toBe('');

    await dataIngestionPage.searchFiles(searchTerm);
    const matchingRowCount = await dataIngestionPage.getFilesGridRowCount();
    richReport.fact(`${role} - Files search "${searchTerm}"`, `${matchingRowCount} matching row(s).`);
    await richReport.screenshot(page, `Data Ingestion - ${role} - Files search "${searchTerm}"`, { fullPage: false });
    expect(matchingRowCount, `Searching for '${searchTerm}' returned no rows for ${role}.`).toBeGreaterThan(0);

    await dataIngestionPage.clearFilesSearch();
    const clearedRowCount = await dataIngestionPage.getFilesGridRowCount();
    richReport.fact(`${role} - Files search cleared`, `${clearedRowCount} row(s) restored.`);
    await richReport.screenshot(page, `Data Ingestion - ${role} - Files search cleared`, { fullPage: false });
  });

  await runScenario('Search by Blob', async () => {
    const blobPaths = await dataIngestionPage.getFilesGridBlobPaths();
    const blobTerm = blobPaths.find((path) => path.length > 0) ?? '';
    expect(blobTerm, `Could not derive a Blob value from the ${role} Files grid.`).not.toBe('');

    await richReport.screenshot(page, `Data Ingestion - ${role} - before Blob search`, { fullPage: false });

    await dataIngestionPage.searchFiles(blobTerm);
    const matchingRowCount = await dataIngestionPage.getFilesGridRowCount();
    expect(matchingRowCount, `Searching for Blob "${blobTerm}" returned no rows for ${role}.`).toBeGreaterThan(0);
    await dataIngestionPage.assertFilesGridBlobPathsContain(blobTerm);
    richReport.fact(`${role} - Search by Blob "${blobTerm}"`, `${matchingRowCount} matching row(s).`);
    await richReport.screenshot(page, `Data Ingestion - ${role} - after Blob search`, { fullPage: false });

    await dataIngestionPage.clearFilesSearch();
  });

  await runScenario('Search by Error', async () => {
    const blobErrors = await dataIngestionPage.getFilesGridBlobErrors();
    const errorTerm = blobErrors.find((error) => error.length > 0) ?? '';

    if (!errorTerm) {
      richReport.highlight(
        `${role} - Search by Error`,
        { Result: 'No error messages are currently present in the Files grid; scenario skipped, not failed.' },
        'success',
      );
      return;
    }

    await richReport.screenshot(page, `Data Ingestion - ${role} - before Error search`, { fullPage: false });

    await dataIngestionPage.searchFiles(errorTerm);
    const matchingRowCount = await dataIngestionPage.getFilesGridRowCount();
    expect(matchingRowCount, `Searching for Error "${errorTerm}" returned no rows for ${role}.`).toBeGreaterThan(0);
    await dataIngestionPage.assertFilesGridErrorsContain(errorTerm);
    richReport.fact(`${role} - Search by Error "${errorTerm}"`, `${matchingRowCount} matching row(s).`);
    await richReport.screenshot(page, `Data Ingestion - ${role} - after Error search`, { fullPage: false });

    await dataIngestionPage.clearFilesSearch();
  });

  await runScenario('Configuration Tab', async () => {
    await dataIngestionPage.gotoConfigurationTab();
    const controlCount = await dataIngestionPage.getConfigurationControlCount();
    expect(controlCount, `No configuration controls were found for ${role}.`).toBeGreaterThan(0);
    await richReport.screenshot(page, `Data Ingestion - ${role} - Configuration controls`, { fullPage: false });

    let toggleNote = 'Continuous ingest toggle is not available for this role; no configuration was changed.';
    if (await dataIngestionPage.isContinuousIngestToggleEnabled()) {
      const originalChecked = await dataIngestionPage.isContinuousIngestChecked();
      await dataIngestionPage.assertContinuousIngestSaveDisabled();

      await dataIngestionPage.toggleContinuousIngest();
      expect(await dataIngestionPage.isContinuousIngestChecked()).toBe(!originalChecked);
      await dataIngestionPage.assertContinuousIngestSaveEnabled();

      await dataIngestionPage.toggleContinuousIngest();
      expect(await dataIngestionPage.isContinuousIngestChecked()).toBe(originalChecked);
      await dataIngestionPage.assertContinuousIngestSaveDisabled();

      toggleNote = 'Continuous ingest toggle was selected and reverted; Save was never clicked.';
    }

    richReport.highlight(`${role} - Configuration Tab`, { 'Controls Found': String(controlCount), Result: toggleNote }, 'success');
  });

  await runScenario('Auto Refresh', async () => {
    await dataIngestionPage.gotoMonitorTab();

    if (!(await dataIngestionPage.isAutoRefreshPresent()) || !(await dataIngestionPage.isAutoRefreshEnabled())) {
      richReport.highlight(
        `${role} - Auto Refresh`,
        { Result: 'Auto Refresh is not available for this role; no configuration was changed.' },
        'success',
      );
      return;
    }

    await richReport.screenshot(page, `Data Ingestion - ${role} - before auto refresh`, { fullPage: false });
    const originalChecked = await dataIngestionPage.isAutoRefreshChecked();

    await dataIngestionPage.toggleAutoRefresh();
    expect(await dataIngestionPage.isAutoRefreshChecked()).toBe(!originalChecked);

    await dataIngestionPage.toggleAutoRefresh();
    expect(await dataIngestionPage.isAutoRefreshChecked()).toBe(originalChecked);

    richReport.highlight(
      `${role} - Auto Refresh`,
      { Result: 'Auto-refresh was toggled off and back on, and its checked state updated correctly both times.' },
      'success',
    );
  });

  await runScenario('Run Now', async () => {
    const previousLatestRun = await dataIngestionPage.getLatestRunRowText();
    richReport.fact(`${role} - Previous latest run`, previousLatestRun);
    await richReport.screenshot(page, `Data Ingestion - ${role} - before Run Now`, { fullPage: false });

    await dataIngestionPage.clickRunNow();
    await dataIngestionPage.assertManualIngestQueuedToastShown();

    const newLatestRun = await dataIngestionPage.waitForLatestRunRowToChange(previousLatestRun);
    richReport.highlight(
      `${role} - Run Now`,
      {
        'Previous Latest Run': previousLatestRun,
        'New Latest Run': newLatestRun,
        Notification: 'Manual ingest queued — new rows will appear shortly.',
        Result: 'PASS',
      },
      'success',
    );
    await richReport.screenshot(page, `Data Ingestion - ${role} - Run Now confirmation and latest run`, { fullPage: false });
  });

  await test.step(`[${role}] Summary of failed scenarios`, async () => {
    if (failures.length === 0) {
      richReport.highlight(`${role} - Data Ingestion Smoke Suite`, { Result: 'All scenarios passed.' }, 'success');
      return;
    }

    richReport.list(`${role} - Failed Scenarios (${failures.length})`, failures);
    richReport.highlight(
      `${role} - Data Ingestion Smoke Suite`,
      { Result: `${failures.length} scenario(s) failed - see the failure list above.` },
      'failure',
    );
    expect(
      failures.length,
      `${failures.length} Data Ingestion scenario(s) failed for ${role}:\n${failures.map((f) => `- ${f}`).join('\n')}`,
    ).toBe(0);
  });
}

test('DI_TC_56 - Verify the Data Ingestion (Ingest Monitor) page: summary cards, By source cross-checks, Files grid filters/search, Configuration tab, Auto Refresh, and Run Now @smoke', async ({
  page,
  loginPage,
  dataIngestionPage,
  richReport,
}) => {
  richReport.scenario(SCENARIO_TEXT);
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(ADMIN_USERNAME));
  richReport.fact('Password', maskPassword());

  // Force a real viewport so this page's wide tables and controls don't get pushed off-screen.
  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in as Admin', async () => {
    await loginPage.goto();
    await loginPage.login(ADMIN_USERNAME, ADMIN_PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  await runDataIngestionSmokeSuite({ page, dataIngestionPage, richReport }, 'Admin');
});

test.describe('Operations User Verification', () => {
  test('DI_TC_57 - Verify the Data Ingestion (Ingest Monitor) page for the Operations User @smoke', async ({
    page,
    loginPage,
    dataIngestionPage,
    richReport,
  }) => {
    richReport.scenario(`[Operations User] ${SCENARIO_TEXT}`);
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATIONS_USERNAME));
    richReport.fact('Password', maskPassword());

    await page.setViewportSize({ width: 1920, height: 1080 });

    await test.step('Log in as Operations User', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATIONS_USERNAME, OPERATIONS_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
    });

    await runDataIngestionSmokeSuite({ page, dataIngestionPage, richReport }, 'Operations');
  });
});

test.describe('Business User Verification', () => {
  test('DI_TC_58 - Verify the Business User has no access to Data Ingestion, and every scenario is reported as N/A @smoke', async ({
    page,
    loginPage,
    richReport,
  }) => {
    richReport.scenario(
      'Verify that the Business User has no access to the Data Ingestion (Ingest Monitor) page - no "Data ' +
        'Ingestion" link is rendered in the sidebar - and report every Data Ingestion scenario as N/A rather ' +
        'than failing the suite, since missing authorization for this role is expected, not a defect.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await page.setViewportSize({ width: 1920, height: 1080 });

    await test.step('Log in as Business User', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
    });

    await test.step('Confirm no "Data Ingestion" sidebar link is rendered, and report every scenario as N/A', async () => {
      const dataIngestionLink = page.getByRole('link', { name: 'Data Ingestion', exact: true });
      const linkCount = await dataIngestionLink.count();

      richReport.list(
        'Data Ingestion Scenarios - Business User',
        SCENARIO_NAMES.map((name) => `${name}: N/A - Missing Access - Business; scenario skipped because of authorization.`),
      );
      await richReport.screenshot(page, 'Data Ingestion - Business - missing access', { fullPage: false });

      expect(linkCount, 'Business User should not see a Data Ingestion sidebar link - if this now shows access, the N/A scenarios above need re-automating for this role.').toBe(0);

      richReport.highlight(
        'Business - Data Ingestion Access',
        { Result: 'N/A - Business has no access to Data Ingestion; every scenario above is skipped, not failed.' },
        'success',
      );
    });
  });
});
