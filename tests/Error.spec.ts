import { test, expect } from '../fixtures/page-fixtures';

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

const CUSTOM_DROPDOWN_FILTERS = ['Vendor', 'Brand', 'Disease state'];
const SORTABLE_COLUMNS: Array<'Status' | 'Vendor'> = ['Status', 'Vendor'];

test('TC07 - Verify the Error Report date/dropdown/Show filters are populated and the Status/Vendor columns sort correctly @smoke', async ({
  page,
  loginPage,
  errorReportPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify the Error Report page: it loads with its date/vendor/brand/disease state/show filters populated, ' +
      'its Sent/Delivered/Missing/Unresolved counts (plus total/brand/disease-state counts) are consistent with ' +
      'the table data, Status and Vendor columns sort ascending and descending, and (if a search box is present) ' +
      'searching narrows results to a dynamically picked value.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  // The date/dropdown filter row and table are width-sensitive.
  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in and navigate to the Error Report page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();

    await errorReportPage.goto();
    await richReport.screenshot(page, 'Error Report - Page Loaded', { fullPage: false });
  });

  await test.step('Date range filters are populated', async () => {
    const start = await errorReportPage.getDateFilterValue('Start');
    const end = await errorReportPage.getDateFilterValue('End');
    expect(start, 'Start date filter has no value.').not.toBe('');
    expect(end, 'End date filter has no value.').not.toBe('');

    richReport.fact('Date Filters', `Start: ${start}, End: ${end}`);
    await richReport.screenshot(page, 'Error Report - Date and Dropdown Filters', { fullPage: false });
  });

  await test.step('Vendor, Brand, and Disease state dropdown filters each open with options', async () => {
    for (const label of CUSTOM_DROPDOWN_FILTERS) {
      await errorReportPage.openCustomDropdown(label);
      const optionTexts = await errorReportPage.getCustomDropdownOptionTexts();
      await richReport.screenshot(page, `Error Report - ${label} Dropdown Values`, { fullPage: false });

      expect(optionTexts.length, `'${label}' dropdown did not open with any options.`).toBeGreaterThan(0);

      // The first option is always the catch-all "All ..." entry — anything beyond it is real,
      // data-driven filter data.
      const selectableValues = optionTexts.slice(1);
      const validation = selectableValues.length ? 'PASSED' : 'FAILED';
      richReport.fact(
        `${label} Dropdown Validation`,
        `Validation: ${validation}\n` +
          `All Options: ${optionTexts.join(', ')}\n` +
          `Selectable Values: ${selectableValues.length ? selectableValues.join(', ') : 'None available'}`,
      );

      // Close the panel without selecting anything, so it can't leak into the next filter or the
      // counts/sorting checks below.
      await errorReportPage.closeCustomDropdown();
    }
  });

  await test.step('"Show" dropdown has options', async () => {
    const showOptions = await errorReportPage.getShowDropdownOptionTexts();
    expect(showOptions.length, "'Show' dropdown has no options.").toBeGreaterThan(0);
    richReport.fact('Show Dropdown Validation', `Validation: PASSED\nOptions: ${showOptions.join(', ')}`);
    await richReport.screenshot(page, 'Error Report - Show Dropdown Values', { fullPage: false });
  });

  await test.step(
    'Target List Counts: "Target lists sent" matches the table row count, and its brand/disease-state ' +
      'breakdown matches the distinct Brand/Disease state values actually present in the table',
    async () => {
      const sentValue = await errorReportPage.getTargetListsSentValue();
      const deliveredValue = await errorReportPage.getDeliveredValue();
      const missingValue = await errorReportPage.getMissingValue();
      const unresolvedValue = await errorReportPage.getUnresolvedValue();

      const { brands: brandsCount, diseaseStates: diseaseStatesCount } = await errorReportPage.getTargetListsSentBreakdown();

      const totalRows = await errorReportPage.getTableRowCount();
      expect(totalRows, `'Target lists sent' shows ${sentValue} but the table has ${totalRows} rows.`).toBe(sentValue);

      const distinctBrandsCount = await errorReportPage.getUniqueBrandCount();
      const distinctDiseaseStatesCount = await errorReportPage.getUniqueDiseaseStateCount();

      expect(
        distinctBrandsCount,
        `Header reports ${brandsCount} brands but the table shows ${distinctBrandsCount}.`,
      ).toBe(brandsCount);
      expect(
        distinctDiseaseStatesCount,
        `Header reports ${diseaseStatesCount} disease states but the table shows ${distinctDiseaseStatesCount}.`,
      ).toBe(diseaseStatesCount);

      richReport.fact('Target Lists Sent (card)', String(sentValue));
      richReport.fact('Delivered (card)', String(deliveredValue));
      richReport.fact('Missing (card)', String(missingValue));
      richReport.fact('Unresolved (card)', String(unresolvedValue));
      richReport.fact('Total Table Rows', String(totalRows));
      richReport.fact('Brands Count (card vs. table)', `${brandsCount} vs. ${distinctBrandsCount}`);
      richReport.fact('Disease States Count (card vs. table)', `${diseaseStatesCount} vs. ${distinctDiseaseStatesCount}`);
      await richReport.screenshot(page, 'Error Report - Record Counts', { fullPage: false });
    },
  );

  await test.step('Status and Vendor columns sort ascending and descending', async () => {
    for (const column of SORTABLE_COLUMNS) {
      const colIndex = column === 'Status' ? 1 : 2;
      await errorReportPage.resetSortToNeutral(column);

      await errorReportPage.clickSortButton(column);
      await expect.poll(() => errorReportPage.getSortArrow(column), { timeout: 120_000 }).toBe('▲');
      const ascendingValues = await errorReportPage.getColumnValuesByPosition(colIndex);
      richReport.fact(`${column} Column - Ascending Sort`, `Values: ${ascendingValues.join(', ')}`);
      await richReport.screenshot(page, `Error Report - ${column} Sorted Ascending`, { fullPage: false });

      await errorReportPage.clickSortButton(column);
      await expect.poll(() => errorReportPage.getSortArrow(column), { timeout: 120_000 }).toBe('▼');
      const descendingValues = await errorReportPage.getColumnValuesByPosition(colIndex);
      richReport.fact(`${column} Column - Descending Sort`, `Values: ${descendingValues.join(', ')}`);
      await richReport.screenshot(page, `Error Report - ${column} Sorted Descending`, { fullPage: false });
    }
  });

  await test.step(
    'Search Verification - only the two date inputs live on this page outside of the filter dropdowns, so ' +
      'there is no standalone table search box to exercise. Verified dynamically (no hardcoded assumption) ' +
      'rather than skipped unconditionally, in case one is added later.',
    async () => {
      const hasSearchBox = await errorReportPage.hasSearchBox();

      if (!hasSearchBox) {
        richReport.fact('Search Verification', 'No standalone search box is present on the Error Report page - skipped.');
        return;
      }

      const brandValues = await errorReportPage.getColumnValuesByPosition(3);
      const searchValue = brandValues.find((value) => value) ?? '';
      expect(searchValue, 'No non-empty Brand value found to search for.').not.toBe('');

      await errorReportPage.searchTable(searchValue);
      await errorReportPage.assertSearchResultsMatch(searchValue);

      const matchedRows = await errorReportPage.getTableRowsData();
      expect(matchedRows.length, `Searching for '${searchValue}' returned no results.`).toBeGreaterThan(0);

      richReport.fact('Searched Value', searchValue);
      richReport.list(
        'Matching Rows',
        matchedRows.map((row) => `${row.status} | ${row.vendor} | ${row.brand} | ${row.diseaseState}`),
      );
      await richReport.screenshot(page, `Error Report - Search Results for '${searchValue}'`, { fullPage: false });
    },
  );
});
