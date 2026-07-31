import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

const WAIT_TIMEOUT = 60_000;

const SEARCH_BOX_XPATH = "//input[contains(@placeholder,'Search all columns')]";
const FILTER_POPOVER_RAW = "//div[contains(@class,'shadow-lg') and contains(@class,'animate-fade-in')]";
const SUMMARY_PATTERN = /\d+ of \d+ programs/;

// Right after navigation the table renders shimmering skeleton placeholder rows
// (real <tr> elements with empty cells, tagged with an "animate-shimmer" class)
// for a second or two before the real 400+ rows load - reading the table while
// only skeleton rows are present would silently return a handful of empty rows
// instead of failing, so every row-count check excludes them.
const ROWS_XPATH = "xpath=//table/tbody/tr[not(.//*[contains(@class,'animate-shimmer')])]";

// Dropdowns with more options than this (e.g. Program, with 300+) print just a
// count in the report instead of the full option list.
export const DROPDOWN_OPTION_PRINT_LIMIT = 50;

// Table column headers, in on-screen order, paired with their 0-based cell index -
// used to verify a filter only narrows the table to rows matching its own column.
export const FILTER_COLUMNS: Array<[string, number]> = [
  ['Channel', 0],
  ['Partner', 1],
  ['Program', 2],
  ['Brand', 3],
  ['Indication', 4],
  ['Audience', 5],
  ['Asset Type', 6],
  ['Expected Engagement', 7],
  ['HCP Campaign Tracker', 8],
  ['Launch Date', 9],
  ['Campaign Type', 11],
  ['MAT Code', 12],
  ['Status', 13],
  ['Contract Owner', 14],
  ['Notes', 15],
];

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function parseMonthYear(text: string): { year: number; monthIndex: number } {
  const [monthName, yearStr] = text.trim().split(/\s+/);
  return { year: parseInt(yearStr, 10), monthIndex: MONTH_NAMES.indexOf(monthName) };
}

/**
 * Locators and flows for the Tactics screen: the data table (search, column filters,
 * Edit/Add Program modals). Ported from the original Selenium/inline-locator smoke test -
 * the Edit/Add modal's dropdown check deliberately keeps that suite's click-to-open +
 * screenshot approach (see {@link TacticsPage.openSelectDropdown}), rather than reading
 * each <select>'s options via the DOM only.
 */
export class TacticsPage extends BasePage {
  private readonly tacticsNavLink: Locator;
  private readonly pageHeading: Locator;
  private readonly searchInput: Locator;
  private readonly rows: Locator;
  private readonly tableHeaderCells: Locator;
  private readonly editFirstRowButton: Locator;
  private readonly addButton: Locator;
  private readonly cancelButton: Locator;
  private readonly editProgramHeading: Locator;
  private readonly addProgramHeading: Locator;

  constructor(page: Page) {
    super(page);
    this.tacticsNavLink = page.locator("xpath=//a[normalize-space()='Tactics']");
    this.pageHeading = page.locator("xpath=//h1[normalize-space()='Tactics']");
    this.searchInput = page.locator(`xpath=${SEARCH_BOX_XPATH}`);
    this.rows = page.locator(ROWS_XPATH);
    this.tableHeaderCells = page.locator('xpath=//table/thead//th');
    this.editFirstRowButton = page.locator("xpath=(//button[normalize-space()='Edit'])[1]");
    this.addButton = page.locator("xpath=//button[normalize-space()='Add']");
    this.cancelButton = page.locator("xpath=//button[normalize-space()='Cancel']");
    this.editProgramHeading = page.locator("xpath=//h2[normalize-space()='Edit Program']");
    this.addProgramHeading = page.locator("xpath=//h2[normalize-space()='Add New Program']");
  }

  // ----- Navigation -----

  /** Clicks the sidebar "Tactics" link (the real <a> nav link, not the same-named pipeline-stage
   * button on Operations Home) and waits for the page heading to render. */
  async gotoTactics(): Promise<void> {
    await this.click(this.tacticsNavLink);
    await expect(this.pageHeading).toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  // ----- Table -----

  async waitForTableRowsVisible(): Promise<void> {
    await expect(this.rows.first()).toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  async getRowCount(): Promise<number> {
    return this.rows.count();
  }

  /** Polls until the (debounced) "<N> of <M> programs" summary counter reflects the latest
   * search/filter change. The counter and the table body can update in separate render passes,
   * so callers still need to re-read the table afterward rather than trusting the counter alone. */
  async waitForSummaryPatternMatch(): Promise<void> {
    await expect
      .poll(async () => SUMMARY_PATTERN.test(await this.page.locator('body').innerText()), { timeout: WAIT_TIMEOUT })
      .toBe(true);
  }

  async waitForRowCountEquals(expected: number): Promise<void> {
    await expect.poll(() => this.getRowCount()).toBe(expected);
  }

  /** Return {headers, rows} for the Tactics table. Read with a single evaluate() call instead of
   * one innerText per cell - with 400+ rows, doing that through individual locator round-trips is
   * drastically slower. */
  async readTable(): Promise<{ headers: string[]; rows: string[][] }> {
    const thCount = await this.tableHeaderCells.count();
    const headers: string[] = [];
    for (let i = 0; i < thCount; i++) {
      const text = (await this.tableHeaderCells.nth(i).innerText()).split('\n')[0].trim();
      if (text) headers.push(text);
    }

    const rows = await this.page.evaluate((headerCount) => {
      return Array.from(document.querySelectorAll('table tbody tr'))
        .filter((tr) => !tr.querySelector('.animate-shimmer'))
        .map((tr) =>
          Array.from(tr.querySelectorAll('td'))
            .slice(0, headerCount)
            .map((td) => (td as HTMLElement).innerText.trim()),
        );
    }, headers.length);

    return { headers, rows };
  }

  // ----- Search -----

  async searchTactics(term: string): Promise<void> {
    await expect(this.searchInput).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.fill(this.searchInput, term);
  }

  /** Retries until every rendered row reflects the search term. */
  async waitForSearchResultsSettled(term: string): Promise<string[][]> {
    let rows: string[][] = [];
    await expect
      .poll(
        async () => {
          ({ rows } = await this.readTable());
          return rows.length > 0 && rows.every((row) => row.join(' | ').toLowerCase().includes(term.toLowerCase()));
        },
        { timeout: WAIT_TIMEOUT },
      )
      .toBe(true);
    return rows;
  }

  /** Delete via real key events - this app's search box only reacts to real key events, not the
   * value removal `.fill("")` does. */
  async clearSearch(): Promise<void> {
    await this.searchInput.press('Control+A');
    await this.searchInput.press('Delete');
  }

  // ----- Column filters -----

  private filterTriggerButton(label: string): Locator {
    return this.page.locator(`xpath=//button[@aria-label='Filter ${label}']`);
  }

  private getFilterPopover(): Locator {
    return this.page.locator(`xpath=${FILTER_POPOVER_RAW}`);
  }

  async openColumnFilter(label: string): Promise<void> {
    const trigger = this.filterTriggerButton(label);
    await expect(trigger).toBeVisible({ timeout: WAIT_TIMEOUT });
    await trigger.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await trigger.click();
    await expect(this.getFilterPopover()).toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  async getFilterPopoverType(): Promise<'list' | 'contains' | 'date'> {
    const popover = this.getFilterPopover();
    if (await popover.locator("xpath=.//button[normalize-space()='Any']").count()) return 'list';
    if (await popover.locator("xpath=.//input[@placeholder='Contains…']").count()) return 'contains';
    return 'date';
  }

  async closeFilterPopover(label: string): Promise<void> {
    await this.filterTriggerButton(label).click();
    await expect(this.getFilterPopover()).toBeHidden();
  }

  // List-type filter

  async getListFilterOptionNames(): Promise<string[]> {
    const optionButtons = this.getFilterPopover().locator("xpath=.//button[normalize-space()!='Any']");
    return (await optionButtons.allInnerTexts()).map((n) => n.trim());
  }

  /** Selects whichever real (non-"Any") option is first available and returns its name. */
  async selectFirstListFilterOption(): Promise<string> {
    const optionButtons = this.getFilterPopover().locator("xpath=.//button[normalize-space()!='Any']");
    const names = (await optionButtons.allInnerTexts()).map((n) => n.trim());
    const chosen = names[0];
    await optionButtons.nth(0).click();
    return chosen;
  }

  /** Selecting a real list value auto-closes the popover, so resetting to "Any" reopens it first. */
  async resetListFilterToAny(label: string): Promise<void> {
    const trigger = this.filterTriggerButton(label);
    await trigger.click();
    const reopenedPopover = this.getFilterPopover();
    await expect(reopenedPopover).toBeVisible({ timeout: WAIT_TIMEOUT });
    await reopenedPopover.locator("xpath=.//button[normalize-space()='Any']").click();
  }

  // Contains-type filter

  async fillContainsFilter(term: string): Promise<void> {
    await this.getFilterPopover().locator("xpath=.//input[@placeholder='Contains…']").fill(term);
  }

  /** Delete via real key events - this app's filter input only reacts to real key events, not the
   * value removal `.fill("")` does. */
  async clearContainsFilter(): Promise<void> {
    const liveInputBox = this.getFilterPopover().locator("xpath=.//input[@placeholder='Contains…']");
    await liveInputBox.press('Control+A');
    await liveInputBox.press('Delete');
  }

  // Date-type filter

  async getFilterCalendarMonthYear(): Promise<string> {
    return (
      await this.getFilterPopover()
        .locator("xpath=.//span[contains(@class,'font-semibold') and contains(@class,'text-primary')]")
        .innerText()
    ).trim();
  }

  /** The on/after threshold date (YYYY-MM-DD) for clicking `day` in the currently open calendar. */
  async getDateFilterThreshold(day: string): Promise<string> {
    const monthYearText = await this.getFilterCalendarMonthYear();
    const { year, monthIndex } = parseMonthYear(monthYearText);
    return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${day}`;
  }

  async clickCalendarDay(day: string): Promise<void> {
    await this.getFilterPopover()
      .locator(`xpath=.//button[normalize-space()='${day}']`)
      .click();
  }

  // ----- Edit / Add Program modals -----

  async openEditProgramModalForFirstRow(): Promise<void> {
    await this.click(this.editFirstRowButton);
    await expect(this.editProgramHeading).toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  async openAddProgramModal(): Promise<void> {
    await this.click(this.addButton);
    await expect(this.addProgramHeading).toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  async cancelEditProgramModal(): Promise<void> {
    await this.click(this.cancelButton);
    await expect(this.editProgramHeading).toBeHidden();
  }

  async cancelAddProgramModal(): Promise<void> {
    await this.click(this.cancelButton);
    await expect(this.addProgramHeading).toBeHidden();
  }

  /** Pairs each native <select> in the currently open Edit/Add modal with the text of its nearest
   * preceding <label>, so fields don't need to be hardcoded by position (which would silently
   * break if the form's field order changes). */
  async getModalDropdownFields(): Promise<Array<{ label: string; select: Locator }>> {
    const selects = this.page.locator('select');
    const count = await selects.count();
    const pairs: Array<{ label: string; select: Locator }> = [];

    for (let i = 0; i < count; i++) {
      const select = selects.nth(i);
      const precedingLabel = select.locator('xpath=preceding::label[1]');
      const labelText = (await precedingLabel.count())
        ? (await precedingLabel.innerText()).trim().replace(/\*+$/, '').trim()
        : '(unlabeled)';
      pairs.push({ label: labelText, select });
    }
    return pairs;
  }

  async getSelectOptionTexts(select: Locator): Promise<string[]> {
    return (await select.locator('option').allInnerTexts()).map((o) => o.trim());
  }

  /**
   * Opens a native <select>'s expanded options list, for visual evidence in a report screenshot
   * (headless Chromium does render a native select's expanded list in-page). Pair with
   * {@link closeSelectDropdown} once the caller has taken its screenshot - this never changes the
   * field's value, so neither modal ends up modified or saved.
   */
  async openSelectDropdown(select: Locator): Promise<void> {
    await select.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await select.click();
    await this.page.waitForTimeout(300);
  }

  /** Closes a dropdown opened via {@link openSelectDropdown} with Escape, which leaves its value untouched. */
  async closeSelectDropdown(select: Locator): Promise<void> {
    await select.press('Escape');
  }
}
