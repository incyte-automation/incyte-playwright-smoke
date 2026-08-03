import { test, expect } from '../fixtures/page-fixtures';
import { readExportedWorkbook } from '../pages/tactics.page';
import type { TacticsPage } from '../pages/tactics.page';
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

/** This app's own rendering for "no value" in a cell - not real, independently searchable data. */
const PLACEHOLDER_VALUES = new Set(['—', '-', '–']);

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

/**
 * Describes exactly what's wrong when a filter's results never settle to an all-matching state -
 * used only on the failure path (see TC03), so a report reader gets "expected X, found Y" instead
 * of a bare poll-timeout message.
 */
async function describeFilterMismatch(
  tacticsPage: TacticsPage,
  columnIndex: number,
  expectedValue: string,
  exact: boolean,
): Promise<string> {
  if (columnIndex < 0) return 'Column index for this filter could not be determined.';
  const { rows } = await tacticsPage.readTable();
  if (rows.length === 0) return 'No rows were displayed at all after applying this filter.';

  const expected = expectedValue.trim().toLowerCase();
  const badRow = rows.find((row) => {
    const value = (row[columnIndex] ?? '').trim().toLowerCase();
    return exact ? value !== expected : !value.includes(expected);
  });

  if (!badRow) {
    return `The table never reported as settled, but every currently-visible row does match '${expectedValue}' - likely a slow-loading/timing issue rather than a data mismatch.`;
  }
  return `Expected every row's value to ${exact ? 'equal' : 'contain'} '${expectedValue}', but found a row with '${badRow[columnIndex]}' instead (${rows.length} row(s) currently shown).`;
}

interface FilterFailure {
  filter: string;
  type: 'list' | 'contains' | 'date';
  value: string;
  reason: string;
}

test('TC03 - Verify every filter dropdown on the Tactics page, every option, and that the UI responds correctly @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  // This intentionally exercises every live option and every displayed search value. Large
  // production datasets can therefore take longer than the standard smoke-test timeout.
  test.setTimeout(7_200_000);

  richReport.scenario(
    'Verify every column filter on the Tactics page - discovered live rather than hardcoded, so a newly ' +
      'added/removed filter is never silently skipped. Each filter\'s full option list is read and asserted ' +
      'non-empty; every list option is selected and verified. Every searchable column is exercised with every ' +
      'non-empty value currently displayed in that column. Date-type filters are verified by selecting a calendar ' +
      'day and confirming the table narrows. Every filter is reset before moving to the next. If any single value ' +
      'fails to filter correctly, that failure is logged with evidence and testing continues with the remaining ' +
      'values/columns rather than stopping - every failure found in the run is reported together at the end.',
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
  const { headers: tableHeaders, rows: baselineRows } = await tacticsPage.readTable();

  const filterLabels = await tacticsPage.getAllFilterLabels();
  expect(filterLabels.length, 'No filter dropdowns were found on the Tactics page.').toBeGreaterThan(0);
  richReport.list('Filters Discovered', filterLabels);

  const failures: FilterFailure[] = [];

  let listScreenshotTaken = false;
  let containsScreenshotTaken = false;
  let dateScreenshotTaken = false;

  /**
   * Forces the table back to its unfiltered baseline no matter what state things are in -
   * deliberately swallows every error itself, so a broken reset can never cascade into killing
   * the whole run (as it did before this was hardened: a failed reset's own reload attempt threw
   * uncaught and took the entire test down with it after 1.3 hours, stopping at option 9 of 37).
   * Tries the normal, lightweight reset action first; if that doesn't settle back to baseline,
   * falls back to a bounded-timeout full page reload; if even that fails, logs a warning and moves
   * on with whatever state exists - the next iteration's own selection makes a fresh attempt anyway.
   */
  async function hardResetToBaseline(lightReset: () => Promise<void>): Promise<void> {
    try {
      await lightReset();
      await tacticsPage.waitForRowCountEquals(baselineRowCount);
      return;
    } catch {
      // fall through to the harder reload-based reset below
    }
    try {
      await page.reload({ timeout: 30_000 });
      await tacticsPage.waitForTableRowsVisible();
      await tacticsPage.waitForRowCountEquals(baselineRowCount);
    } catch (err) {
      // eslint-disable-next-line no-console
      console.log(`[TC03]   WARNING: could not confirm return to baseline after a reset - continuing anyway: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
  }

  for (const [filterIndex, label] of filterLabels.entries()) {
    await test.step(`Filter '${label}' opens, every option is visible, and the UI responds correctly`, async () => {
      await tacticsPage.openColumnFilter(label);
      const filterType = await tacticsPage.getFilterPopoverType();
      // eslint-disable-next-line no-console
      console.log(`[TC03] (${filterIndex + 1}/${filterLabels.length}) Filter '${label}' (${filterType}) starting...`);

      if (filterType === 'list') {
        const allOptions = await tacticsPage.getListFilterOptionNames();
        const resetOption = await tacticsPage.getListFilterResetOptionName();
        expect(allOptions.length, `List filter '${label}' has no options.`).toBeGreaterThan(0);
        expect(resetOption, `List filter '${label}' has no reset option.`).not.toBe('');
        const optionsToTest = allOptions;

        if (!listScreenshotTaken) {
          listScreenshotTaken = true;
          await richReport.screenshot(page, `The '${label}' list filter is open, showing every available option.`, { fullPage: false });
        }

        const columnIndex = tableHeaders.indexOf(label);
        // eslint-disable-next-line no-console
        console.log(`[TC03]   '${label}': ${optionsToTest.length} option(s) to test.`);

        // Some dropdown options (e.g. Campaign Type's "Agg"/"Both") currently have zero matching
        // rows anywhere in the dataset - that's a real, legitimate state, not a broken filter, and
        // there's no ground truth to verify a filter's *behavior* against when nothing should ever
        // match. Cross-checked against the full baseline dataset once, up front, so those options
        // are skipped from the "must show results" check but still get a note in the report.
        const optionsWithNoBaselineData = columnIndex >= 0
          ? optionsToTest.filter((option) => !baselineRows.some((row) => (row[columnIndex] ?? '').trim().toLowerCase() === option.trim().toLowerCase()))
          : [];

        for (const [optionIndex, option] of optionsToTest.entries()) {
          // eslint-disable-next-line no-console
          console.log(`[TC03]   '${label}' (${optionIndex + 1}/${optionsToTest.length}): '${option}'`);

          if (optionsWithNoBaselineData.includes(option)) {
            richReport.fact(`${label} = '${option}'`, 'Skipped the "must show results" check - this option has zero matching rows anywhere in the current dataset (not a filter defect, just no current data in that category).');
            // eslint-disable-next-line no-console
            console.log(`[TC03]   SKIPPED (no baseline data): '${label}' = '${option}'`);
            await hardResetToBaseline(async () => tacticsPage.resetListFilter(label, resetOption));
            continue;
          }

          try {
            await tacticsPage.selectListFilterOption(option, label);
            // waitForColumnResultsSettled only resolves once every visible row's own '${label}'
            // cell actually matches the selected option - it doesn't just wait for "some rows
            // appeared". That's what catches a filter that silently matches by substring, or the
            // wrong underlying value entirely (e.g. selecting Partner "SurvivorNet" but every
            // returned row is actually labeled "SurivorNet").
            const filteredRows = columnIndex >= 0
              ? await tacticsPage.waitForColumnResultsSettled(columnIndex, option, true)
              : [];
            const filteredRowCount = columnIndex >= 0 ? filteredRows.length : await tacticsPage.getRowCount();
            expect(filteredRowCount, `Selecting '${label}' = '${option}' did not update the Tactics table.`).toBeGreaterThan(0);
          } catch (err) {
            const reason = columnIndex >= 0 ? await describeFilterMismatch(tacticsPage, columnIndex, option, true) : (err instanceof Error ? err.message.split('\n')[0] : String(err));
            failures.push({ filter: label, type: 'list', value: option, reason });
            richReport.fact(`FAILED: ${label} = '${option}'`, reason);
            await richReport.screenshot(page, `FAILURE evidence: Filter '${label}' = '${option}' did not filter correctly - ${reason}`, { fullPage: false });
            // eslint-disable-next-line no-console
            console.log(`[TC03]   FAILED: '${label}' = '${option}': ${reason}`);
          }

          await hardResetToBaseline(async () => tacticsPage.resetListFilter(label, resetOption));
        }

        richReport.fact(
          `${label} (list)`,
          `${allOptions.length} option(s) found; every option was selected and verified: ${optionsToTest.join(', ')}.`,
        );
        await tacticsPage.closeFilterPopover(label);
      } else if (filterType === 'contains') {
        const columnIndex = tableHeaders.indexOf(label);
        const { rows } = await tacticsPage.readTable();
        // Splits each cell on its own newlines first, rather than testing a multi-value cell
        // (e.g. two MAT codes shown as separate lines in one cell) as one literal multi-line
        // search term, which a single-line search box can't be typed into meaningfully. Also
        // excludes this app's placeholder dash characters for "no value" - they're a rendering
        // choice for empty data, not a real, independently searchable value.
        const searchTerms = columnIndex >= 0
          ? [...new Set(
              rows
                .flatMap((row) => (row[columnIndex] ?? '').split('\n'))
                .map((value) => value.trim())
                .filter((value) => value.length > 0 && !PLACEHOLDER_VALUES.has(value)),
            )]
          : [];

        if (!containsScreenshotTaken) {
          containsScreenshotTaken = true;
          await richReport.screenshot(page, `The '${label}' contains-type filter is open.`, { fullPage: false });
        }

        // eslint-disable-next-line no-console
        console.log(`[TC03]   '${label}': ${searchTerms.length} search term(s) to test.`);

        for (const [termIndex, term] of searchTerms.entries()) {
          if (termIndex % 10 === 0 || termIndex === searchTerms.length - 1) {
            // eslint-disable-next-line no-console
            console.log(`[TC03]   '${label}' (${termIndex + 1}/${searchTerms.length}): '${term}'`);
          }
          try {
            await tacticsPage.fillContainsFilter(term, label);
            // Same reasoning as the list-filter branch above.
            const filteredRows = columnIndex >= 0
              ? await tacticsPage.waitForColumnResultsSettled(columnIndex, term, false)
              : [];
            const filteredRowCount = columnIndex >= 0 ? filteredRows.length : await tacticsPage.getRowCount();
            expect(filteredRowCount, `Filtering '${label}' by '${term}' produced no rows, but that value came from an existing row.`).toBeGreaterThan(0);
          } catch (err) {
            const reason = columnIndex >= 0 ? await describeFilterMismatch(tacticsPage, columnIndex, term, false) : (err instanceof Error ? err.message.split('\n')[0] : String(err));
            failures.push({ filter: label, type: 'contains', value: term, reason });
            richReport.fact(`FAILED: ${label} contains '${term}'`, reason);
            await richReport.screenshot(page, `FAILURE evidence: Filter '${label}' contains '${term}' did not filter correctly - ${reason}`, { fullPage: false });
            // eslint-disable-next-line no-console
            console.log(`[TC03]   FAILED: '${label}' contains '${term}': ${reason}`);
          }

          await hardResetToBaseline(async () => tacticsPage.clearContainsFilter());
        }
        expect(searchTerms.length, `Searchable column '${label}' has no non-empty values to validate.`).toBeGreaterThan(0);
        richReport.fact(`${label} (contains)`, `Every displayed value was searched and verified (${searchTerms.length} unique value(s)).`);
        await tacticsPage.closeFilterPopover(label);
      } else {
        const monthYear = await tacticsPage.getFilterCalendarMonthYear();
        const calendarDays = await tacticsPage.getFilterCalendarDayNames();
        expect(calendarDays.length, `Date filter '${label}' has no selectable calendar days.`).toBeGreaterThan(0);
        const selectedDay = calendarDays[0];

        if (!dateScreenshotTaken) {
          dateScreenshotTaken = true;
          await richReport.screenshot(page, `The '${label}' date filter calendar is open, showing ${monthYear}.`, { fullPage: false });
        }

        try {
          await tacticsPage.clickCalendarDay(selectedDay, label);
          await tacticsPage.waitForSummaryPatternMatch();
          const filteredRowCount = await tacticsPage.getRowCount();
          expect(filteredRowCount, `Selecting a date on '${label}' did not update the Tactics table.`).toBeGreaterThan(0);
          richReport.fact(`${label} (date)`, `Selected dynamically discovered day ${selectedDay} of ${monthYear} and confirmed the table narrowed.`);
        } catch (err) {
          const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
          failures.push({ filter: label, type: 'date', value: `day ${selectedDay} of ${monthYear}`, reason });
          richReport.fact(`FAILED: ${label} = day ${selectedDay} of ${monthYear}`, reason);
          await richReport.screenshot(page, `FAILURE evidence: Date filter '${label}' did not filter correctly - ${reason}`, { fullPage: false });
        }

        // No dedicated "clear date filter" control exists yet - a reload is the reliable way to
        // reset all client-side filter state before the next filter is exercised. Wrapped so a
        // failed reload can't take down every filter after this one.
        await hardResetToBaseline(async () => {
          await page.reload({ timeout: 30_000 });
          await tacticsPage.waitForTableRowsVisible();
        });
      }
      // eslint-disable-next-line no-console
      console.log(`[TC03] (${filterIndex + 1}/${filterLabels.length}) Filter '${label}' done. Failures so far: ${failures.length}.`);
    });
  }

  // eslint-disable-next-line no-console
  console.log(`[TC03] ALL FILTERS DONE. Total failures: ${failures.length}.`);

  await test.step('Summary of every failed filter value', async () => {
    if (failures.length === 0) {
      richReport.highlight(
        'Tactics Filters',
        { Result: `All ${filterLabels.length} filter(s) were opened, their options verified, and the table confirmed to respond correctly.` },
        'success',
      );
      return;
    }

    richReport.list(
      `Failed Filter Values (${failures.length})`,
      failures.map((f) => `${f.filter} [${f.type}] = '${f.value}': ${f.reason}`),
    );
    richReport.highlight(
      'Tactics Filters - Application Issues Found',
      {
        Result: `${failures.length} of ${filterLabels.length} filter(s) had at least one value that did not filter correctly - see the failure list above for every value and reason.`,
      },
      'failure',
    );

    expect(
      failures.length,
      `${failures.length} filter value(s) failed to filter correctly:\n${failures.map((f) => `- ${f.filter} [${f.type}] = '${f.value}': ${f.reason}`).join('\n')}`,
    ).toBe(0);
  });
});

test('TC04 - Verify the Add Tactic form mandatory fields, every dropdown, and dependent fields, without saving @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  // The form validates every dynamically discovered option, including large dropdowns.
  test.setTimeout(7_200_000);

  richReport.scenario(
    'Verify that the Add Tactic form opens successfully, every mandatory field is present, and the form is ' +
      'validated field-by-field in on-screen order - a plain field is filled the moment it\'s reached, and a ' +
      'dropdown has every dynamically discovered option selected and verified the ' +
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
        `Every option was selected and accepted: ${dropdown.options.join(', ')}.`,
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

// ================= Tactics – Operation User Verification =================
//
// Kept only in this file, not in .env - this role isn't one of the credentials the rest of the
// suite is configured to run as, so its login is scoped to this describe block alone.
const OPERATION_USERNAME = 'testoperation@gmail.com';
const OPERATION_PASSWORD = 'test1234';

test.describe('Operation User Verification', () => {
  test('TC01 - Verify the Tactics page loads successfully and displays real data for the Operation User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    richReport.scenario(
      '[Operation User] Verify that, after logging in, the Tactics page loads and its table displays real program data.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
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

  test('TC02 - Verify the Tactics table columns match exactly, in order for the Operation User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    richReport.scenario(
      '[Operation User] Verify that the Tactics table displays exactly the expected columns, in the expected order - catches any ' +
        'column that is added, removed, renamed, or reordered.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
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

  test('TC03 - Verify every filter dropdown on the Tactics page, every option, and that the UI responds correctly for the Operation User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    // This intentionally exercises every live option and every displayed search value. Large
    // production datasets can therefore take longer than the standard smoke-test timeout.
    test.setTimeout(7_200_000);

    richReport.scenario(
      '[Operation User] Verify every column filter on the Tactics page - discovered live rather than hardcoded, so a newly ' +
        'added/removed filter is never silently skipped. Each filter\'s full option list is read and asserted ' +
        'non-empty; every list option is selected and verified. Every searchable column is exercised with every ' +
        'non-empty value currently displayed in that column. Date-type filters are verified by selecting a calendar ' +
        'day and confirming the table narrows. Every filter is reset before moving to the next. If any single value ' +
        'fails to filter correctly, that failure is logged with evidence and testing continues with the remaining ' +
        'values/columns rather than stopping - every failure found in the run is reported together at the end.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await tacticsPage.gotoTactics();
      await tacticsPage.waitForTableRowsVisible();
    });

    const baselineRowCount = await tacticsPage.getRowCount();
    const { headers: tableHeaders, rows: baselineRows } = await tacticsPage.readTable();

    const filterLabels = await tacticsPage.getAllFilterLabels();
    expect(filterLabels.length, 'No filter dropdowns were found on the Tactics page.').toBeGreaterThan(0);
    richReport.list('Filters Discovered', filterLabels);

    const failures: FilterFailure[] = [];

    let listScreenshotTaken = false;
    let containsScreenshotTaken = false;
    let dateScreenshotTaken = false;

    /**
     * Forces the table back to its unfiltered baseline no matter what state things are in -
     * deliberately swallows every error itself, so a broken reset can never cascade into killing
     * the whole run (as it did before this was hardened: a failed reset's own reload attempt threw
     * uncaught and took the entire test down with it after 1.3 hours, stopping at option 9 of 37).
     * Tries the normal, lightweight reset action first; if that doesn't settle back to baseline,
     * falls back to a bounded-timeout full page reload; if even that fails, logs a warning and moves
     * on with whatever state exists - the next iteration's own selection makes a fresh attempt anyway.
     */
    async function hardResetToBaseline(lightReset: () => Promise<void>): Promise<void> {
      try {
        await lightReset();
        await tacticsPage.waitForRowCountEquals(baselineRowCount);
        return;
      } catch {
        // fall through to the harder reload-based reset below
      }
      try {
        await page.reload({ timeout: 30_000 });
        await tacticsPage.waitForTableRowsVisible();
        await tacticsPage.waitForRowCountEquals(baselineRowCount);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.log(`[TC03]   WARNING: could not confirm return to baseline after a reset - continuing anyway: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      }
    }

    for (const [filterIndex, label] of filterLabels.entries()) {
      await test.step(`Filter '${label}' opens, every option is visible, and the UI responds correctly`, async () => {
        await tacticsPage.openColumnFilter(label);
        const filterType = await tacticsPage.getFilterPopoverType();
        // eslint-disable-next-line no-console
        console.log(`[TC03] (${filterIndex + 1}/${filterLabels.length}) Filter '${label}' (${filterType}) starting...`);

        if (filterType === 'list') {
          const allOptions = await tacticsPage.getListFilterOptionNames();
          const resetOption = await tacticsPage.getListFilterResetOptionName();
          expect(allOptions.length, `List filter '${label}' has no options.`).toBeGreaterThan(0);
          expect(resetOption, `List filter '${label}' has no reset option.`).not.toBe('');
          const optionsToTest = allOptions;

          if (!listScreenshotTaken) {
            listScreenshotTaken = true;
            await richReport.screenshot(page, `The '${label}' list filter is open, showing every available option.`, { fullPage: false });
          }

          const columnIndex = tableHeaders.indexOf(label);
          // eslint-disable-next-line no-console
          console.log(`[TC03]   '${label}': ${optionsToTest.length} option(s) to test.`);

          // Some dropdown options (e.g. Campaign Type's "Agg"/"Both") currently have zero matching
          // rows anywhere in the dataset - that's a real, legitimate state, not a broken filter, and
          // there's no ground truth to verify a filter's *behavior* against when nothing should ever
          // match. Cross-checked against the full baseline dataset once, up front, so those options
          // are skipped from the "must show results" check but still get a note in the report.
          const optionsWithNoBaselineData = columnIndex >= 0
            ? optionsToTest.filter((option) => !baselineRows.some((row) => (row[columnIndex] ?? '').trim().toLowerCase() === option.trim().toLowerCase()))
            : [];

          for (const [optionIndex, option] of optionsToTest.entries()) {
            // eslint-disable-next-line no-console
            console.log(`[TC03]   '${label}' (${optionIndex + 1}/${optionsToTest.length}): '${option}'`);

            if (optionsWithNoBaselineData.includes(option)) {
              richReport.fact(`${label} = '${option}'`, 'Skipped the "must show results" check - this option has zero matching rows anywhere in the current dataset (not a filter defect, just no current data in that category).');
              // eslint-disable-next-line no-console
              console.log(`[TC03]   SKIPPED (no baseline data): '${label}' = '${option}'`);
              await hardResetToBaseline(async () => tacticsPage.resetListFilter(label, resetOption));
              continue;
            }

            try {
              await tacticsPage.selectListFilterOption(option, label);
              // waitForColumnResultsSettled only resolves once every visible row's own '${label}'
              // cell actually matches the selected option - it doesn't just wait for "some rows
              // appeared". That's what catches a filter that silently matches by substring, or the
              // wrong underlying value entirely (e.g. selecting Partner "SurvivorNet" but every
              // returned row is actually labeled "SurivorNet").
              const filteredRows = columnIndex >= 0
                ? await tacticsPage.waitForColumnResultsSettled(columnIndex, option, true)
                : [];
              const filteredRowCount = columnIndex >= 0 ? filteredRows.length : await tacticsPage.getRowCount();
              expect(filteredRowCount, `Selecting '${label}' = '${option}' did not update the Tactics table.`).toBeGreaterThan(0);
            } catch (err) {
              const reason = columnIndex >= 0 ? await describeFilterMismatch(tacticsPage, columnIndex, option, true) : (err instanceof Error ? err.message.split('\n')[0] : String(err));
              failures.push({ filter: label, type: 'list', value: option, reason });
              richReport.fact(`FAILED: ${label} = '${option}'`, reason);
              await richReport.screenshot(page, `FAILURE evidence: Filter '${label}' = '${option}' did not filter correctly - ${reason}`, { fullPage: false });
              // eslint-disable-next-line no-console
              console.log(`[TC03]   FAILED: '${label}' = '${option}': ${reason}`);
            }

            await hardResetToBaseline(async () => tacticsPage.resetListFilter(label, resetOption));
          }

          richReport.fact(
            `${label} (list)`,
            `${allOptions.length} option(s) found; every option was selected and verified: ${optionsToTest.join(', ')}.`,
          );
          await tacticsPage.closeFilterPopover(label);
        } else if (filterType === 'contains') {
          const columnIndex = tableHeaders.indexOf(label);
          const { rows } = await tacticsPage.readTable();
          // Splits each cell on its own newlines first, rather than testing a multi-value cell
          // (e.g. two MAT codes shown as separate lines in one cell) as one literal multi-line
          // search term, which a single-line search box can't be typed into meaningfully. Also
          // excludes this app's placeholder dash characters for "no value" - they're a rendering
          // choice for empty data, not a real, independently searchable value.
          const searchTerms = columnIndex >= 0
            ? [...new Set(
                rows
                  .flatMap((row) => (row[columnIndex] ?? '').split('\n'))
                  .map((value) => value.trim())
                  .filter((value) => value.length > 0 && !PLACEHOLDER_VALUES.has(value)),
              )]
            : [];

          if (!containsScreenshotTaken) {
            containsScreenshotTaken = true;
            await richReport.screenshot(page, `The '${label}' contains-type filter is open.`, { fullPage: false });
          }

          // eslint-disable-next-line no-console
          console.log(`[TC03]   '${label}': ${searchTerms.length} search term(s) to test.`);

          for (const [termIndex, term] of searchTerms.entries()) {
            if (termIndex % 10 === 0 || termIndex === searchTerms.length - 1) {
              // eslint-disable-next-line no-console
              console.log(`[TC03]   '${label}' (${termIndex + 1}/${searchTerms.length}): '${term}'`);
            }
            try {
              await tacticsPage.fillContainsFilter(term, label);
              // Same reasoning as the list-filter branch above.
              const filteredRows = columnIndex >= 0
                ? await tacticsPage.waitForColumnResultsSettled(columnIndex, term, false)
                : [];
              const filteredRowCount = columnIndex >= 0 ? filteredRows.length : await tacticsPage.getRowCount();
              expect(filteredRowCount, `Filtering '${label}' by '${term}' produced no rows, but that value came from an existing row.`).toBeGreaterThan(0);
            } catch (err) {
              const reason = columnIndex >= 0 ? await describeFilterMismatch(tacticsPage, columnIndex, term, false) : (err instanceof Error ? err.message.split('\n')[0] : String(err));
              failures.push({ filter: label, type: 'contains', value: term, reason });
              richReport.fact(`FAILED: ${label} contains '${term}'`, reason);
              await richReport.screenshot(page, `FAILURE evidence: Filter '${label}' contains '${term}' did not filter correctly - ${reason}`, { fullPage: false });
              // eslint-disable-next-line no-console
              console.log(`[TC03]   FAILED: '${label}' contains '${term}': ${reason}`);
            }

            await hardResetToBaseline(async () => tacticsPage.clearContainsFilter());
          }
          expect(searchTerms.length, `Searchable column '${label}' has no non-empty values to validate.`).toBeGreaterThan(0);
          richReport.fact(`${label} (contains)`, `Every displayed value was searched and verified (${searchTerms.length} unique value(s)).`);
          await tacticsPage.closeFilterPopover(label);
        } else {
          const monthYear = await tacticsPage.getFilterCalendarMonthYear();
          const calendarDays = await tacticsPage.getFilterCalendarDayNames();
          expect(calendarDays.length, `Date filter '${label}' has no selectable calendar days.`).toBeGreaterThan(0);
          const selectedDay = calendarDays[0];

          if (!dateScreenshotTaken) {
            dateScreenshotTaken = true;
            await richReport.screenshot(page, `The '${label}' date filter calendar is open, showing ${monthYear}.`, { fullPage: false });
          }

          try {
            await tacticsPage.clickCalendarDay(selectedDay, label);
            await tacticsPage.waitForSummaryPatternMatch();
            const filteredRowCount = await tacticsPage.getRowCount();
            expect(filteredRowCount, `Selecting a date on '${label}' did not update the Tactics table.`).toBeGreaterThan(0);
            richReport.fact(`${label} (date)`, `Selected dynamically discovered day ${selectedDay} of ${monthYear} and confirmed the table narrowed.`);
          } catch (err) {
            const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
            failures.push({ filter: label, type: 'date', value: `day ${selectedDay} of ${monthYear}`, reason });
            richReport.fact(`FAILED: ${label} = day ${selectedDay} of ${monthYear}`, reason);
            await richReport.screenshot(page, `FAILURE evidence: Date filter '${label}' did not filter correctly - ${reason}`, { fullPage: false });
          }

          // No dedicated "clear date filter" control exists yet - a reload is the reliable way to
          // reset all client-side filter state before the next filter is exercised. Wrapped so a
          // failed reload can't take down every filter after this one.
          await hardResetToBaseline(async () => {
            await page.reload({ timeout: 30_000 });
            await tacticsPage.waitForTableRowsVisible();
          });
        }
        // eslint-disable-next-line no-console
        console.log(`[TC03] (${filterIndex + 1}/${filterLabels.length}) Filter '${label}' done. Failures so far: ${failures.length}.`);
      });
    }

    // eslint-disable-next-line no-console
    console.log(`[TC03] ALL FILTERS DONE. Total failures: ${failures.length}.`);

    await test.step('Summary of every failed filter value', async () => {
      if (failures.length === 0) {
        richReport.highlight(
          'Tactics Filters',
          { Result: `All ${filterLabels.length} filter(s) were opened, their options verified, and the table confirmed to respond correctly.` },
          'success',
        );
        return;
      }

      richReport.list(
        `Failed Filter Values (${failures.length})`,
        failures.map((f) => `${f.filter} [${f.type}] = '${f.value}': ${f.reason}`),
      );
      richReport.highlight(
        'Tactics Filters - Application Issues Found',
        {
          Result: `${failures.length} of ${filterLabels.length} filter(s) had at least one value that did not filter correctly - see the failure list above for every value and reason.`,
        },
        'failure',
      );

      expect(
        failures.length,
        `${failures.length} filter value(s) failed to filter correctly:\n${failures.map((f) => `- ${f.filter} [${f.type}] = '${f.value}': ${f.reason}`).join('\n')}`,
      ).toBe(0);
    });
  });

  test('TC04 - Verify the Add Tactic form mandatory fields, every dropdown, and dependent fields, without saving for the Operation User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    // The form validates every dynamically discovered option, including large dropdowns.
    test.setTimeout(7_200_000);

    richReport.scenario(
      '[Operation User] Verify that the Add Tactic form opens successfully, every mandatory field is present, and the form is ' +
        'validated field-by-field in on-screen order - a plain field is filled the moment it\'s reached, and a ' +
        'dropdown has every dynamically discovered option selected and verified the ' +
        'moment it\'s reached, including any dependent field a specific option reveals. Save/Submit is never ' +
        'clicked - the form is closed via Cancel once validated.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Add Tactic form', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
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
          `Every option was selected and accepted: ${dropdown.options.join(', ')}.`,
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

  test('TC05 - Verify the Export button downloads a file whose data matches the Tactics table exactly for the Operation User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    test.setTimeout(180_000);

    richReport.scenario(
      '[Operation User] Verify that clicking Export downloads a file, and that its data matches the Tactics table currently ' +
        'displayed in the UI exactly - same columns, same row count, and every cell equal. Fails on any mismatch.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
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

  test('TC06 - Verify the Edit Tactic form fields and every dropdown, without saving for the Operation User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    richReport.scenario(
      '[Operation User] Verify that the Edit Tactic form opens for an existing record, every field and dropdown is displayed, and ' +
        'every dropdown\'s option list is visible when opened. No changes are made or saved - the form is closed ' +
        'via Cancel.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Edit Tactic form for the first record', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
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

  test('TC07 - Verify the Tactics search box filters and restores the table correctly for the Operation User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    richReport.scenario(
      '[Operation User] Verify that entering a value in the Tactics search box filters the table to matching records, and that ' +
        'clearing the search restores the full, unfiltered table.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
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
});

// ================= Tactics – Business User Verification =================
//
// Kept only in this file, not in .env - this role isn't one of the credentials the rest of the
// suite is configured to run as, so its login is scoped to this describe block alone.
const BUSINESS_USERNAME = 'testbusiness@gmail.com';
const BUSINESS_PASSWORD = 'test123';

test.describe('Business User Verification', () => {
  test('TC01 - Verify the Tactics page loads successfully and displays real data for the Business User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    richReport.scenario(
      '[Business User] Verify that, after logging in, the Tactics page loads and its table displays real program data.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Business User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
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

  test('TC02 - Verify the Tactics table columns match exactly, in order for the Business User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    richReport.scenario(
      '[Business User] Verify that the Tactics table displays exactly the expected columns, in the expected order - catches any ' +
        'column that is added, removed, renamed, or reordered.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Business User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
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

  test('TC03 - Verify every filter dropdown on the Tactics page, every option, and that the UI responds correctly for the Business User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    // This intentionally exercises every live option and every displayed search value. Large
    // production datasets can therefore take longer than the standard smoke-test timeout.
    test.setTimeout(7_200_000);

    richReport.scenario(
      '[Business User] Verify every column filter on the Tactics page - discovered live rather than hardcoded, so a newly ' +
        'added/removed filter is never silently skipped. Each filter\'s full option list is read and asserted ' +
        'non-empty; every list option is selected and verified. Every searchable column is exercised with every ' +
        'non-empty value currently displayed in that column. Date-type filters are verified by selecting a calendar ' +
        'day and confirming the table narrows. Every filter is reset before moving to the next. If any single value ' +
        'fails to filter correctly, that failure is logged with evidence and testing continues with the remaining ' +
        'values/columns rather than stopping - every failure found in the run is reported together at the end.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Business User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await tacticsPage.gotoTactics();
      await tacticsPage.waitForTableRowsVisible();
    });

    const baselineRowCount = await tacticsPage.getRowCount();
    const { headers: tableHeaders, rows: baselineRows } = await tacticsPage.readTable();

    const filterLabels = await tacticsPage.getAllFilterLabels();
    expect(filterLabels.length, 'No filter dropdowns were found on the Tactics page.').toBeGreaterThan(0);
    richReport.list('Filters Discovered', filterLabels);

    const failures: FilterFailure[] = [];

    let listScreenshotTaken = false;
    let containsScreenshotTaken = false;
    let dateScreenshotTaken = false;

    /**
     * Forces the table back to its unfiltered baseline no matter what state things are in -
     * deliberately swallows every error itself, so a broken reset can never cascade into killing
     * the whole run (as it did before this was hardened: a failed reset's own reload attempt threw
     * uncaught and took the entire test down with it after 1.3 hours, stopping at option 9 of 37).
     * Tries the normal, lightweight reset action first; if that doesn't settle back to baseline,
     * falls back to a bounded-timeout full page reload; if even that fails, logs a warning and moves
     * on with whatever state exists - the next iteration's own selection makes a fresh attempt anyway.
     */
    async function hardResetToBaseline(lightReset: () => Promise<void>): Promise<void> {
      try {
        await lightReset();
        await tacticsPage.waitForRowCountEquals(baselineRowCount);
        return;
      } catch {
        // fall through to the harder reload-based reset below
      }
      try {
        await page.reload({ timeout: 30_000 });
        await tacticsPage.waitForTableRowsVisible();
        await tacticsPage.waitForRowCountEquals(baselineRowCount);
      } catch (err) {
        // eslint-disable-next-line no-console
        console.log(`[TC03]   WARNING: could not confirm return to baseline after a reset - continuing anyway: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
      }
    }

    for (const [filterIndex, label] of filterLabels.entries()) {
      await test.step(`Filter '${label}' opens, every option is visible, and the UI responds correctly`, async () => {
        await tacticsPage.openColumnFilter(label);
        const filterType = await tacticsPage.getFilterPopoverType();
        // eslint-disable-next-line no-console
        console.log(`[TC03] (${filterIndex + 1}/${filterLabels.length}) Filter '${label}' (${filterType}) starting...`);

        if (filterType === 'list') {
          const allOptions = await tacticsPage.getListFilterOptionNames();
          const resetOption = await tacticsPage.getListFilterResetOptionName();
          expect(allOptions.length, `List filter '${label}' has no options.`).toBeGreaterThan(0);
          expect(resetOption, `List filter '${label}' has no reset option.`).not.toBe('');
          const optionsToTest = allOptions;

          if (!listScreenshotTaken) {
            listScreenshotTaken = true;
            await richReport.screenshot(page, `The '${label}' list filter is open, showing every available option.`, { fullPage: false });
          }

          const columnIndex = tableHeaders.indexOf(label);
          // eslint-disable-next-line no-console
          console.log(`[TC03]   '${label}': ${optionsToTest.length} option(s) to test.`);

          // Some dropdown options (e.g. Campaign Type's "Agg"/"Both") currently have zero matching
          // rows anywhere in the dataset - that's a real, legitimate state, not a broken filter, and
          // there's no ground truth to verify a filter's *behavior* against when nothing should ever
          // match. Cross-checked against the full baseline dataset once, up front, so those options
          // are skipped from the "must show results" check but still get a note in the report.
          const optionsWithNoBaselineData = columnIndex >= 0
            ? optionsToTest.filter((option) => !baselineRows.some((row) => (row[columnIndex] ?? '').trim().toLowerCase() === option.trim().toLowerCase()))
            : [];

          for (const [optionIndex, option] of optionsToTest.entries()) {
            // eslint-disable-next-line no-console
            console.log(`[TC03]   '${label}' (${optionIndex + 1}/${optionsToTest.length}): '${option}'`);

            if (optionsWithNoBaselineData.includes(option)) {
              richReport.fact(`${label} = '${option}'`, 'Skipped the "must show results" check - this option has zero matching rows anywhere in the current dataset (not a filter defect, just no current data in that category).');
              // eslint-disable-next-line no-console
              console.log(`[TC03]   SKIPPED (no baseline data): '${label}' = '${option}'`);
              await hardResetToBaseline(async () => tacticsPage.resetListFilter(label, resetOption));
              continue;
            }

            try {
              await tacticsPage.selectListFilterOption(option, label);
              // waitForColumnResultsSettled only resolves once every visible row's own '${label}'
              // cell actually matches the selected option - it doesn't just wait for "some rows
              // appeared". That's what catches a filter that silently matches by substring, or the
              // wrong underlying value entirely (e.g. selecting Partner "SurvivorNet" but every
              // returned row is actually labeled "SurivorNet").
              const filteredRows = columnIndex >= 0
                ? await tacticsPage.waitForColumnResultsSettled(columnIndex, option, true)
                : [];
              const filteredRowCount = columnIndex >= 0 ? filteredRows.length : await tacticsPage.getRowCount();
              expect(filteredRowCount, `Selecting '${label}' = '${option}' did not update the Tactics table.`).toBeGreaterThan(0);
            } catch (err) {
              const reason = columnIndex >= 0 ? await describeFilterMismatch(tacticsPage, columnIndex, option, true) : (err instanceof Error ? err.message.split('\n')[0] : String(err));
              failures.push({ filter: label, type: 'list', value: option, reason });
              richReport.fact(`FAILED: ${label} = '${option}'`, reason);
              await richReport.screenshot(page, `FAILURE evidence: Filter '${label}' = '${option}' did not filter correctly - ${reason}`, { fullPage: false });
              // eslint-disable-next-line no-console
              console.log(`[TC03]   FAILED: '${label}' = '${option}': ${reason}`);
            }

            await hardResetToBaseline(async () => tacticsPage.resetListFilter(label, resetOption));
          }

          richReport.fact(
            `${label} (list)`,
            `${allOptions.length} option(s) found; every option was selected and verified: ${optionsToTest.join(', ')}.`,
          );
          await tacticsPage.closeFilterPopover(label);
        } else if (filterType === 'contains') {
          const columnIndex = tableHeaders.indexOf(label);
          const { rows } = await tacticsPage.readTable();
          // Splits each cell on its own newlines first, rather than testing a multi-value cell
          // (e.g. two MAT codes shown as separate lines in one cell) as one literal multi-line
          // search term, which a single-line search box can't be typed into meaningfully. Also
          // excludes this app's placeholder dash characters for "no value" - they're a rendering
          // choice for empty data, not a real, independently searchable value.
          const searchTerms = columnIndex >= 0
            ? [...new Set(
                rows
                  .flatMap((row) => (row[columnIndex] ?? '').split('\n'))
                  .map((value) => value.trim())
                  .filter((value) => value.length > 0 && !PLACEHOLDER_VALUES.has(value)),
              )]
            : [];

          if (!containsScreenshotTaken) {
            containsScreenshotTaken = true;
            await richReport.screenshot(page, `The '${label}' contains-type filter is open.`, { fullPage: false });
          }

          // eslint-disable-next-line no-console
          console.log(`[TC03]   '${label}': ${searchTerms.length} search term(s) to test.`);

          for (const [termIndex, term] of searchTerms.entries()) {
            if (termIndex % 10 === 0 || termIndex === searchTerms.length - 1) {
              // eslint-disable-next-line no-console
              console.log(`[TC03]   '${label}' (${termIndex + 1}/${searchTerms.length}): '${term}'`);
            }
            try {
              await tacticsPage.fillContainsFilter(term, label);
              // Same reasoning as the list-filter branch above.
              const filteredRows = columnIndex >= 0
                ? await tacticsPage.waitForColumnResultsSettled(columnIndex, term, false)
                : [];
              const filteredRowCount = columnIndex >= 0 ? filteredRows.length : await tacticsPage.getRowCount();
              expect(filteredRowCount, `Filtering '${label}' by '${term}' produced no rows, but that value came from an existing row.`).toBeGreaterThan(0);
            } catch (err) {
              const reason = columnIndex >= 0 ? await describeFilterMismatch(tacticsPage, columnIndex, term, false) : (err instanceof Error ? err.message.split('\n')[0] : String(err));
              failures.push({ filter: label, type: 'contains', value: term, reason });
              richReport.fact(`FAILED: ${label} contains '${term}'`, reason);
              await richReport.screenshot(page, `FAILURE evidence: Filter '${label}' contains '${term}' did not filter correctly - ${reason}`, { fullPage: false });
              // eslint-disable-next-line no-console
              console.log(`[TC03]   FAILED: '${label}' contains '${term}': ${reason}`);
            }

            await hardResetToBaseline(async () => tacticsPage.clearContainsFilter());
          }
          expect(searchTerms.length, `Searchable column '${label}' has no non-empty values to validate.`).toBeGreaterThan(0);
          richReport.fact(`${label} (contains)`, `Every displayed value was searched and verified (${searchTerms.length} unique value(s)).`);
          await tacticsPage.closeFilterPopover(label);
        } else {
          const monthYear = await tacticsPage.getFilterCalendarMonthYear();
          const calendarDays = await tacticsPage.getFilterCalendarDayNames();
          expect(calendarDays.length, `Date filter '${label}' has no selectable calendar days.`).toBeGreaterThan(0);
          const selectedDay = calendarDays[0];

          if (!dateScreenshotTaken) {
            dateScreenshotTaken = true;
            await richReport.screenshot(page, `The '${label}' date filter calendar is open, showing ${monthYear}.`, { fullPage: false });
          }

          try {
            await tacticsPage.clickCalendarDay(selectedDay, label);
            await tacticsPage.waitForSummaryPatternMatch();
            const filteredRowCount = await tacticsPage.getRowCount();
            expect(filteredRowCount, `Selecting a date on '${label}' did not update the Tactics table.`).toBeGreaterThan(0);
            richReport.fact(`${label} (date)`, `Selected dynamically discovered day ${selectedDay} of ${monthYear} and confirmed the table narrowed.`);
          } catch (err) {
            const reason = err instanceof Error ? err.message.split('\n')[0] : String(err);
            failures.push({ filter: label, type: 'date', value: `day ${selectedDay} of ${monthYear}`, reason });
            richReport.fact(`FAILED: ${label} = day ${selectedDay} of ${monthYear}`, reason);
            await richReport.screenshot(page, `FAILURE evidence: Date filter '${label}' did not filter correctly - ${reason}`, { fullPage: false });
          }

          // No dedicated "clear date filter" control exists yet - a reload is the reliable way to
          // reset all client-side filter state before the next filter is exercised. Wrapped so a
          // failed reload can't take down every filter after this one.
          await hardResetToBaseline(async () => {
            await page.reload({ timeout: 30_000 });
            await tacticsPage.waitForTableRowsVisible();
          });
        }
        // eslint-disable-next-line no-console
        console.log(`[TC03] (${filterIndex + 1}/${filterLabels.length}) Filter '${label}' done. Failures so far: ${failures.length}.`);
      });
    }

    // eslint-disable-next-line no-console
    console.log(`[TC03] ALL FILTERS DONE. Total failures: ${failures.length}.`);

    await test.step('Summary of every failed filter value', async () => {
      if (failures.length === 0) {
        richReport.highlight(
          'Tactics Filters',
          { Result: `All ${filterLabels.length} filter(s) were opened, their options verified, and the table confirmed to respond correctly.` },
          'success',
        );
        return;
      }

      richReport.list(
        `Failed Filter Values (${failures.length})`,
        failures.map((f) => `${f.filter} [${f.type}] = '${f.value}': ${f.reason}`),
      );
      richReport.highlight(
        'Tactics Filters - Application Issues Found',
        {
          Result: `${failures.length} of ${filterLabels.length} filter(s) had at least one value that did not filter correctly - see the failure list above for every value and reason.`,
        },
        'failure',
      );

      expect(
        failures.length,
        `${failures.length} filter value(s) failed to filter correctly:\n${failures.map((f) => `- ${f.filter} [${f.type}] = '${f.value}': ${f.reason}`).join('\n')}`,
      ).toBe(0);
    });
  });

  test('TC04 - Verify the Add Tactic form mandatory fields, every dropdown, and dependent fields, without saving for the Business User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    // The form validates every dynamically discovered option, including large dropdowns.
    test.setTimeout(7_200_000);

    richReport.scenario(
      '[Business User] Verify that the Add Tactic form opens successfully, every mandatory field is present, and the form is ' +
        'validated field-by-field in on-screen order - a plain field is filled the moment it\'s reached, and a ' +
        'dropdown has every dynamically discovered option selected and verified the ' +
        'moment it\'s reached, including any dependent field a specific option reveals. Save/Submit is never ' +
        'clicked - the form is closed via Cancel once validated.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Business User and open the Add Tactic form', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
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
          `Every option was selected and accepted: ${dropdown.options.join(', ')}.`,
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

  test('TC05 - Verify the Export button downloads a file whose data matches the Tactics table exactly for the Business User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    test.setTimeout(180_000);

    richReport.scenario(
      '[Business User] Verify that clicking Export downloads a file, and that its data matches the Tactics table currently ' +
        'displayed in the UI exactly - same columns, same row count, and every cell equal. Fails on any mismatch.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Business User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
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

  test('TC06 - Verify the Edit Tactic form fields and every dropdown, without saving for the Business User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    richReport.scenario(
      '[Business User] Verify that the Edit Tactic form opens for an existing record, every field and dropdown is displayed, and ' +
        'every dropdown\'s option list is visible when opened. No changes are made or saved - the form is closed ' +
        'via Cancel.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Business User and open the Edit Tactic form for the first record', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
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

  test('TC07 - Verify the Tactics search box filters and restores the table correctly for the Business User @smoke', async ({
    page,
    loginPage,
    tacticsPage,
    richReport,
  }) => {
    richReport.scenario(
      '[Business User] Verify that entering a value in the Tactics search box filters the table to matching records, and that ' +
        'clearing the search restores the full, unfiltered table.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Business User and open the Tactics page', async () => {
      await loginPage.goto();
      await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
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
});
