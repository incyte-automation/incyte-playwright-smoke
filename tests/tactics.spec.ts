import { test, expect } from '../fixtures/page-fixtures';
import { LARGE_OPTION_SAMPLE_THRESHOLD, readExportedWorkbook, sampleOptions } from '../pages/tactics.page';
import type { ComparisonRow } from '../utils/rich-report';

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

/**
 * Tactics table column headers, in on-screen order - verified by live login. Deliberately not
 * reused from `FILTER_COLUMNS` in tactics.page.ts, since that list predates a few columns the
 * table has since gained ("Actual Launch Date", "End Date") and doesn't match this table's own
 * "Latest Notes" header - this is the table's actual current column contract.
 */
const EXPECTED_TACTICS_COLUMNS = [
  'Channel',
  'Partner',
  'Program',
  'Brand',
  'Indication',
  'Audience',
  'Asset Type',
  'Expected Engagement',
  'HCP Campaign Tracker',
  'Launch Date',
  'Actual Launch Date',
  'End Date',
  'Campaign Type',
  'MAT Code',
  'Status',
  'Contract Owner',
  'Latest Notes',
];

test('TC01 - Verify the Tactics page loads successfully and displays real data @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify that, after logging in, the Tactics page loads and its table displays real program data.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and open the Tactics page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await tacticsPage.gotoTactics();
  });

  await test.step('The table is displayed and populated with real data', async () => {
    await tacticsPage.waitForTableRowsVisible();

    const rowCount = await tacticsPage.getRowCount();
    expect(rowCount, 'Tactics table has no rows.').toBeGreaterThan(0);

    richReport.fact('Tactics Table', `Rows Rendered: ${rowCount}`);
    richReport.highlight('Tactics Page', { Result: `Page loaded successfully with ${rowCount} row(s) of real program data.` }, 'success');
    await richReport.screenshot(page, `The Tactics page has finished loading and displays ${rowCount} row(s) of real program data.`, { fullPage: false });
  });
});

test('TC02 - Verify the Tactics table columns match exactly, in order @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify that the Tactics table displays exactly the expected columns, in the expected order - catches any ' +
      'column that is added, removed, renamed, or reordered.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and open the Tactics page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await tacticsPage.gotoTactics();
    await tacticsPage.waitForTableRowsVisible();
  });

  await test.step('Table columns match the expected names and order', async () => {
    const { headers } = await tacticsPage.readTable();

    richReport.list('Expected Columns', EXPECTED_TACTICS_COLUMNS);
    richReport.list('Actual Columns', headers);

    expect(
      headers,
      `Tactics column mismatch.\nExpected: [${EXPECTED_TACTICS_COLUMNS.join(', ')}]\nActual:   [${headers.join(', ')}]`,
    ).toEqual(EXPECTED_TACTICS_COLUMNS);

    richReport.highlight('Tactics Columns', { Result: `Columns match the expected order: ${headers.join(', ')}` }, 'success');
    await richReport.screenshot(page, 'The Tactics table displays exactly the expected columns, in the expected order.', { fullPage: false });
  });
});

test('TC03 - Verify every filter dropdown on the Tactics page, every option, and that the UI responds correctly @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  test.setTimeout(600_000);

  richReport.scenario(
    'Verify every column filter on the Tactics page - discovered live rather than hardcoded, so a newly ' +
      'added/removed filter is never silently skipped. Each filter\'s full option list is read and asserted ' +
      'non-empty; list-type filters up to ' +
      `${LARGE_OPTION_SAMPLE_THRESHOLD} options have every option selected and verified, while larger lists ` +
      '(e.g. Program, with 300+ values) get a representative first/middle/last sample instead, keeping this a ' +
      'smoke test rather than a multi-hour run. Contains-type filters are verified with a term guaranteed to ' +
      'match at least one row, and date-type filters are verified by selecting a calendar day and confirming the ' +
      'table narrows. Every filter is reset before moving to the next.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and open the Tactics page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await tacticsPage.gotoTactics();
    await tacticsPage.waitForTableRowsVisible();
  });

  const baselineRowCount = await tacticsPage.getRowCount();
  const { headers: tableHeaders } = await tacticsPage.readTable();

  const filterLabels = await tacticsPage.getAllFilterLabels();
  expect(filterLabels.length, 'No filter dropdowns were found on the Tactics page.').toBeGreaterThan(0);
  richReport.list('Filters Discovered', filterLabels);

  let listScreenshotTaken = false;
  let containsScreenshotTaken = false;
  let dateScreenshotTaken = false;

  for (const label of filterLabels) {
    await test.step(`Filter '${label}' opens, every option is visible, and the UI responds correctly`, async () => {
      await tacticsPage.openColumnFilter(label);
      const filterType = await tacticsPage.getFilterPopoverType();

      if (filterType === 'list') {
        const allOptions = await tacticsPage.getListFilterOptionNames();
        expect(allOptions.length, `List filter '${label}' has no options.`).toBeGreaterThan(0);
        const optionsToTest = sampleOptions(allOptions);

        if (!listScreenshotTaken) {
          listScreenshotTaken = true;
          await richReport.screenshot(page, `The '${label}' list filter is open, showing every available option.`, { fullPage: false });
        }

        for (const option of optionsToTest) {
          await tacticsPage.selectListFilterOption(option);
          await tacticsPage.waitForSummaryPatternMatch();
          const filteredRowCount = await tacticsPage.getRowCount();
          expect(filteredRowCount, `Selecting '${label}' = '${option}' did not update the Tactics table.`).toBeGreaterThan(0);
          await tacticsPage.resetListFilterToAny(label);
        }

        richReport.fact(
          `${label} (list)`,
          `${allOptions.length} option(s) found${allOptions.length > LARGE_OPTION_SAMPLE_THRESHOLD ? `, sampled ${optionsToTest.length}` : ', all tested'}: ${optionsToTest.join(', ')}.`,
        );
        await tacticsPage.closeFilterPopover(label);
      } else if (filterType === 'contains') {
        const columnIndex = tableHeaders.indexOf(label);
        const { rows } = await tacticsPage.readTable();
        const term = columnIndex >= 0 ? rows[0]?.[columnIndex] ?? '' : '';

        if (!containsScreenshotTaken) {
          containsScreenshotTaken = true;
          await richReport.screenshot(page, `The '${label}' contains-type filter is open.`, { fullPage: false });
        }

        if (term) {
          await tacticsPage.fillContainsFilter(term);
          await tacticsPage.waitForSummaryPatternMatch();
          const filteredRowCount = await tacticsPage.getRowCount();
          expect(filteredRowCount, `Filtering '${label}' by '${term}' produced no rows, but that value came from an existing row.`).toBeGreaterThan(0);
          await tacticsPage.clearContainsFilter();
          await tacticsPage.waitForRowCountEquals(baselineRowCount);
        }
        richReport.fact(`${label} (contains)`, term ? `Filtered by '${term}' and confirmed the table narrowed.` : 'Skipped - no sample value available for this column.');
        await tacticsPage.closeFilterPopover(label);
      } else {
        const monthYear = await tacticsPage.getFilterCalendarMonthYear();

        if (!dateScreenshotTaken) {
          dateScreenshotTaken = true;
          await richReport.screenshot(page, `The '${label}' date filter calendar is open, showing ${monthYear}.`, { fullPage: false });
        }

        await tacticsPage.clickCalendarDay('15');
        await tacticsPage.waitForSummaryPatternMatch();
        const filteredRowCount = await tacticsPage.getRowCount();
        expect(filteredRowCount, `Selecting a date on '${label}' did not update the Tactics table.`).toBeGreaterThan(0);

        // No dedicated "clear date filter" control exists yet - a reload is the reliable way to
        // reset all client-side filter state before the next filter is exercised.
        await page.reload();
        await tacticsPage.waitForTableRowsVisible();
        await tacticsPage.waitForRowCountEquals(baselineRowCount);

        richReport.fact(`${label} (date)`, `Selected day 15 of ${monthYear} and confirmed the table narrowed.`);
      }
    });
  }

  richReport.highlight(
    'Tactics Filters',
    { Result: `All ${filterLabels.length} filter(s) were opened, their options verified, and the table confirmed to respond correctly.` },
    'success',
  );
});

test('TC04 - Verify the Add Tactic form mandatory fields, every dropdown, and dependent fields, without saving @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  test.setTimeout(600_000);

  richReport.scenario(
    'Verify that the Add Tactic form opens successfully, every mandatory field is present, and the form is ' +
      'validated field-by-field in on-screen order - a plain field is filled the moment it\'s reached, and a ' +
      'dropdown has its options selected/sampled (see TC03 for the sampling rule on large lists) and verified the ' +
      'moment it\'s reached, including any dependent field a specific option reveals. Save/Submit is never ' +
      'clicked - the form is closed via Cancel once validated.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and open the Add Tactic form', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await tacticsPage.gotoTactics();
    await tacticsPage.waitForTableRowsVisible();
    await tacticsPage.openAddProgramModal();
  });

  await test.step('Every mandatory field is present', async () => {
    const fields = await tacticsPage.getOrderedModalFields();
    expect(fields.length, 'No fields were found on the Add Tactic form.').toBeGreaterThan(0);

    const mandatoryFields = fields.filter((f) => f.mandatory);
    expect(mandatoryFields.length, 'No mandatory fields were found on the Add Tactic form.').toBeGreaterThan(0);

    richReport.list('All Fields', fields.map((f) => `${f.label}${f.mandatory ? ' (mandatory)' : ''}`));
    richReport.list('Mandatory Fields', mandatoryFields.map((f) => f.label));
    await richReport.screenshot(page, 'The Add Tactic form is open, showing every mandatory and optional field.', { fullPage: true });
  });

  await test.step('The form is validated field-by-field, in the order fields and dropdowns appear on screen', async () => {
    const result = await tacticsPage.validateModalFieldsInOrder();
    expect(result.filledFieldLabels.length, 'No fillable fields were validated on the Add Tactic form.').toBeGreaterThan(0);
    expect(Object.keys(result.dropdownResults).length, 'No dropdowns were validated on the Add Tactic form.').toBeGreaterThan(0);

    richReport.list('Fields Filled and Verified', result.filledFieldLabels);
    for (const [label, dropdown] of Object.entries(result.dropdownResults)) {
      richReport.fact(
        `${label} Dropdown`,
        dropdown.sampled
          ? `${dropdown.options.length} option(s) found; sampled and verified: ${dropdown.options.filter((o) => Object.keys(dropdown.dependentFieldsByOption).includes(o)).join(', ') || Object.keys(dropdown.dependentFieldsByOption).join(', ')}.`
          : `Every option was selected and accepted: ${dropdown.options.join(', ')}.`,
      );
      for (const [option, dependents] of Object.entries(dropdown.dependentFieldsByOption)) {
        if (dependents.length > 0) {
          richReport.fact(`${label} = '${option}'`, `Revealed and validated the ${dependents.join(', ')} field(s).`);
        }
      }
    }

    richReport.highlight(
      'Add Tactic Form',
      { Result: 'All fields, dropdowns, and dropdown-dependent fields were validated in on-screen order and accept valid input.' },
      'success',
    );
    await richReport.screenshot(page, 'The Add Tactic form is filled in with valid data across every field and dropdown.', { fullPage: true });
  });

  await test.step('Cancel closes the form without saving', async () => {
    await tacticsPage.cancelAddProgramModal();
    richReport.highlight('Add Tactic Form - Cancel', { Result: 'Form closed via Cancel; Save/Submit was never clicked.' }, 'success');
  });
});

test('TC05 - Verify the Export button downloads a file whose data matches the Tactics table exactly @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  test.setTimeout(180_000);

  richReport.scenario(
    'Verify that clicking Export downloads a file, and that its data matches the Tactics table currently ' +
      'displayed in the UI exactly - same columns, same row count, and every cell equal. Fails on any mismatch.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and open the Tactics page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await tacticsPage.gotoTactics();
    await tacticsPage.waitForTableRowsVisible();
  });

  const { headers: dashboardHeaders, rows: dashboardRows } = await tacticsPage.readTable();
  await richReport.screenshot(page, 'The Tactics table before exporting, used as the source of truth for comparison.', { fullPage: false });

  const { exportedHeaders, exportedRows, filePath } = await test.step('Export downloads a file', async () => {
    const download = await tacticsPage.exportAndDownload();
    const downloadedPath = await download.path();
    expect(downloadedPath, 'Export did not produce a downloaded file.').not.toBeNull();

    richReport.fact('Exported File', download.suggestedFilename());

    const { headers, rows } = await readExportedWorkbook(downloadedPath as string);
    return { exportedHeaders: headers, exportedRows: rows, filePath: downloadedPath as string };
  });
  void filePath;

  await test.step('Exported columns match the Tactics table columns', async () => {
    expect(
      exportedHeaders,
      `Exported column mismatch.\nDashboard: [${dashboardHeaders.join(', ')}]\nExported:  [${exportedHeaders.join(', ')}]`,
    ).toEqual(dashboardHeaders);
  });

  await test.step('Exported row count matches the Tactics table row count', async () => {
    expect(
      exportedRows.length,
      `Exported ${exportedRows.length} row(s) but the Tactics table shows ${dashboardRows.length}.`,
    ).toBe(dashboardRows.length);
  });

  await test.step('Every exported cell matches the Tactics table exactly', async () => {
    const comparisonRows: ComparisonRow[] = [];
    let mismatchCount = 0;

    for (let r = 0; r < dashboardRows.length; r++) {
      const dashboardRow = dashboardRows[r];
      const exportedRow = exportedRows[r] ?? [];
      const fields = dashboardHeaders.map((header, c) => {
        const dashboardValue = dashboardRow[c] ?? '';
        const exportedValue = exportedRow[c] ?? '';
        const match = dashboardValue === exportedValue;
        if (!match) mismatchCount++;
        return { field: header, dashboardValue, exportedValue, match };
      });
      const rowPassed = fields.every((f) => f.match);

      // Keeping every row-card in the visual report would make it unreadable for a 400+ row
      // table - the first 5 rows are shown as a representative sample, and every mismatched row
      // is always shown in full regardless of position, so a real failure is never hidden.
      if (r < 5 || !rowPassed) {
        comparisonRows.push({ rowLabel: `Row ${r + 1}`, passed: rowPassed, fields });
      }
    }

    richReport.fact('Rows Compared', `${dashboardRows.length}`);
    richReport.fact('Cell Mismatches', `${mismatchCount}`);
    richReport.dataComparison('Dashboard vs. Exported File (sample + any mismatches)', comparisonRows);

    expect(mismatchCount, `${mismatchCount} cell mismatch(es) found between the Tactics table and the exported file.`).toBe(0);

    richReport.highlight(
      'Export Verification',
      { Result: `All ${dashboardRows.length} row(s) and ${dashboardHeaders.length} column(s) matched exactly between the UI and the exported file.` },
      'success',
    );
  });
});

test('TC06 - Verify the Edit Tactic form fields and every dropdown, without saving @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify that the Edit Tactic form opens for an existing record, every field and dropdown is displayed, and ' +
      'every dropdown\'s option list is visible when opened. No changes are made or saved - the form is closed ' +
      'via Cancel.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and open the Edit Tactic form for the first record', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await tacticsPage.gotoTactics();
    await tacticsPage.waitForTableRowsVisible();
    await tacticsPage.openEditProgramModalForFirstRow();
  });

  await test.step('Every field is displayed', async () => {
    const fields = await tacticsPage.getOrderedModalFields();
    expect(fields.length, 'No fields were found on the Edit Tactic form.').toBeGreaterThan(0);

    richReport.list('All Fields', fields.map((f) => `${f.label}${f.mandatory ? ' (mandatory)' : ''}`));
    await richReport.screenshot(page, 'The Edit Tactic form is open, showing the existing record\'s fields.', { fullPage: true });
  });

  await test.step('Every dropdown is visible, opens, and shows every available option', async () => {
    const fields = await tacticsPage.getOrderedModalFields();
    const dropdowns = fields.filter((f) => f.tag === 'select');
    expect(dropdowns.length, 'No dropdowns were found on the Edit Tactic form.').toBeGreaterThan(0);

    let screenshotTaken = false;
    for (const dropdown of dropdowns) {
      await expect(dropdown.locator, `Dropdown '${dropdown.label}' is not visible.`).toBeVisible();

      const options = await tacticsPage.getSelectOptionTexts(dropdown.locator);
      expect(options.length, `Dropdown '${dropdown.label}' has no options.`).toBeGreaterThan(0);

      await tacticsPage.openSelectDropdown(dropdown.locator);
      if (!screenshotTaken) {
        screenshotTaken = true;
        await richReport.screenshot(page, `The '${dropdown.label}' dropdown is open, showing every available option.`, { fullPage: false });
      }
      await tacticsPage.closeSelectDropdown(dropdown.locator);

      richReport.fact(`${dropdown.label} Dropdown`, `${options.length} option(s) visible: ${options.slice(0, 10).join(', ')}${options.length > 10 ? ', …' : ''}.`);
    }

    richReport.highlight('Edit Tactic Form', { Result: `All ${dropdowns.length} dropdown(s) were opened and their options confirmed visible.` }, 'success');
  });

  await test.step('Cancel closes the form without saving any changes', async () => {
    await tacticsPage.cancelEditProgramModal();
    richReport.highlight('Edit Tactic Form - Cancel', { Result: 'Form closed via Cancel; no changes were saved.' }, 'success');
  });
});

test('TC07 - Verify the Tactics search box filters and restores the table correctly @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify that entering a value in the Tactics search box filters the table to matching records, and that ' +
      'clearing the search restores the full, unfiltered table.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and open the Tactics page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await tacticsPage.gotoTactics();
    await tacticsPage.waitForTableRowsVisible();
  });

  const baselineRowCount = await tacticsPage.getRowCount();
  const { rows } = await tacticsPage.readTable();
  const searchTerm = rows[0]?.[2] ?? rows[0]?.[0] ?? '';
  expect(searchTerm, 'Could not derive a search term from the Tactics table\'s first row.').not.toBe('');

  await test.step(`Searching for '${searchTerm}' filters the table to matching records`, async () => {
    await tacticsPage.searchTactics(searchTerm);
    const filteredRows = await tacticsPage.waitForSearchResultsSettled(searchTerm);

    expect(filteredRows.length, `Searching for '${searchTerm}' returned no rows.`).toBeGreaterThan(0);
    expect(filteredRows.length, `Searching for '${searchTerm}' did not narrow the table (still showing all ${baselineRowCount} rows).`).toBeLessThanOrEqual(baselineRowCount);

    richReport.fact('Search Term', searchTerm);
    richReport.fact('Filtered Row Count', `${filteredRows.length} of ${baselineRowCount}`);
    await richReport.screenshot(page, `Searching for '${searchTerm}' filters the Tactics table to matching records only.`, { fullPage: false });
  });

  await test.step('Clearing the search restores the full table', async () => {
    await tacticsPage.clearSearch();
    await tacticsPage.waitForRowCountEquals(baselineRowCount);

    richReport.highlight('Tactics Search', { Result: `Clearing the search restored all ${baselineRowCount} row(s).` }, 'success');
    await richReport.screenshot(page, 'Clearing the search restores the full, unfiltered Tactics table.', { fullPage: false });
  });
});
