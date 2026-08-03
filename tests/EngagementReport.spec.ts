import { test, expect } from '../fixtures/page-fixtures';
import { DROPDOWN_FILTERS, GROUP_BY_OPTIONS, type DropdownFilterLabel, type GroupByOption } from '../pages/engagementReport.page';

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

// Read live from the filter bar on 2026-08-03 and stored as the known-good baseline - these 6
// labels (Activity start/end + the 4 dropdown filters) render unconditionally, regardless of
// whether the page has any engagement activity data, so this comparison is active today.
const EXPECTED_FILTER_LABELS: string[] = ['Activity start', 'Activity end', 'Vendor', 'Brand', 'Disease state', 'Activity code'];

// Read live from the summary card grid on 2026-08-03 and stored as the known-good baseline - these
// 5 cards render unconditionally (showing 0 rather than disappearing when there's no data), so this
// comparison is active today too.
const EXPECTED_SUMMARY_CARD_LABELS: string[] = [
  'Total activities',
  'Distinct campaigns',
  'Distinct brands',
  'Distinct disease states',
  'Distinct vendors',
];

/**
 * Confirms the main table (Grouped-by-<X>) has at least one real column for this Group By state -
 * fails with a plain-language reason when the environment has no engagement activity data yet.
 * Deliberately a presence check, not an exact name/order match against a hardcoded list: once real
 * data exists, any non-empty column set is treated as correct.
 */
function assertMainTableColumns(actualColumns: string[], groupByOption: GroupByOption): void {
  expect(
    actualColumns.length,
    `No table columns are displayed when grouped by ${groupByOption}, because the environment currently has no engagement activity data.`,
  ).toBeGreaterThan(0);
}

/**
 * Confirms a dropdown filter has at least one real, selectable value beyond its catch-all "All ..."
 * entry - fails with a plain-language reason when it doesn't, since that means no engagement
 * activity data exists yet. Deliberately a presence check, not a click-through-and-verify-narrowing
 * check: once at least one real value exists, that's treated as correct.
 */
function assertDropdownHasSelectableValue(label: DropdownFilterLabel, allOptionLabel: string, selectableValues: string[]): void {
  expect(
    selectableValues.length,
    `The '${label}' dropdown contains only the '${allOptionLabel}' option because no data is available yet.`,
  ).toBeGreaterThan(0);
}

test('TC01 - Verify the Engagement Report page loads successfully @smoke', async ({
  page,
  loginPage,
  engagementReportPage,
  richReport,
}) => {
  richReport.scenario(
    'Log in as the Admin user, navigate to the Engagement Report page from the left-side navigation, verify it ' +
      'loads successfully, and confirm the main table actually has data - which fails today with a clear reason, ' +
      'since this environment currently has zero engagement activity records at any date range (confirmed ' +
      'directly against the API).',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in as the Admin user', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  await test.step('Navigate to the Engagement Report page from the left-side navigation', async () => {
    await engagementReportPage.goto();
    await richReport.screenshot(page, 'Engagement Report - Page Loaded', { fullPage: false });
  });

  await test.step('Verify the page loaded successfully', async () => {
    await expect(page.getByRole('heading', { name: 'Engagement Report', exact: true })).toBeVisible();
    richReport.fact('Page Load', 'PASSED - Engagement Report page loaded successfully.');
  });

  await test.step('Verify the main table contains data', async () => {
    const rowCount = await engagementReportPage.getMainTableRowCount();
    expect(
      rowCount,
      'No records are displayed because the environment currently has no engagement activity data.',
    ).toBeGreaterThan(0);
    richReport.fact('Main Table Row Count', String(rowCount));
  });
});

test('TC02 - Verify the Engagement Report table columns @smoke', async ({
  page,
  loginPage,
  engagementReportPage,
  richReport,
}) => {
  richReport.scenario(
    "Read the Engagement Report's actual filter bar labels and summary card labels live from the UI on every " +
      'run, and compare each - in order - against a known-good expected list; both render unconditionally, so ' +
      'these comparisons are active regardless of data. Then confirm the main table actually has columns for ' +
      'each of the 5 Group By states, which fails today with a clear reason, since none of them have real data yet.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and navigate to the Engagement Report page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await engagementReportPage.goto();
  });

  await test.step('Filter bar labels match the expected set, in order', async () => {
    const actualLabels = await engagementReportPage.getFilterBarLabelTexts();

    richReport.fact('Actual Filter Labels', actualLabels.join(', '));
    await richReport.screenshot(page, 'Engagement Report - Filter Bar', { fullPage: false });

    expect(
      actualLabels,
      `Engagement Report filter labels do not match the expected set, or are out of order.\n` +
        `Expected: [${EXPECTED_FILTER_LABELS.join(', ')}]\nActual:   [${actualLabels.join(', ')}]`,
    ).toEqual(EXPECTED_FILTER_LABELS);
  });

  await test.step('Summary card labels match the expected set, in order', async () => {
    const actualLabels = await engagementReportPage.getSummaryCardLabelTexts();

    richReport.fact('Actual Summary Card Labels', actualLabels.join(', '));
    await richReport.screenshot(page, 'Engagement Report - Summary Cards', { fullPage: false });

    expect(
      actualLabels,
      `Engagement Report summary card labels do not match the expected set, or are out of order.\n` +
        `Expected: [${EXPECTED_SUMMARY_CARD_LABELS.join(', ')}]\nActual:   [${actualLabels.join(', ')}]`,
    ).toEqual(EXPECTED_SUMMARY_CARD_LABELS);
  });

  for (const groupByOption of GROUP_BY_OPTIONS) {
    await test.step(`Read the main table's actual column headers when grouped by ${groupByOption}`, async () => {
      await engagementReportPage.selectGroupBy(groupByOption);

      // Confirms the table actually switched to this Group By state before trusting its columns -
      // otherwise a slow re-render could be caught mid-transition and read the previous state's
      // columns under this option's label.
      const heading = await engagementReportPage.getGroupedByHeadingText();
      expect(heading, `Selecting Group by '${groupByOption}' did not update the main table's heading.`).toBe(
        `Grouped by ${groupByOption}`,
      );

      const actualColumns = await engagementReportPage.getMainTableColumnHeaders();

      richReport.fact(
        `Actual Main Table Columns Found (Grouped by ${groupByOption})`,
        actualColumns.length ? actualColumns.join(', ') : '(none - the table is currently empty, so no columns render)',
      );
      await richReport.screenshot(page, `Engagement Report - Main Table (Grouped by ${groupByOption})`, { fullPage: false });

      assertMainTableColumns(actualColumns, groupByOption);
    });
  }
});

test('TC03 - Verify all dropdown filter values on the Engagement Report page @smoke', async ({
  page,
  loginPage,
  engagementReportPage,
  richReport,
}) => {
  richReport.scenario(
    'For every dropdown filter on the Engagement Report page (Vendor, Brand, Disease state, Activity code), ' +
      'read every available value live from the UI on every run - never hardcoded - and confirm at least one ' +
      'real, selectable value exists beyond the catch-all "All ..." entry. Each dropdown fails today with a ' +
      'clear reason, since none of them currently offer anything beyond that catch-all entry.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and navigate to the Engagement Report page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await engagementReportPage.goto();
  });

  for (const label of DROPDOWN_FILTERS) {
    await test.step(`Read every '${label}' dropdown value live from the UI`, async () => {
      await engagementReportPage.openCustomDropdown(label);
      const optionTexts = await engagementReportPage.getCustomDropdownOptionTexts();
      expect(optionTexts.length, `'${label}' dropdown did not open with any options.`).toBeGreaterThan(0);

      // Index 0 is always the catch-all "All ..." entry; everything after it is a real, selectable value.
      const allOptionLabel = optionTexts[0];
      const selectableValues = optionTexts.slice(1);

      richReport.fact(
        `${label} Dropdown Values`,
        selectableValues.length ? optionTexts.join(', ') : `${allOptionLabel} (no other values are available yet)`,
      );
      await richReport.screenshot(page, `Engagement Report - ${label} Dropdown Values`, { fullPage: false });
      await engagementReportPage.closeCustomDropdown();

      assertDropdownHasSelectableValue(label, allOptionLabel, selectableValues);
    });
  }
});

test('TC04 - Verify Dark Mode toggle and Sidebar Collapse/Expand on the Engagement Report page @smoke', async ({
  page,
  loginPage,
  engagementReportPage,
  richReport,
}) => {
  richReport.scenario(
    "Verify the header's Dark Mode toggle correctly switches the UI theme, and the sidebar's Collapse/Expand " +
      'button correctly resizes the sidebar while every navigation panel (icon + label) stays visible ' +
      'throughout, on the Engagement Report page.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and navigate to the Engagement Report page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await engagementReportPage.goto();
  });

  await test.step('Dark Mode toggle switches the UI theme correctly', async () => {
    await engagementReportPage.assertDarkModeToggleVisible();

    await engagementReportPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Engagement Report - Dark Mode Toggled On', { fullPage: false });

    await engagementReportPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Engagement Report - Dark Mode Toggled Back Off', { fullPage: false });

    richReport.highlight('Dark Mode Toggle', { Result: 'Switching between Light and Dark themes updates the UI correctly.' }, 'success');
  });

  await test.step('Collapse/Expand sidebar button works correctly', async () => {
    const widthExpanded = await engagementReportPage.getSidebarWidth();

    await engagementReportPage.toggleSidebarCollapse();
    await engagementReportPage.assertSidebarCollapsed(widthExpanded);
    richReport.fact('Collapse Button - First Click', 'The sidebar collapsed to a narrower, icon-only width, and every sidebar panel remained visible.');
    await richReport.screenshot(page, 'Engagement Report - Sidebar Collapsed', { fullPage: false });

    await engagementReportPage.toggleSidebarCollapse();
    await engagementReportPage.assertSidebarExpanded(widthExpanded);
    richReport.fact('Collapse Button - Second Click', 'The sidebar expanded back to its original width, and every sidebar panel remained visible.');
    await richReport.screenshot(page, 'Engagement Report - Sidebar Expanded', { fullPage: false });

    richReport.highlight(
      'Sidebar Collapse/Expand',
      { Result: 'Collapsing and expanding the sidebar both work correctly, and every sidebar panel stays visible throughout.' },
      'success',
    );
  });
});

// ================= Engagement Report – Operation User Verification =================
//
// Kept only in this file, not in .env - the Operation User role isn't one of the credentials the
// rest of the suite is configured to run as, so its login is scoped to this describe block alone.
// Confirmed by live login: every control this page needs (date filters, the 4 dropdowns, Search
// campaign, Group By, Refresh, Dark Mode toggle, sidebar Collapse/Expand) is present and enabled
// identically to Admin - no permission-based differences exist on this specific page for this role
// - so these 4 test cases reuse the exact same logic as the Admin versions above, just under this
// role's own login.
const OPERATION_USERNAME = 'testoperation@gmail.com';
const OPERATION_PASSWORD = 'test1234';

test.describe('Operation User Verification', () => {
  test('TC01 - Verify the Engagement Report page loads successfully for the Operation User @smoke', async ({
    page,
    loginPage,
    engagementReportPage,
    richReport,
  }) => {
    richReport.scenario(
      'Log in as the Operation User, navigate to the Engagement Report page from the left-side navigation, ' +
        'verify it loads successfully, and confirm the main table actually has data - which fails today with a ' +
        'clear reason, since this environment currently has zero engagement activity records at any date range ' +
        '(confirmed directly against the API).',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as the Operation User', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
    });

    await test.step('Navigate to the Engagement Report page from the left-side navigation', async () => {
      await engagementReportPage.goto();
      await richReport.screenshot(page, 'Engagement Report - Page Loaded (Operation User)', { fullPage: false });
    });

    await test.step('Verify the page loaded successfully', async () => {
      await expect(page.getByRole('heading', { name: 'Engagement Report', exact: true })).toBeVisible();
      richReport.fact('Page Load', 'PASSED - Engagement Report page loaded successfully for the Operation User.');
    });

    await test.step('Verify the main table contains data', async () => {
      const rowCount = await engagementReportPage.getMainTableRowCount();
      expect(
        rowCount,
        'No records are displayed because the environment currently has no engagement activity data.',
      ).toBeGreaterThan(0);
      richReport.fact('Main Table Row Count', String(rowCount));
    });
  });

  test('TC02 - Verify the Engagement Report table columns for the Operation User @smoke', async ({
    page,
    loginPage,
    engagementReportPage,
    richReport,
  }) => {
    richReport.scenario(
      "Read the Engagement Report's actual filter bar labels and summary card labels live from the UI on every " +
        'run, and compare each - in order - against the same known-good expected list used for Admin, confirming ' +
        'this role sees an identical page contract. Then confirm the main table actually has columns for each ' +
        'of the 5 Group By states, which fails today with a clear reason, since none of them have real data yet.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in and navigate to the Engagement Report page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await engagementReportPage.goto();
    });

    await test.step('Filter bar labels match the expected set, in order', async () => {
      const actualLabels = await engagementReportPage.getFilterBarLabelTexts();

      richReport.fact('Actual Filter Labels', actualLabels.join(', '));
      await richReport.screenshot(page, 'Engagement Report - Filter Bar (Operation User)', { fullPage: false });

      expect(
        actualLabels,
        `Engagement Report filter labels do not match the expected set, or are out of order, for the Operation User.\n` +
          `Expected: [${EXPECTED_FILTER_LABELS.join(', ')}]\nActual:   [${actualLabels.join(', ')}]`,
      ).toEqual(EXPECTED_FILTER_LABELS);
    });

    await test.step('Summary card labels match the expected set, in order', async () => {
      const actualLabels = await engagementReportPage.getSummaryCardLabelTexts();

      richReport.fact('Actual Summary Card Labels', actualLabels.join(', '));
      await richReport.screenshot(page, 'Engagement Report - Summary Cards (Operation User)', { fullPage: false });

      expect(
        actualLabels,
        `Engagement Report summary card labels do not match the expected set, or are out of order, for the Operation User.\n` +
          `Expected: [${EXPECTED_SUMMARY_CARD_LABELS.join(', ')}]\nActual:   [${actualLabels.join(', ')}]`,
      ).toEqual(EXPECTED_SUMMARY_CARD_LABELS);
    });

    for (const groupByOption of GROUP_BY_OPTIONS) {
      await test.step(`Read the main table's actual column headers when grouped by ${groupByOption}`, async () => {
        await engagementReportPage.selectGroupBy(groupByOption);

        const heading = await engagementReportPage.getGroupedByHeadingText();
        expect(heading, `Selecting Group by '${groupByOption}' did not update the main table's heading.`).toBe(
          `Grouped by ${groupByOption}`,
        );

        const actualColumns = await engagementReportPage.getMainTableColumnHeaders();

        richReport.fact(
          `Actual Main Table Columns Found (Grouped by ${groupByOption})`,
          actualColumns.length ? actualColumns.join(', ') : '(none - the table is currently empty, so no columns render)',
        );
        await richReport.screenshot(
          page,
          `Engagement Report - Main Table (Grouped by ${groupByOption}, Operation User)`,
          { fullPage: false },
        );

        assertMainTableColumns(actualColumns, groupByOption);
      });
    }
  });

  test('TC03 - Verify all dropdown filter values on the Engagement Report page for the Operation User @smoke', async ({
    page,
    loginPage,
    engagementReportPage,
    richReport,
  }) => {
    richReport.scenario(
      'For every dropdown filter on the Engagement Report page (Vendor, Brand, Disease state, Activity code), ' +
        'read every available value live from the UI on every run - never hardcoded - confirming the Operation ' +
        'User has the same dropdown access as Admin. Each dropdown fails today with a clear reason, since none ' +
        'of them currently offer anything beyond the catch-all "All ..." entry.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in and navigate to the Engagement Report page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await engagementReportPage.goto();
    });

    for (const label of DROPDOWN_FILTERS) {
      await test.step(`Read every '${label}' dropdown value live from the UI`, async () => {
        await engagementReportPage.openCustomDropdown(label);
        const optionTexts = await engagementReportPage.getCustomDropdownOptionTexts();
        expect(optionTexts.length, `'${label}' dropdown did not open with any options.`).toBeGreaterThan(0);

        const allOptionLabel = optionTexts[0];
        const selectableValues = optionTexts.slice(1);

        richReport.fact(
          `${label} Dropdown Values`,
          selectableValues.length ? optionTexts.join(', ') : `${allOptionLabel} (no other values are available yet)`,
        );
        await richReport.screenshot(page, `Engagement Report - ${label} Dropdown Values (Operation User)`, { fullPage: false });
        await engagementReportPage.closeCustomDropdown();

        assertDropdownHasSelectableValue(label, allOptionLabel, selectableValues);
      });
    }
  });

  test('TC04 - Verify Dark Mode toggle and Sidebar Collapse/Expand on the Engagement Report page for the Operation User @smoke', async ({
    page,
    loginPage,
    engagementReportPage,
    richReport,
  }) => {
    richReport.scenario(
      "Verify the header's Dark Mode toggle correctly switches the UI theme, and the sidebar's Collapse/Expand " +
        'button correctly resizes the sidebar while every navigation panel (icon + label) stays visible ' +
        'throughout, on the Engagement Report page, for the Operation User.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in and navigate to the Engagement Report page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await engagementReportPage.goto();
    });

    await test.step('Dark Mode toggle switches the UI theme correctly', async () => {
      await engagementReportPage.assertDarkModeToggleVisible();

      await engagementReportPage.toggleDarkModeAndVerify();
      await richReport.screenshot(page, 'Engagement Report - Dark Mode Toggled On (Operation User)', { fullPage: false });

      await engagementReportPage.toggleDarkModeAndVerify();
      await richReport.screenshot(page, 'Engagement Report - Dark Mode Toggled Back Off (Operation User)', { fullPage: false });

      richReport.highlight(
        'Dark Mode Toggle - Operation User',
        { Result: 'Switching between Light and Dark themes updates the UI correctly.' },
        'success',
      );
    });

    await test.step('Collapse/Expand sidebar button works correctly', async () => {
      const widthExpanded = await engagementReportPage.getSidebarWidth();

      await engagementReportPage.toggleSidebarCollapse();
      await engagementReportPage.assertSidebarCollapsed(widthExpanded);
      richReport.fact('Collapse Button - First Click', 'The sidebar collapsed to a narrower, icon-only width, and every sidebar panel remained visible.');
      await richReport.screenshot(page, 'Engagement Report - Sidebar Collapsed (Operation User)', { fullPage: false });

      await engagementReportPage.toggleSidebarCollapse();
      await engagementReportPage.assertSidebarExpanded(widthExpanded);
      richReport.fact('Collapse Button - Second Click', 'The sidebar expanded back to its original width, and every sidebar panel remained visible.');
      await richReport.screenshot(page, 'Engagement Report - Sidebar Expanded (Operation User)', { fullPage: false });

      richReport.highlight(
        'Sidebar Collapse/Expand - Operation User',
        { Result: 'Collapsing and expanding the sidebar both work correctly, and every sidebar panel stays visible throughout.' },
        'success',
      );
    });
  });
});

// ================= Engagement Report – Business User Verification =================
//
// Kept only in this file, not in .env - the Business User role isn't one of the credentials the
// rest of the suite is configured to run as, so its login is scoped to this describe block alone.
// Confirmed by live login: every control this page needs (date filters, the 4 dropdowns, Search
// campaign, Group By, Refresh, Dark Mode toggle, sidebar Collapse/Expand) is present and enabled
// identically to Admin - no permission-based differences exist on this specific page for this role
// - so these 4 test cases reuse the exact same logic as the Admin versions above, just under this
// role's own login.
const BUSINESS_USERNAME = 'testbusiness@gmail.com';
const BUSINESS_PASSWORD = 'test123';

test.describe('Business User Verification', () => {
  test('TC01 - Verify the Engagement Report page loads successfully for the Business User @smoke', async ({
    page,
    loginPage,
    engagementReportPage,
    richReport,
  }) => {
    richReport.scenario(
      'Log in as the Business User, navigate to the Engagement Report page from the left-side navigation, ' +
        'verify it loads successfully, and confirm the main table actually has data - which fails today with a ' +
        'clear reason, since this environment currently has zero engagement activity records at any date range ' +
        '(confirmed directly against the API).',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as the Business User', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
    });

    await test.step('Navigate to the Engagement Report page from the left-side navigation', async () => {
      await engagementReportPage.goto();
      await richReport.screenshot(page, 'Engagement Report - Page Loaded (Business User)', { fullPage: false });
    });

    await test.step('Verify the page loaded successfully', async () => {
      await expect(page.getByRole('heading', { name: 'Engagement Report', exact: true })).toBeVisible();
      richReport.fact('Page Load', 'PASSED - Engagement Report page loaded successfully for the Business User.');
    });

    await test.step('Verify the main table contains data', async () => {
      const rowCount = await engagementReportPage.getMainTableRowCount();
      expect(
        rowCount,
        'No records are displayed because the environment currently has no engagement activity data.',
      ).toBeGreaterThan(0);
      richReport.fact('Main Table Row Count', String(rowCount));
    });
  });

  test('TC02 - Verify the Engagement Report table columns for the Business User @smoke', async ({
    page,
    loginPage,
    engagementReportPage,
    richReport,
  }) => {
    richReport.scenario(
      "Read the Engagement Report's actual filter bar labels and summary card labels live from the UI on every " +
        'run, and compare each - in order - against the same known-good expected list used for Admin, confirming ' +
        'this role sees an identical page contract. Then confirm the main table actually has columns for each ' +
        'of the 5 Group By states, which fails today with a clear reason, since none of them have real data yet.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in and navigate to the Engagement Report page', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await engagementReportPage.goto();
    });

    await test.step('Filter bar labels match the expected set, in order', async () => {
      const actualLabels = await engagementReportPage.getFilterBarLabelTexts();

      richReport.fact('Actual Filter Labels', actualLabels.join(', '));
      await richReport.screenshot(page, 'Engagement Report - Filter Bar (Business User)', { fullPage: false });

      expect(
        actualLabels,
        `Engagement Report filter labels do not match the expected set, or are out of order, for the Business User.\n` +
          `Expected: [${EXPECTED_FILTER_LABELS.join(', ')}]\nActual:   [${actualLabels.join(', ')}]`,
      ).toEqual(EXPECTED_FILTER_LABELS);
    });

    await test.step('Summary card labels match the expected set, in order', async () => {
      const actualLabels = await engagementReportPage.getSummaryCardLabelTexts();

      richReport.fact('Actual Summary Card Labels', actualLabels.join(', '));
      await richReport.screenshot(page, 'Engagement Report - Summary Cards (Business User)', { fullPage: false });

      expect(
        actualLabels,
        `Engagement Report summary card labels do not match the expected set, or are out of order, for the Business User.\n` +
          `Expected: [${EXPECTED_SUMMARY_CARD_LABELS.join(', ')}]\nActual:   [${actualLabels.join(', ')}]`,
      ).toEqual(EXPECTED_SUMMARY_CARD_LABELS);
    });

    for (const groupByOption of GROUP_BY_OPTIONS) {
      await test.step(`Read the main table's actual column headers when grouped by ${groupByOption}`, async () => {
        await engagementReportPage.selectGroupBy(groupByOption);

        const heading = await engagementReportPage.getGroupedByHeadingText();
        expect(heading, `Selecting Group by '${groupByOption}' did not update the main table's heading.`).toBe(
          `Grouped by ${groupByOption}`,
        );

        const actualColumns = await engagementReportPage.getMainTableColumnHeaders();

        richReport.fact(
          `Actual Main Table Columns Found (Grouped by ${groupByOption})`,
          actualColumns.length ? actualColumns.join(', ') : '(none - the table is currently empty, so no columns render)',
        );
        await richReport.screenshot(
          page,
          `Engagement Report - Main Table (Grouped by ${groupByOption}, Business User)`,
          { fullPage: false },
        );

        assertMainTableColumns(actualColumns, groupByOption);
      });
    }
  });

  test('TC03 - Verify all dropdown filter values on the Engagement Report page for the Business User @smoke', async ({
    page,
    loginPage,
    engagementReportPage,
    richReport,
  }) => {
    richReport.scenario(
      'For every dropdown filter on the Engagement Report page (Vendor, Brand, Disease state, Activity code), ' +
        'read every available value live from the UI on every run - never hardcoded - confirming the Business ' +
        'User has the same dropdown access as Admin. Each dropdown fails today with a clear reason, since none ' +
        'of them currently offer anything beyond the catch-all "All ..." entry.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in and navigate to the Engagement Report page', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await engagementReportPage.goto();
    });

    for (const label of DROPDOWN_FILTERS) {
      await test.step(`Read every '${label}' dropdown value live from the UI`, async () => {
        await engagementReportPage.openCustomDropdown(label);
        const optionTexts = await engagementReportPage.getCustomDropdownOptionTexts();
        expect(optionTexts.length, `'${label}' dropdown did not open with any options.`).toBeGreaterThan(0);

        const allOptionLabel = optionTexts[0];
        const selectableValues = optionTexts.slice(1);

        richReport.fact(
          `${label} Dropdown Values`,
          selectableValues.length ? optionTexts.join(', ') : `${allOptionLabel} (no other values are available yet)`,
        );
        await richReport.screenshot(page, `Engagement Report - ${label} Dropdown Values (Business User)`, { fullPage: false });
        await engagementReportPage.closeCustomDropdown();

        assertDropdownHasSelectableValue(label, allOptionLabel, selectableValues);
      });
    }
  });

  test('TC04 - Verify Dark Mode toggle and Sidebar Collapse/Expand on the Engagement Report page for the Business User @smoke', async ({
    page,
    loginPage,
    engagementReportPage,
    richReport,
  }) => {
    richReport.scenario(
      "Verify the header's Dark Mode toggle correctly switches the UI theme, and the sidebar's Collapse/Expand " +
        'button correctly resizes the sidebar while every navigation panel (icon + label) stays visible ' +
        'throughout, on the Engagement Report page, for the Business User.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in and navigate to the Engagement Report page', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await engagementReportPage.goto();
    });

    await test.step('Dark Mode toggle switches the UI theme correctly', async () => {
      await engagementReportPage.assertDarkModeToggleVisible();

      await engagementReportPage.toggleDarkModeAndVerify();
      await richReport.screenshot(page, 'Engagement Report - Dark Mode Toggled On (Business User)', { fullPage: false });

      await engagementReportPage.toggleDarkModeAndVerify();
      await richReport.screenshot(page, 'Engagement Report - Dark Mode Toggled Back Off (Business User)', { fullPage: false });

      richReport.highlight(
        'Dark Mode Toggle - Business User',
        { Result: 'Switching between Light and Dark themes updates the UI correctly.' },
        'success',
      );
    });

    await test.step('Collapse/Expand sidebar button works correctly', async () => {
      const widthExpanded = await engagementReportPage.getSidebarWidth();

      await engagementReportPage.toggleSidebarCollapse();
      await engagementReportPage.assertSidebarCollapsed(widthExpanded);
      richReport.fact('Collapse Button - First Click', 'The sidebar collapsed to a narrower, icon-only width, and every sidebar panel remained visible.');
      await richReport.screenshot(page, 'Engagement Report - Sidebar Collapsed (Business User)', { fullPage: false });

      await engagementReportPage.toggleSidebarCollapse();
      await engagementReportPage.assertSidebarExpanded(widthExpanded);
      richReport.fact('Collapse Button - Second Click', 'The sidebar expanded back to its original width, and every sidebar panel remained visible.');
      await richReport.screenshot(page, 'Engagement Report - Sidebar Expanded (Business User)', { fullPage: false });

      richReport.highlight(
        'Sidebar Collapse/Expand - Business User',
        { Result: 'Collapsing and expanding the sidebar both work correctly, and every sidebar panel stays visible throughout.' },
        'success',
      );
    });
  });
});
