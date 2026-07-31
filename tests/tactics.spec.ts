import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/page-fixtures';
import { DROPDOWN_OPTION_PRINT_LIMIT, FILTER_COLUMNS, TacticsPage } from '../pages/tactics.page';
import type { RichReport } from '../utils/rich-report';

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

test('TC04 - Verify the Tactics page global search, every column filter (list, contains, and date types), and the Edit/Add Program dropdowns @smoke', async ({
  page,
  loginPage,
  tacticsPage,
  richReport,
}) => {
  // This page's table has no pagination and currently carries several hundred rows - reading and
  // re-reading it across 15 column filters plus two full modal-dropdown passes comfortably exceeds
  // the suite's default 180s test timeout on a data set this size, without any single step hanging.
  test.setTimeout(300_000);

  richReport.scenario(
    'Verify the Tactics page after login: the data table loads with records, the search box and every column ' +
      'filter narrow the table correctly, and the Edit/Add forms expose working, non-empty dropdowns without ' +
      'saving any changes.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  // The default viewport can push this wide table's column filter buttons off-screen - force a
  // real viewport before this test needs one.
  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in and open the Tactics page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();

    // "Tactics" also labels a pipeline-stage button on Operations Home, in addition to this
    // sidebar nav link - gotoTactics() matches the real <a> navigation link specifically.
    await tacticsPage.gotoTactics();
    await richReport.screenshot(page, 'Login Successful - Dashboard', { fullPage: false });
  });

  let totalRecords = 0;
  let rows: string[][] = [];

  await test.step('Confirm the Tactics table loads with records', async () => {
    await tacticsPage.waitForTableRowsVisible();
    await richReport.screenshot(page, 'Tactics Page', { fullPage: false });

    const { headers, rows: allRows } = await tacticsPage.readTable();
    rows = allRows;
    totalRecords = rows.length;
    expect(totalRecords, 'No records found in the Tactics table.').toBeGreaterThan(0);

    richReport.fact('Tactics Table Data', `Columns: ${headers.join(', ')}\n\nTotal Records: ${totalRecords}`);
    await richReport.screenshot(page, 'Tactics Table - Populated', { fullPage: false });
  });

  await test.step('Search narrows the table to matching rows', async () => {
    const candidateTerms = rows.map((row) => row[1]?.trim() ?? '').filter((v) => v !== '' && v !== '—');
    const searchTerm = candidateTerms[Math.floor(Math.random() * candidateTerms.length)];

    await tacticsPage.searchTactics(searchTerm);
    await tacticsPage.waitForSummaryPatternMatch();

    // The summary counter and the table body can update in separate render passes - wait for the
    // rows themselves to actually reflect the search term before reading them, rather than
    // trusting the counter text alone.
    const searchRows = await tacticsPage.waitForSearchResultsSettled(searchTerm);

    expect(searchRows.length, `Searching for '${searchTerm}' returned no results.`).toBeGreaterThan(0);
    expect(
      searchRows.every((row) => row.join(' | ').toLowerCase().includes(searchTerm.toLowerCase())),
      `Search results do not all contain '${searchTerm}'.`,
    ).toBe(true);

    richReport.fact(
      'Search Validation',
      `Searched Value: ${searchTerm}\n\nMatching Records: ${searchRows.length} (out of ${totalRecords} total)`,
    );
    await richReport.screenshot(page, `Tactics - Search Results for '${searchTerm}'`, { fullPage: false });

    await tacticsPage.clearSearch();
    await tacticsPage.waitForRowCountEquals(totalRecords);
  });

  await test.step('Every column filter narrows the table correctly and clears afterward', async () => {
    // Every column filter is verified independently and cleared at the end of each iteration so
    // results never carry over between filters.
    for (const [label, colIndex] of FILTER_COLUMNS) {
      await tacticsPage.openColumnFilter(label);
      const filterType = await tacticsPage.getFilterPopoverType();

      if (filterType === 'list') {
        const optionNames = await tacticsPage.getListFilterOptionNames();
        expect(optionNames.length, `'${label}' filter has no selectable values.`).toBeGreaterThan(0);

        const chosen = await tacticsPage.selectFirstListFilterOption();
        await tacticsPage.waitForSummaryPatternMatch();

        const { rows: filteredRows } = await tacticsPage.readTable();
        expect(filteredRows.length, `Filtering '${label}' by '${chosen}' returned no records.`).toBeGreaterThan(0);
        const mismatches = filteredRows.filter((row) => row[colIndex]?.trim() !== chosen);
        expect(
          mismatches.length === 0,
          `'${label}' filter shows rows not matching '${chosen}': ${JSON.stringify(mismatches.slice(0, 3))}`,
        ).toBe(true);

        richReport.fact(
          `Filter - ${label}`,
          `Type: Dropdown List\nAvailable Values: ${optionNames.join(', ')}\nSelected Value: ${chosen}\n\n` +
            `Filtered Records: ${filteredRows.length} (out of ${totalRecords} total)`,
        );
        await richReport.screenshot(page, `Tactics - ${label} Filter Applied`, { fullPage: false });

        // Selecting "Any" clears the filter and auto-closes the popover, the same way choosing a
        // real value did above - no separate close step needed for this type.
        await tacticsPage.resetListFilterToAny(label);
        await tacticsPage.waitForRowCountEquals(totalRecords);
      } else if (filterType === 'contains') {
        const candidates = rows.map((row) => row[colIndex]?.trim() ?? '').filter((v) => v !== '' && v !== '—');

        if (candidates.length === 0) {
          richReport.fact(
            `Filter - ${label}`,
            `Type: Contains Search\nNo non-empty values exist in the '${label}' column, so value-based filtering could not be verified.`,
          );
          await tacticsPage.closeFilterPopover(label);
        } else {
          const term = candidates[Math.floor(Math.random() * candidates.length)];
          await tacticsPage.fillContainsFilter(term);
          await tacticsPage.waitForSummaryPatternMatch();

          const { rows: filteredRows } = await tacticsPage.readTable();
          expect(filteredRows.length, `Filtering '${label}' by '${term}' returned no records.`).toBeGreaterThan(0);
          expect(
            filteredRows.every((row) => (row[colIndex] ?? '').toLowerCase().includes(term.toLowerCase())),
            `'${label}' filter returned a row whose value doesn't contain '${term}'.`,
          ).toBe(true);

          richReport.fact(
            `Filter - ${label}`,
            `Type: Contains Search\nSelected Value: ${term}\n\nFiltered Records: ${filteredRows.length} (out of ${totalRecords} total)`,
          );
          await richReport.screenshot(page, `Tactics - ${label} Filter Applied`, { fullPage: false });

          await tacticsPage.clearContainsFilter();
          await tacticsPage.waitForRowCountEquals(totalRecords);
          await tacticsPage.closeFilterPopover(label);
        }
      } else {
        const dayNumber = '15';
        const thresholdDate = await tacticsPage.getDateFilterThreshold(dayNumber);

        await tacticsPage.clickCalendarDay(dayNumber);
        await tacticsPage.waitForSummaryPatternMatch();

        const { rows: filteredRows } = await tacticsPage.readTable();
        const dateCellPattern = /^\d{4}-\d{2}-\d{2}$/;
        const cellValues = filteredRows.map((row) => (row[colIndex] ?? '').trim());

        expect(
          cellValues.every((d) => dateCellPattern.test(d)),
          `'${label}' filter kept a row with a non-date value.`,
        ).toBe(true);
        expect(
          cellValues.every((d) => d >= thresholdDate),
          `'${label}' filter includes a date before ${thresholdDate} - expected on/after semantics.`,
        ).toBe(true);

        richReport.fact(
          `Filter - ${label}`,
          `Type: Date Picker (on/after ${thresholdDate})\n\nFiltered Records: ${filteredRows.length} (out of ${totalRecords} total)`,
        );
        await richReport.screenshot(page, `Tactics - ${label} Filter Applied`, { fullPage: false });

        // The popover's own hint text says "Click a highlighted date to clear" - re-clicking the
        // same day toggles the filter off.
        await tacticsPage.clickCalendarDay(dayNumber);
        await tacticsPage.waitForRowCountEquals(totalRecords);
        await tacticsPage.closeFilterPopover(label);
      }
    }

    richReport.highlight(
      'Column Filters',
      { Result: `Verified filters for ${FILTER_COLUMNS.map(([label]) => label).join(', ')}` },
      'success',
    );
  });

  await test.step('Edit Program - every dropdown has non-empty options (verified, then cancelled without saving)', async () => {
    await tacticsPage.openEditProgramModalForFirstRow();
    await richReport.screenshot(page, 'Edit Program - Opened', { fullPage: false });

    await verifyModalDropdowns(tacticsPage, page, richReport, 'Edit Program');

    await tacticsPage.cancelEditProgramModal();
  });

  await test.step('Add New Program - every dropdown has non-empty options (verified, then cancelled without saving)', async () => {
    await tacticsPage.openAddProgramModal();
    await richReport.screenshot(page, 'Add New Program - Opened', { fullPage: false });

    await verifyModalDropdowns(tacticsPage, page, richReport, 'Add New Program');

    await tacticsPage.cancelAddProgramModal();

    richReport.highlight(
      'Modal Dropdowns',
      { Result: 'Every dropdown on the Edit Program and Add New Program forms has non-empty options' },
      'success',
    );
  });
});

/**
 * Inspects every native <select> field on the currently open Edit/Add modal. Each field is
 * clicked open (headless Chrome renders the native options list in-page, so it shows up in the
 * screenshot), screenshotted while expanded, then closed with Escape - which leaves its value
 * untouched. Neither modal is saved, so this never modifies or creates a record.
 */
async function verifyModalDropdowns(
  tacticsPage: TacticsPage,
  page: Page,
  richReport: RichReport,
  modalLabel: string,
): Promise<void> {
  const pairs = await tacticsPage.getModalDropdownFields();
  expect(pairs.length, `No dropdown fields found on the ${modalLabel} form.`).toBeGreaterThan(0);

  const summaryLines: string[] = [];
  for (const { label, select } of pairs) {
    const options = await tacticsPage.getSelectOptionTexts(select);
    expect(options.length, `'${label}' dropdown on the ${modalLabel} form has no options.`).toBeGreaterThan(0);

    await tacticsPage.openSelectDropdown(select);
    // Not full-page: this modal sits above a 400+ row table, and some selects (e.g. "Program")
    // have 300+ options - a full-page capture here is both far slower and buries the actual
    // evidence (the expanded dropdown) inside one huge stitched image.
    await richReport.screenshot(page, `${modalLabel} - ${label} Dropdown Expanded`, { fullPage: false });
    await tacticsPage.closeSelectDropdown(select);

    if (options.length > DROPDOWN_OPTION_PRINT_LIMIT) {
      summaryLines.push(`${label}: Options: ${options.length} available`);
    } else {
      summaryLines.push(`${label}: Options (${options.length}): ${options.join(', ')}`);
    }
  }

  richReport.list(`${modalLabel} Dropdowns`, summaryLines);
}
