import { test, expect } from '../fixtures/page-fixtures';
import type { TopFilterLabel } from '../pages/errors.page';

const BASE_URL = process.env.BASE_URL ?? '';
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';

/** Admin sidebar sections and links, in the exact UI order. */
const EXPECTED_LEFT_NAVIGATION_PANELS = [
  'Overview',
  'Operations Home',
  'Campaigns',
  'Vendor Onboarding Form',
  'Tactics',
  'Target Lists',
  'Delivery & Data',
  'Data Ingestion',
  'Reporting',
  'Engagement Report',
  'Error Report',
  'Administration',
  'Users',
  'Roles & Permissions',
  'Vendor Config',
  'Configuration',
];

/** Error Report table headers, in the exact UI order. */
const EXPECTED_TABLE_COLUMNS = ['Status', 'Vendor', 'Brand', 'Disease state', 'Owner', 'Target list sent', 'NPIs sent'];
const TOP_FILTERS: TopFilterLabel[] = ['Vendor', 'Brand', 'Disease state', 'Show'];

function maskUsername(username: string): string {
  return `${username.slice(0, 5)}*****`;
}

async function loginAndOpenErrorReport(
  { loginPage, errorReportPage }: any,
  username: string = USERNAME,
  password: string = PASSWORD,
): Promise<void> {
  await loginPage.goto();
  await loginPage.login(username, password);
  await loginPage.submit();
  await loginPage.assertLoginSuccess();
  await errorReportPage.goto();
}

function addScenarioFacts(richReport: any, username: string = USERNAME): void {
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(username));
}

test('TC01 - Admin Login & Left Navigation Validation @smoke', async ({
  page,
  loginPage,
  errorReportPage,
  richReport,
}) => {
  richReport.scenario(
    'Confirms an Admin can log in successfully, the Error Report page loads with data, and every item in the left-hand menu appears in the correct order.',
  );
  addScenarioFacts(richReport);

  await test.step('Log in as Admin and open Error Report', async () => {
    await loginAndOpenErrorReport({ loginPage, errorReportPage });
    await errorReportPage.assertTableHasData();
    await richReport.screenshot(page, 'Error Report loaded with table data', { fullPage: false });
  });

  await test.step('Left navigation panels match the expected list and order', async () => {
    const actualPanels = await errorReportPage.getSidebarNavItems();
    richReport.list('Expected Left Navigation Panels', EXPECTED_LEFT_NAVIGATION_PANELS);
    richReport.list('Actual Left Navigation Panels', actualPanels);

    expect(
      actualPanels,
      `Left navigation mismatch.\nExpected: [${EXPECTED_LEFT_NAVIGATION_PANELS.join(', ')}]\nActual:   [${actualPanels.join(', ')}]`,
    ).toEqual(EXPECTED_LEFT_NAVIGATION_PANELS);
  });
});

test('TC02 - Filters & Table Validation @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
  richReport.scenario(
    'Confirms the Error Report table has the correct columns, and that filtering by Vendor, Brand, Disease State, or Show always displays only the matching results.',
  );
  addScenarioFacts(richReport);

  await loginAndOpenErrorReport({ loginPage, errorReportPage });
  const unfilteredRowCount = await errorReportPage.getTableRowCount();
  expect(unfilteredRowCount, 'The unfiltered Error Report table has an invalid row count.').toBeGreaterThanOrEqual(0);

  await test.step('Table columns match the expected names and order', async () => {
    const actualColumns = await errorReportPage.getTableColumnNames();
    richReport.list('Expected Table Columns', EXPECTED_TABLE_COLUMNS);
    richReport.list('Actual Table Columns', actualColumns);
    expect(
      actualColumns,
      `Error Report column mismatch.\nExpected: [${EXPECTED_TABLE_COLUMNS.join(', ')}]\nActual:   [${actualColumns.join(', ')}]`,
    ).toEqual(EXPECTED_TABLE_COLUMNS);
  });

  await test.step('Every top-filter value returns only matching rows', async () => {
    for (const filter of TOP_FILTERS) {
      const values = await errorReportPage.getTopFilterValues(filter);
      expect(values, `'${filter}' has no available values.`).not.toHaveLength(0);
      richReport.list(`${filter} Values`, values);

      const allValue = values.find((value) => /^all\b/i.test(value));
      const realValues = values.filter((value) => value !== allValue);
      richReport.list(`${filter} Values To Validate`, realValues);

      // `realValues` is captured once while the filter is reset, then every entry in that
      // complete UI list is selected exactly once. This includes all Disease State values,
      // not just the first values currently visible in the dropdown.
      for (const value of realValues) {
        await errorReportPage.selectTopFilterValue(filter, value);
        await errorReportPage.assertTopFilterResultsMatch(filter, value);

        // Preserve visible evidence for each Disease State's own table comparison, rather than
        // only the final (All disease states) screen after the complete loop has finished.
        if (filter === 'Disease state' && value !== allValue) {
          const matchingRows = await errorReportPage.getTableRowCount();
          richReport.fact(`Disease State '${value}'`, `Validated table comparison; rendered rows: ${matchingRows}.`);
          await richReport.screenshot(page, `Disease State '${value}' filtered table validation`, { fullPage: false });
        }

        // Reset after every individual value before continuing to the next available option.
        if (allValue) {
          await errorReportPage.selectTopFilterValue(filter, allValue);
          await errorReportPage.assertTopFilterResultsMatch(filter, allValue);
          // Do not open the next filter until this reset has restored the complete, unfiltered
          // dataset. Without this wait, Disease State can be read while the prior Brand filter is
          // still settling and only expose states related to that previous brand.
          await expect
            .poll(() => errorReportPage.getTableRowCount(), { timeout: 120_000 })
            .toBe(unfilteredRowCount);
        }
      }

      // A filter with only its catch-all entry (for example, Vendor with no vendor names) is
      // still a valid UI state and is verified once.
      if (!realValues.length && allValue) {
        await errorReportPage.selectTopFilterValue(filter, allValue);
        await errorReportPage.assertTopFilterResultsMatch(filter, allValue);
        await expect.poll(() => errorReportPage.getTableRowCount(), { timeout: 120_000 }).toBe(unfilteredRowCount);
      }
      await richReport.screenshot(page, `${filter} filter values validated`, { fullPage: false });
    }
  });
});

test('TC03 - Summary Cards Validation @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
  richReport.scenario(
    'Confirms the numbers on the summary cards (Target Lists Sent, Delivered, Missing, Unresolved) always match what is actually listed in the table below them.',
  );
  addScenarioFacts(richReport);

  await loginAndOpenErrorReport({ loginPage, errorReportPage });

  await test.step('Each summary card equals its corresponding table-row count', async () => {
    const rows = await errorReportPage.getTableRowsData();
    const expectedCounts = {
      'Target lists sent': rows.length,
      Delivered: rows.filter((row) => row.Status.trim().toLowerCase() === 'delivered').length,
      Missing: rows.filter((row) => row.Status.trim().toLowerCase() === 'missing').length,
      Unresolved: rows.filter((row) => row.Status.trim().toLowerCase() === 'unresolved').length,
    } as const;

    for (const [card, expectedCount] of Object.entries(expectedCounts) as Array<
      ['Target lists sent' | 'Delivered' | 'Missing' | 'Unresolved', number]
    >) {
      const actualCount = await errorReportPage.getSummaryCardValue(card);
      richReport.fact(`${card} (card vs table)`, `${actualCount} vs ${expectedCount}`);
      expect(
        actualCount,
        `${card} summary card shows ${actualCount}, but the currently filtered Error Report table has ${expectedCount} corresponding row(s).`,
      ).toBe(expectedCount);
    }
    await richReport.screenshot(page, 'Error Report summary cards match table counts', { fullPage: false });
  });
});

test('TC04 - Table Filters & Search Validation @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
  richReport.scenario(
    'Confirms every column filter in the Error Report table — both the dropdown options and the search (Contains) box — correctly narrows the table down to only matching records.',
  );
  addScenarioFacts(richReport);

  await loginAndOpenErrorReport({ loginPage, errorReportPage });

  await test.step('Every table dropdown value and Contains value returns only matching records', async () => {
    const filterColumns = await errorReportPage.getTableFilterLabels();
    expect(filterColumns, 'No Error Report table column filters were found.').not.toHaveLength(0);
    richReport.list('Table Filter Columns', filterColumns);

    for (const column of filterColumns) {
      // Capture all real values before applying a filter, so each Contains check is based on
      // the unfiltered table rather than a previous dropdown/search result.
      const containsValues = await errorReportPage.getUniqueNonEmptyColumnValues(column);
      await errorReportPage.openTableFilter(column);
      const dropdownValues = await errorReportPage.getTableFilterValues();
      const hasContains = await errorReportPage.hasContainsTableFilter();

      if (dropdownValues.length) {
        richReport.list(`${column} Dropdown Values`, dropdownValues);
        for (const value of dropdownValues) {
          await errorReportPage.openTableFilter(column);
          await errorReportPage.selectTableFilterValue(value);
          await errorReportPage.assertTableColumnMatches(column, value, true);
          const summaryCount = await errorReportPage.getSummaryCountForTableFilter(column, value);
          if (summaryCount !== undefined) {
            richReport.fact(`${column} '${value}' Summary Count`, String(summaryCount));
          }
          await errorReportPage.resetTableFilter(column);
        }
      }

      if (hasContains) {
        // Dropdown selection/reset can close the popover, so open the same column again before
        // iterating every dynamically captured Contains value.
        if (dropdownValues.length) await errorReportPage.openTableFilter(column);

        if (containsValues.length === 0) {
          // Every currently rendered value for this column is a placeholder for absent data (e.g.
          // "—"), so there is nothing real to search for. Not a failure — just nothing to verify.
          richReport.fact(`${column} Contains Search`, 'Skipped — every rendered value is a placeholder for absent data.');
        } else {
          richReport.list(`${column} Contains Values`, containsValues);

          for (const value of containsValues) {
            await errorReportPage.fillContainsTableFilter(value);
            await errorReportPage.assertTableColumnMatches(column, value, false, true);
            await errorReportPage.clearContainsTableFilter();
          }
        }
        await errorReportPage.closeTableFilter(column);
      }

      expect(
        dropdownValues.length > 0 || hasContains,
        `'${column}' filter offers neither dropdown values nor a Contains search.`,
      ).toBe(true);
      await richReport.screenshot(page, `${column} table filter validated`, { fullPage: false });
    }
  });
});

test('TC05 - Sidebar Validation @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
  richReport.scenario(
    'Confirms the Light/Dark mode toggle switches themes correctly, and the sidebar can be collapsed and expanded as expected.',
  );
  addScenarioFacts(richReport);

  await loginAndOpenErrorReport({ loginPage, errorReportPage });

  await test.step('Dark Mode toggle switches to the other theme and back', async () => {
    await errorReportPage.assertDarkModeToggleVisible();
    await errorReportPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Error Report in the alternate theme', { fullPage: false });
    await errorReportPage.toggleDarkModeAndVerify();
    richReport.fact('Dark Mode Toggle', 'The UI switched to the alternate theme and then back successfully.');
  });

  await test.step('Collapse and Expand sidebar controls change and restore the sidebar', async () => {
    const expandedWidth = await errorReportPage.getSidebarWidth();
    await errorReportPage.toggleSidebarCollapse();
    await errorReportPage.assertSidebarCollapsed(expandedWidth);
    await richReport.screenshot(page, 'Error Report sidebar collapsed', { fullPage: false });

    await errorReportPage.toggleSidebarCollapse();
    await errorReportPage.assertSidebarExpanded(expandedWidth);
    richReport.fact('Sidebar Collapse/Expand', 'The sidebar collapsed to icon-only mode and expanded back to its original width.');
  });
});

// ================= Operation User Verification =================
//
// Kept only in this file, not in .env - the Operation User role isn't one of the credentials the
// rest of the suite is configured to run as, so its login is scoped to this describe block alone.
const OPERATION_USERNAME = 'testoperation@gmail.com';
const OPERATION_PASSWORD = 'test1234';

/**
 * Sidebar nav items expected for the Operation User role, in on-screen order - verified by live
 * login. Smaller than the Admin list: Administration is limited to "Vendor Config" only (no
 * "Users", "Roles & Permissions", or "Configuration").
 */
const EXPECTED_LEFT_NAVIGATION_PANELS_OPERATION_USER = [
  'Overview',
  'Operations Home',
  'Campaigns',
  'Vendor Onboarding Form',
  'Tactics',
  'Target Lists',
  'Delivery & Data',
  'Data Ingestion',
  'Reporting',
  'Engagement Report',
  'Error Report',
  'Administration',
  'Vendor Config',
];

test.describe('Operation User Verification', () => {
  test('TC01 - Operation User Login & Left Navigation Validation @smoke', async ({
    page,
    loginPage,
    errorReportPage,
    richReport,
  }) => {
    richReport.scenario(
      'Confirms the Operation User can log in successfully, the Error Report page loads with data, and every item in the left-hand menu appears in the correct order for this role.',
    );
    addScenarioFacts(richReport, OPERATION_USERNAME);

    await test.step('Log in as Operation User and open Error Report', async () => {
      await loginAndOpenErrorReport({ loginPage, errorReportPage }, OPERATION_USERNAME, OPERATION_PASSWORD);
      await errorReportPage.assertTableHasData();
      await richReport.screenshot(page, 'Error Report loaded with table data', { fullPage: false });
    });

    await test.step('Left navigation panels match the expected list and order', async () => {
      const actualPanels = await errorReportPage.getSidebarNavItems();
      richReport.list('Expected Left Navigation Panels', EXPECTED_LEFT_NAVIGATION_PANELS_OPERATION_USER);
      richReport.list('Actual Left Navigation Panels', actualPanels);

      expect(
        actualPanels,
        `Left navigation mismatch.\nExpected: [${EXPECTED_LEFT_NAVIGATION_PANELS_OPERATION_USER.join(', ')}]\nActual:   [${actualPanels.join(', ')}]`,
      ).toEqual(EXPECTED_LEFT_NAVIGATION_PANELS_OPERATION_USER);
    });
  });

  test('TC02 - Filters & Table Validation for the Operation User @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
    richReport.scenario(
      'Confirms the Error Report table has the correct columns, and that filtering by Vendor, Brand, Disease State, or Show always displays only the matching results, for the Operation User.',
    );
    addScenarioFacts(richReport, OPERATION_USERNAME);

    await loginAndOpenErrorReport({ loginPage, errorReportPage }, OPERATION_USERNAME, OPERATION_PASSWORD);
    const unfilteredRowCount = await errorReportPage.getTableRowCount();
    expect(unfilteredRowCount, 'The unfiltered Error Report table has an invalid row count.').toBeGreaterThanOrEqual(0);

    await test.step('Table columns match the expected names and order', async () => {
      const actualColumns = await errorReportPage.getTableColumnNames();
      richReport.list('Expected Table Columns', EXPECTED_TABLE_COLUMNS);
      richReport.list('Actual Table Columns', actualColumns);
      expect(
        actualColumns,
        `Error Report column mismatch.\nExpected: [${EXPECTED_TABLE_COLUMNS.join(', ')}]\nActual:   [${actualColumns.join(', ')}]`,
      ).toEqual(EXPECTED_TABLE_COLUMNS);
    });

    await test.step('Every top-filter value returns only matching rows', async () => {
      for (const filter of TOP_FILTERS) {
        const values = await errorReportPage.getTopFilterValues(filter);
        expect(values, `'${filter}' has no available values.`).not.toHaveLength(0);
        richReport.list(`${filter} Values`, values);

        const allValue = values.find((value) => /^all\b/i.test(value));
        const realValues = values.filter((value) => value !== allValue);
        richReport.list(`${filter} Values To Validate`, realValues);

        for (const value of realValues) {
          await errorReportPage.selectTopFilterValue(filter, value);
          await errorReportPage.assertTopFilterResultsMatch(filter, value);

          if (filter === 'Disease state' && value !== allValue) {
            const matchingRows = await errorReportPage.getTableRowCount();
            richReport.fact(`Disease State '${value}'`, `Validated table comparison; rendered rows: ${matchingRows}.`);
            await richReport.screenshot(page, `Disease State '${value}' filtered table validation`, { fullPage: false });
          }

          if (allValue) {
            await errorReportPage.selectTopFilterValue(filter, allValue);
            await errorReportPage.assertTopFilterResultsMatch(filter, allValue);
            await expect
              .poll(() => errorReportPage.getTableRowCount(), { timeout: 120_000 })
              .toBe(unfilteredRowCount);
          }
        }

        if (!realValues.length && allValue) {
          await errorReportPage.selectTopFilterValue(filter, allValue);
          await errorReportPage.assertTopFilterResultsMatch(filter, allValue);
          await expect.poll(() => errorReportPage.getTableRowCount(), { timeout: 120_000 }).toBe(unfilteredRowCount);
        }
        await richReport.screenshot(page, `${filter} filter values validated`, { fullPage: false });
      }
    });
  });

  test('TC03 - Summary Cards Validation for the Operation User @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
    richReport.scenario(
      'Confirms the numbers on the summary cards (Target Lists Sent, Delivered, Missing, Unresolved) always match what is actually listed in the table below them, for the Operation User.',
    );
    addScenarioFacts(richReport, OPERATION_USERNAME);

    await loginAndOpenErrorReport({ loginPage, errorReportPage }, OPERATION_USERNAME, OPERATION_PASSWORD);

    await test.step('Each summary card equals its corresponding table-row count', async () => {
      const rows = await errorReportPage.getTableRowsData();
      const expectedCounts = {
        'Target lists sent': rows.length,
        Delivered: rows.filter((row) => row.Status.trim().toLowerCase() === 'delivered').length,
        Missing: rows.filter((row) => row.Status.trim().toLowerCase() === 'missing').length,
        Unresolved: rows.filter((row) => row.Status.trim().toLowerCase() === 'unresolved').length,
      } as const;

      for (const [card, expectedCount] of Object.entries(expectedCounts) as Array<
        ['Target lists sent' | 'Delivered' | 'Missing' | 'Unresolved', number]
      >) {
        const actualCount = await errorReportPage.getSummaryCardValue(card);
        richReport.fact(`${card} (card vs table)`, `${actualCount} vs ${expectedCount}`);
        expect(
          actualCount,
          `${card} summary card shows ${actualCount}, but the currently filtered Error Report table has ${expectedCount} corresponding row(s).`,
        ).toBe(expectedCount);
      }
      await richReport.screenshot(page, 'Error Report summary cards match table counts', { fullPage: false });
    });
  });

  test('TC04 - Table Filters & Search Validation for the Operation User @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
    richReport.scenario(
      'Confirms every column filter in the Error Report table — both the dropdown options and the search (Contains) box — correctly narrows the table down to only matching records, for the Operation User.',
    );
    addScenarioFacts(richReport, OPERATION_USERNAME);

    await loginAndOpenErrorReport({ loginPage, errorReportPage }, OPERATION_USERNAME, OPERATION_PASSWORD);

    await test.step('Every table dropdown value and Contains value returns only matching records', async () => {
      const filterColumns = await errorReportPage.getTableFilterLabels();
      expect(filterColumns, 'No Error Report table column filters were found.').not.toHaveLength(0);
      richReport.list('Table Filter Columns', filterColumns);

      for (const column of filterColumns) {
        const containsValues = await errorReportPage.getUniqueNonEmptyColumnValues(column);
        await errorReportPage.openTableFilter(column);
        const dropdownValues = await errorReportPage.getTableFilterValues();
        const hasContains = await errorReportPage.hasContainsTableFilter();

        if (dropdownValues.length) {
          richReport.list(`${column} Dropdown Values`, dropdownValues);
          for (const value of dropdownValues) {
            await errorReportPage.openTableFilter(column);
            await errorReportPage.selectTableFilterValue(value);
            await errorReportPage.assertTableColumnMatches(column, value, true);
            const summaryCount = await errorReportPage.getSummaryCountForTableFilter(column, value);
            if (summaryCount !== undefined) {
              richReport.fact(`${column} '${value}' Summary Count`, String(summaryCount));
            }
            await errorReportPage.resetTableFilter(column);
          }
        }

        if (hasContains) {
          if (dropdownValues.length) await errorReportPage.openTableFilter(column);

          if (containsValues.length === 0) {
            richReport.fact(`${column} Contains Search`, 'Skipped — every rendered value is a placeholder for absent data.');
          } else {
            richReport.list(`${column} Contains Values`, containsValues);

            for (const value of containsValues) {
              await errorReportPage.fillContainsTableFilter(value);
              await errorReportPage.assertTableColumnMatches(column, value, false, true);
              await errorReportPage.clearContainsTableFilter();
            }
          }
          await errorReportPage.closeTableFilter(column);
        }

        expect(
          dropdownValues.length > 0 || hasContains,
          `'${column}' filter offers neither dropdown values nor a Contains search.`,
        ).toBe(true);
        await richReport.screenshot(page, `${column} table filter validated`, { fullPage: false });
      }
    });
  });

  test('TC05 - Sidebar Validation for the Operation User @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
    richReport.scenario(
      'Confirms the Light/Dark mode toggle switches themes correctly, and the sidebar can be collapsed and expanded as expected, for the Operation User.',
    );
    addScenarioFacts(richReport, OPERATION_USERNAME);

    await loginAndOpenErrorReport({ loginPage, errorReportPage }, OPERATION_USERNAME, OPERATION_PASSWORD);

    await test.step('Dark Mode toggle switches to the other theme and back', async () => {
      await errorReportPage.assertDarkModeToggleVisible();
      await errorReportPage.toggleDarkModeAndVerify();
      await richReport.screenshot(page, 'Error Report in the alternate theme', { fullPage: false });
      await errorReportPage.toggleDarkModeAndVerify();
      richReport.fact('Dark Mode Toggle', 'The UI switched to the alternate theme and then back successfully.');
    });

    await test.step('Collapse and Expand sidebar controls change and restore the sidebar', async () => {
      const expandedWidth = await errorReportPage.getSidebarWidth();
      await errorReportPage.toggleSidebarCollapse();
      await errorReportPage.assertSidebarCollapsed(expandedWidth);
      await richReport.screenshot(page, 'Error Report sidebar collapsed', { fullPage: false });

      await errorReportPage.toggleSidebarCollapse();
      await errorReportPage.assertSidebarExpanded(expandedWidth);
      richReport.fact('Sidebar Collapse/Expand', 'The sidebar collapsed to icon-only mode and expanded back to its original width.');
    });
  });
});

// ================= Business User Verification =================
//
// Kept only in this file, not in .env - the Business User role isn't one of the credentials the
// rest of the suite is configured to run as, so its login is scoped to this describe block alone.
const BUSINESS_USERNAME = 'testbusiness@gmail.com';
const BUSINESS_PASSWORD = 'test123';

/**
 * Sidebar nav items expected for the Business User role, in on-screen order - verified by live
 * login. Much smaller than the Admin list: no "Vendor Onboarding Form", no "Delivery & Data"
 * section (so no "Data Ingestion" either), and no "Administration" section at all.
 */
const EXPECTED_LEFT_NAVIGATION_PANELS_BUSINESS_USER = [
  'Overview',
  'Operations Home',
  'Campaigns',
  'Tactics',
  'Target Lists',
  'Reporting',
  'Engagement Report',
  'Error Report',
];

test.describe('Business User Verification', () => {
  test('TC01 - Business User Login & Left Navigation Validation @smoke', async ({
    page,
    loginPage,
    errorReportPage,
    richReport,
  }) => {
    richReport.scenario(
      'Confirms the Business User can log in successfully, the Error Report page loads with data, and every item in the left-hand menu appears in the correct order for this role.',
    );
    addScenarioFacts(richReport, BUSINESS_USERNAME);

    await test.step('Log in as Business User and open Error Report', async () => {
      await loginAndOpenErrorReport({ loginPage, errorReportPage }, BUSINESS_USERNAME, BUSINESS_PASSWORD);
      await errorReportPage.assertTableHasData();
      await richReport.screenshot(page, 'Error Report loaded with table data', { fullPage: false });
    });

    await test.step('Left navigation panels match the expected list and order', async () => {
      const actualPanels = await errorReportPage.getSidebarNavItems();
      richReport.list('Expected Left Navigation Panels', EXPECTED_LEFT_NAVIGATION_PANELS_BUSINESS_USER);
      richReport.list('Actual Left Navigation Panels', actualPanels);

      expect(
        actualPanels,
        `Left navigation mismatch.\nExpected: [${EXPECTED_LEFT_NAVIGATION_PANELS_BUSINESS_USER.join(', ')}]\nActual:   [${actualPanels.join(', ')}]`,
      ).toEqual(EXPECTED_LEFT_NAVIGATION_PANELS_BUSINESS_USER);
    });
  });

  test('TC02 - Filters & Table Validation for the Business User @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
    richReport.scenario(
      'Confirms the Error Report table has the correct columns, and that filtering by Vendor, Brand, Disease State, or Show always displays only the matching results, for the Business User.',
    );
    addScenarioFacts(richReport, BUSINESS_USERNAME);

    await loginAndOpenErrorReport({ loginPage, errorReportPage }, BUSINESS_USERNAME, BUSINESS_PASSWORD);
    const unfilteredRowCount = await errorReportPage.getTableRowCount();
    expect(unfilteredRowCount, 'The unfiltered Error Report table has an invalid row count.').toBeGreaterThanOrEqual(0);

    await test.step('Table columns match the expected names and order', async () => {
      const actualColumns = await errorReportPage.getTableColumnNames();
      richReport.list('Expected Table Columns', EXPECTED_TABLE_COLUMNS);
      richReport.list('Actual Table Columns', actualColumns);
      expect(
        actualColumns,
        `Error Report column mismatch.\nExpected: [${EXPECTED_TABLE_COLUMNS.join(', ')}]\nActual:   [${actualColumns.join(', ')}]`,
      ).toEqual(EXPECTED_TABLE_COLUMNS);
    });

    await test.step('Every top-filter value returns only matching rows', async () => {
      for (const filter of TOP_FILTERS) {
        const values = await errorReportPage.getTopFilterValues(filter);
        expect(values, `'${filter}' has no available values.`).not.toHaveLength(0);
        richReport.list(`${filter} Values`, values);

        const allValue = values.find((value) => /^all\b/i.test(value));
        const realValues = values.filter((value) => value !== allValue);
        richReport.list(`${filter} Values To Validate`, realValues);

        for (const value of realValues) {
          await errorReportPage.selectTopFilterValue(filter, value);
          await errorReportPage.assertTopFilterResultsMatch(filter, value);

          if (filter === 'Disease state' && value !== allValue) {
            const matchingRows = await errorReportPage.getTableRowCount();
            richReport.fact(`Disease State '${value}'`, `Validated table comparison; rendered rows: ${matchingRows}.`);
            await richReport.screenshot(page, `Disease State '${value}' filtered table validation`, { fullPage: false });
          }

          if (allValue) {
            await errorReportPage.selectTopFilterValue(filter, allValue);
            await errorReportPage.assertTopFilterResultsMatch(filter, allValue);
            await expect
              .poll(() => errorReportPage.getTableRowCount(), { timeout: 120_000 })
              .toBe(unfilteredRowCount);
          }
        }

        if (!realValues.length && allValue) {
          await errorReportPage.selectTopFilterValue(filter, allValue);
          await errorReportPage.assertTopFilterResultsMatch(filter, allValue);
          await expect.poll(() => errorReportPage.getTableRowCount(), { timeout: 120_000 }).toBe(unfilteredRowCount);
        }
        await richReport.screenshot(page, `${filter} filter values validated`, { fullPage: false });
      }
    });
  });

  test('TC03 - Summary Cards Validation for the Business User @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
    richReport.scenario(
      'Confirms the numbers on the summary cards (Target Lists Sent, Delivered, Missing, Unresolved) always match what is actually listed in the table below them, for the Business User.',
    );
    addScenarioFacts(richReport, BUSINESS_USERNAME);

    await loginAndOpenErrorReport({ loginPage, errorReportPage }, BUSINESS_USERNAME, BUSINESS_PASSWORD);

    await test.step('Each summary card equals its corresponding table-row count', async () => {
      const rows = await errorReportPage.getTableRowsData();
      const expectedCounts = {
        'Target lists sent': rows.length,
        Delivered: rows.filter((row) => row.Status.trim().toLowerCase() === 'delivered').length,
        Missing: rows.filter((row) => row.Status.trim().toLowerCase() === 'missing').length,
        Unresolved: rows.filter((row) => row.Status.trim().toLowerCase() === 'unresolved').length,
      } as const;

      for (const [card, expectedCount] of Object.entries(expectedCounts) as Array<
        ['Target lists sent' | 'Delivered' | 'Missing' | 'Unresolved', number]
      >) {
        const actualCount = await errorReportPage.getSummaryCardValue(card);
        richReport.fact(`${card} (card vs table)`, `${actualCount} vs ${expectedCount}`);
        expect(
          actualCount,
          `${card} summary card shows ${actualCount}, but the currently filtered Error Report table has ${expectedCount} corresponding row(s).`,
        ).toBe(expectedCount);
      }
      await richReport.screenshot(page, 'Error Report summary cards match table counts', { fullPage: false });
    });
  });

  test('TC04 - Table Filters & Search Validation for the Business User @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
    richReport.scenario(
      'Confirms every column filter in the Error Report table — both the dropdown options and the search (Contains) box — correctly narrows the table down to only matching records, for the Business User.',
    );
    addScenarioFacts(richReport, BUSINESS_USERNAME);

    await loginAndOpenErrorReport({ loginPage, errorReportPage }, BUSINESS_USERNAME, BUSINESS_PASSWORD);

    await test.step('Every table dropdown value and Contains value returns only matching records', async () => {
      const filterColumns = await errorReportPage.getTableFilterLabels();
      expect(filterColumns, 'No Error Report table column filters were found.').not.toHaveLength(0);
      richReport.list('Table Filter Columns', filterColumns);

      for (const column of filterColumns) {
        const containsValues = await errorReportPage.getUniqueNonEmptyColumnValues(column);
        await errorReportPage.openTableFilter(column);
        const dropdownValues = await errorReportPage.getTableFilterValues();
        const hasContains = await errorReportPage.hasContainsTableFilter();

        if (dropdownValues.length) {
          richReport.list(`${column} Dropdown Values`, dropdownValues);
          for (const value of dropdownValues) {
            await errorReportPage.openTableFilter(column);
            await errorReportPage.selectTableFilterValue(value);
            await errorReportPage.assertTableColumnMatches(column, value, true);
            const summaryCount = await errorReportPage.getSummaryCountForTableFilter(column, value);
            if (summaryCount !== undefined) {
              richReport.fact(`${column} '${value}' Summary Count`, String(summaryCount));
            }
            await errorReportPage.resetTableFilter(column);
          }
        }

        if (hasContains) {
          if (dropdownValues.length) await errorReportPage.openTableFilter(column);

          if (containsValues.length === 0) {
            richReport.fact(`${column} Contains Search`, 'Skipped — every rendered value is a placeholder for absent data.');
          } else {
            richReport.list(`${column} Contains Values`, containsValues);

            for (const value of containsValues) {
              await errorReportPage.fillContainsTableFilter(value);
              await errorReportPage.assertTableColumnMatches(column, value, false, true);
              await errorReportPage.clearContainsTableFilter();
            }
          }
          await errorReportPage.closeTableFilter(column);
        }

        expect(
          dropdownValues.length > 0 || hasContains,
          `'${column}' filter offers neither dropdown values nor a Contains search.`,
        ).toBe(true);
        await richReport.screenshot(page, `${column} table filter validated`, { fullPage: false });
      }
    });
  });

  test('TC05 - Sidebar Validation for the Business User @smoke', async ({ page, loginPage, errorReportPage, richReport }) => {
    richReport.scenario(
      'Confirms the Light/Dark mode toggle switches themes correctly, and the sidebar can be collapsed and expanded as expected, for the Business User.',
    );
    addScenarioFacts(richReport, BUSINESS_USERNAME);

    await loginAndOpenErrorReport({ loginPage, errorReportPage }, BUSINESS_USERNAME, BUSINESS_PASSWORD);

    await test.step('Dark Mode toggle switches to the other theme and back', async () => {
      await errorReportPage.assertDarkModeToggleVisible();
      await errorReportPage.toggleDarkModeAndVerify();
      await richReport.screenshot(page, 'Error Report in the alternate theme', { fullPage: false });
      await errorReportPage.toggleDarkModeAndVerify();
      richReport.fact('Dark Mode Toggle', 'The UI switched to the alternate theme and then back successfully.');
    });

    await test.step('Collapse and Expand sidebar controls change and restore the sidebar', async () => {
      const expandedWidth = await errorReportPage.getSidebarWidth();
      await errorReportPage.toggleSidebarCollapse();
      await errorReportPage.assertSidebarCollapsed(expandedWidth);
      await richReport.screenshot(page, 'Error Report sidebar collapsed', { fullPage: false });

      await errorReportPage.toggleSidebarCollapse();
      await errorReportPage.assertSidebarExpanded(expandedWidth);
      richReport.fact('Sidebar Collapse/Expand', 'The sidebar collapsed to icon-only mode and expanded back to its original width.');
    });
  });
});
