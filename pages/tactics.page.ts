import { expect, type Download, type Locator, type Page } from '@playwright/test';
import ExcelJS from 'exceljs';
import { BasePage } from './base.page';

const WAIT_TIMEOUT = 60_000;

// A dedicated, shorter timeout just for column-results-settled polling (not the general
// WAIT_TIMEOUT used for page loads etc.) - a real filter mismatch never resolves and always burns
// the full timeout waiting, so with dozens/hundreds of values exercised across every filter in
// TC03, a 60s-per-failure cost adds up fast. A correct filter settles in a couple of seconds at
// most, so 15s is still generous headroom for a slow real response.
const COLUMN_SETTLE_TIMEOUT = 15_000;

/** Builds a safe XPath string literal for a value that may itself contain quotes. */
function xpathLiteral(value: string): string {
  if (!value.includes("'")) return `'${value}'`;
  if (!value.includes('"')) return `"${value}"`;
  return `concat(${value
    .split("'")
    .map((part) => `'${part}'`)
    .join(`,"'",`)})`;
}

/** Generates a valid, unique value for a modal field based on its input `type`. */
function generateValueForField(type: string, label: string): string {
  const unique = Date.now();
  switch (type) {
    case 'email':
      return `qa.automation.${unique}@example.com`;
    case 'tel':
      return '2025551234';
    case 'url':
      return `https://example.com/qa-${unique}`;
    case 'date': {
      const date = new Date();
      date.setDate(date.getDate() + 14);
      return date.toISOString().slice(0, 10);
    }
    case 'number':
      return '100';
    default:
      return `QA Automation ${label} ${unique}`;
  }
}

/** A field paired with the text of its own nearest preceding `<label>` - so fields don't need to
 * be hardcoded by position (which would silently break if the form's field order changes). */
export interface ModalFieldInfo {
  label: string;
  mandatory: boolean;
  tag: 'select' | 'input' | 'textarea';
  type: string;
  locator: Locator;
}

/** One dropdown's verified options, and any dependent fields a specific option revealed. */
export interface ModalDropdownResult {
  label: string;
  options: string[];
  dependentFieldsByOption: Record<string, string[]>;
}

/** Reads an exported Tactics workbook (.xlsx) into the same {headers, rows} shape {@link TacticsPage.readTable} returns, for a direct comparison. */
export async function readExportedWorkbook(filePath: string): Promise<{ headers: string[]; rows: string[][] }> {
  const workbook = new ExcelJS.Workbook();
  const worksheet = filePath.toLowerCase().endsWith('.csv')
    ? await workbook.csv.readFile(filePath)
    : await workbook.xlsx.readFile(filePath).then(() => workbook.worksheets[0]);

  const headerRow = worksheet.getRow(1);
  const headers: string[] = [];
  headerRow.eachCell({ includeEmpty: false }, (cell) => headers.push(String(cell.value ?? '').trim()));

  const rows: string[][] = [];
  worksheet.eachRow((row, rowNumber) => {
    if (rowNumber === 1) return;
    const values: string[] = [];
    for (let i = 1; i <= headers.length; i++) {
      const cell = row.getCell(i);
      const raw = cell.value;
      const text =
        raw == null
          ? ''
          : typeof raw === 'object' && 'text' in (raw as Record<string, unknown>)
            ? String((raw as { text: unknown }).text)
            : raw instanceof Date
              ? raw.toISOString().slice(0, 10)
              : String(raw);
      values.push(text.trim());
    }
    rows.push(values);
  });

  return { headers, rows };
}

const SEARCH_BOX_XPATH = "//input[contains(@placeholder,'Search all columns')]";
const FILTER_POPOVER_RAW = "//div[contains(@class,'shadow-lg') and contains(@class,'animate-fade-in')]";
const SUMMARY_PATTERN = /\d+ of \d+ programs/;

// Right after navigation the table renders shimmering skeleton placeholder rows
// (real <tr> elements with empty cells, tagged with an "animate-shimmer" class)
// for a second or two before the real 400+ rows load - reading the table while
// only skeleton rows are present would silently return a handful of empty rows
// instead of failing, so every row-count check excludes them. Also excludes the app's own "No
// programs match your filters" empty-state row, which renders as a single <td colspan="..."> -
// without this, a filter matching zero real rows is miscounted as exactly 1 row.
const ROWS_XPATH = "xpath=//table/tbody/tr[not(.//*[contains(@class,'animate-shimmer')]) and not(.//td[@colspan])]";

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
  private readonly exportButton: Locator;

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
    this.exportButton = page.getByRole('button', { name: 'Export', exact: true });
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

    const rows = await this.readTableRowsOnly(headers.length);
    return { headers, rows };
  }

  /** Just the row data, given an already-known column count - skips re-reading all header cells'
   * text (a sequential .innerText() call per column) every time. Headers don't change while a
   * filter/search is being exercised, so a polling loop that re-reads the table on every tick
   * (see {@link waitForSearchResultsSettled}, {@link waitForColumnResultsSettled}) should only
   * pay for the row scan, not repeat ~17 header round trips on every single poll iteration - that
   * repeated header re-read was the dominant cost of testing every value of every filter. */
  private async readTableRowsOnly(columnCount: number): Promise<string[][]> {
    return this.page.evaluate((count) => {
      return Array.from(document.querySelectorAll('table tbody tr'))
        // Excludes both the shimmering skeleton placeholder AND the app's own "No programs match
        // your filters" empty-state row - that row renders as a single <td colspan="..."> spanning
        // the whole table, not one cell per column. Without this, a filter that legitimately
        // matches zero rows gets misread as "1 row" whose cells beyond the first are `undefined`,
        // which looks exactly like (and was previously misreported as) a real data mismatch.
        .filter((tr) => !tr.querySelector('.animate-shimmer') && !tr.querySelector('td[colspan]'))
        .map((tr) =>
          Array.from(tr.querySelectorAll('td'))
            .slice(0, count)
            .map((td) => (td as HTMLElement).innerText.trim()),
        );
    }, columnCount);
  }

  // ----- Search -----

  async searchTactics(term: string): Promise<void> {
    await expect(this.searchInput).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.fill(this.searchInput, term);
  }

  /** Retries until every rendered row reflects the search term. */
  async waitForSearchResultsSettled(term: string): Promise<string[][]> {
    const columnCount = await this.tableHeaderCells.count();
    let rows: string[][] = [];
    await expect
      .poll(
        async () => {
          rows = await this.readTableRowsOnly(columnCount);
          return rows.length > 0 && rows.every((row) => row.join(' | ').toLowerCase().includes(term.toLowerCase()));
        },
        { timeout: WAIT_TIMEOUT },
      )
      .toBe(true);
    return rows;
  }

  /** Waits for a column-level filter/search to render only rows matching `term`. */
  async waitForColumnResultsSettled(columnIndex: number, term: string, exact: boolean): Promise<string[][]> {
    const columnCount = await this.tableHeaderCells.count();
    let rows: string[][] = [];
    await expect
      .poll(
        async () => {
          rows = await this.readTableRowsOnly(columnCount);
          return rows.length > 0 && rows.every((row) => {
            //Both are equal means using this below line
            //const value = (row[columnIndex] ?? '').trim().toLowerCase();
            //no dropdown value and records space like this means please use beloe line
            const value = (row[columnIndex] ?? '').trim().toLowerCase().replace(/\s+/g, '');
            //Both values then match even when one has spaces and the other does not.
            const expected = term.trim().toLowerCase().replace(/\s+/g, '');
            //both are  equal means please use below line
            //const expected = term.trim().toLowerCase();
            return exact ? value === expected : value.includes(expected);
          });
        },
        { timeout: COLUMN_SETTLE_TIMEOUT },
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

  /** Re-opens the filter popover if it's unexpectedly gone - this app's filter popover can, on
   * occasion, close itself shortly after opening (root cause not pinned down; empirically
   * intermittent and not tied to any one specific read/action), so every action that depends on it
   * being open re-confirms that immediately beforehand rather than trusting it stayed open. */
  private async ensurePopoverOpen(label: string): Promise<void> {
    const isOpen = await this.getFilterPopover().isVisible().catch(() => false);
    if (!isOpen) {
      await this.openColumnFilter(label);
    }
  }

  async getFilterPopoverType(): Promise<'list' | 'contains' | 'date'> {
    const popover = this.getFilterPopover();
    if (await popover.locator("xpath=.//button[normalize-space()='Any']").count()) return 'list';
    if (await popover.locator("xpath=.//input[@placeholder='Contains…']").count()) return 'contains';
    return 'date';
  }

  async closeFilterPopover(label: string): Promise<void> {
    // If the popover already closed itself (see {@link ensurePopoverOpen}), clicking the trigger
    // now would toggle it back OPEN instead of closing it - only click when it's still visible.
    const isOpen = await this.getFilterPopover().isVisible().catch(() => false);
    if (isOpen) {
      await this.filterTriggerButton(label).click();
      await expect(this.getFilterPopover()).toBeHidden();
    }
  }

  // List-type filter

  async getListFilterOptionNames(): Promise<string[]> {
    const optionButtons = this.getFilterPopover().locator('xpath=.//button');
    // Collapses internal whitespace too (not just leading/trailing), matching what XPath's own
    // normalize-space() would produce - {@link selectListFilterOption} clicks by an exact
    // normalize-space() match, which silently never matches (and hangs) if a name here still has
    // an embedded newline/double space that the live button's normalized text no longer has.
    return (await optionButtons.allInnerTexts()).slice(1).map((n) => n.trim().replace(/\s+/g, ' '));
  }

  /** Reads the list filter's leading reset option (for example, “All” or “Any”) live from the UI. */
  async getListFilterResetOptionName(): Promise<string> {
    return (await this.getFilterPopover().locator('xpath=.//button').first().innerText()).trim().replace(/\s+/g, ' ');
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
  async resetListFilter(label: string, resetOption: string): Promise<void> {
    const trigger = this.filterTriggerButton(label);
    await trigger.click();
    const reopenedPopover = this.getFilterPopover();
    await expect(reopenedPopover).toBeVisible({ timeout: WAIT_TIMEOUT });
    await reopenedPopover.locator(`xpath=.//button[normalize-space()=${xpathLiteral(resetOption)}]`).click();
  }

  // Contains-type filter

  async fillContainsFilter(term: string, label: string): Promise<void> {
    await this.ensurePopoverOpen(label);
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

  /** Day values currently offered by the open date picker, read from its enabled calendar buttons. */
  async getFilterCalendarDayNames(): Promise<string[]> {
    const buttons = this.getFilterPopover().locator("xpath=.//button[not(@disabled)]");
    const texts = await buttons.allInnerTexts();
    return [...new Set(texts.map((text) => text.trim()).filter((text) => /^\d{1,2}$/.test(text)))];
  }

  /** The on/after threshold date (YYYY-MM-DD) for clicking `day` in the currently open calendar. */
  async getDateFilterThreshold(day: string): Promise<string> {
    const monthYearText = await this.getFilterCalendarMonthYear();
    const { year, monthIndex } = parseMonthYear(monthYearText);
    return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${day}`;
  }

  async clickCalendarDay(day: string, label: string): Promise<void> {
    await this.ensurePopoverOpen(label);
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

  // ----- Dynamic filter discovery -----

  /** Every column's filter label, in on-screen order - read live from the filter trigger buttons'
   * own aria-labels rather than a hardcoded list, so a newly added/removed filterable column is
   * picked up automatically instead of silently going untested. */
  async getAllFilterLabels(): Promise<string[]> {
    const buttons = this.page.locator("xpath=//button[starts-with(@aria-label,'Filter ')]");
    const ariaLabels = await buttons.evaluateAll((elements) => elements.map((element) => element.getAttribute('aria-label') ?? ''));
    return ariaLabels.map((label) => label.replace(/^Filter\s+/, '').trim()).filter(Boolean);
  }

  /** Selects a specific (non-"Any") option by its visible name in the currently open list filter -
   * unlike {@link selectFirstListFilterOption}, lets a caller iterate every option by name.
   * `label` is the filter's own column label, used to reopen the popover via {@link
   * ensurePopoverOpen} if it has unexpectedly closed since it was last opened. */
  async selectListFilterOption(name: string, label: string): Promise<void> {
    await this.ensurePopoverOpen(label);
    // A short explicit timeout - with 17 filters to get through, a single option that fails to
    // match (e.g. a name-normalization edge case) should fail fast with a clear error instead of
    // silently consuming the whole test's time budget waiting for a button that will never appear.
    await this.getFilterPopover()
      .locator(`xpath=.//button[normalize-space()=${xpathLiteral(name)}]`)
      .click({ timeout: 10_000 });
  }

  // ----- Add/Edit modal: generic field discovery -----

  /**
   * Re-resolves a field by its label text rather than trusting a previously-captured positional
   * locator - selecting one dropdown option can re-render the form and shift where every other
   * field sits in the DOM, so a stale `nth(i)`-based locator can silently end up pointing at a
   * completely different element after a selection. Re-runs the same element-to-label pairing
   * {@link getOrderedModalFields} already uses (nearest *preceding* label), rather than a new
   * label-to-element direction - in a multi-column form grid, "the nearest label before this
   * field" and "the nearest field after this label" aren't guaranteed to be the same pairing.
   */
  private async resolveFieldLocatorByLabel(label: string): Promise<Locator> {
    const fields = await this.getOrderedModalFields();
    const match = fields.find((f) => f.label === label);
    if (!match) throw new Error(`Field '${label}' could not be re-resolved - it may have disappeared after the form re-rendered.`);
    return match.locator;
  }

  /** Every labeled input/textarea/select currently rendered in the open Add/Edit modal, in
   * on-screen order, paired with its own nearest preceding `<label>` - an element with no
   * preceding label (e.g. the background table's own search box, still technically present in the
   * DOM behind the modal) is skipped, since it isn't part of the modal's form. */
  async getOrderedModalFields(): Promise<ModalFieldInfo[]> {
    // A single in-browser pass (one round trip) rather than a per-element Playwright command for
    // tag/type/label - with ~19 fields that was up to ~60 separate round trips per call, each with
    // its own actionability wait, which is both slow and (if one element is ever mid-re-render)
    // prone to hanging on a single element instead of just reading a DOM snapshot.
    const raw = await this.page.evaluate(() => {
      const labels = Array.from(document.querySelectorAll('label'));
      const fields = Array.from(document.querySelectorAll('input, textarea, select'));

      function nearestPrecedingLabelText(el: Element): string | null {
        let best: Element | null = null;
        for (const label of labels) {
          const elFollowsLabel = !!(label.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
          if (!elFollowsLabel) continue;
          if (!best || !!(best.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING)) {
            best = label;
          }
        }
        return best ? (best.textContent || '').trim() : null;
      }

      return fields.map((el, index) => ({
        index,
        tagName: el.tagName.toLowerCase(),
        type: el.tagName.toLowerCase() === 'input' ? (el as HTMLInputElement).type || 'text' : el.tagName.toLowerCase(),
        rawLabel: nearestPrecedingLabelText(el),
      }));
    });

    const elements = this.page.locator('input, textarea, select');
    const fields: ModalFieldInfo[] = [];

    for (const item of raw) {
      if (item.tagName !== 'select' && item.tagName !== 'textarea' && item.tagName !== 'input') continue;
      if (item.type === 'hidden' || !item.rawLabel) continue;

      fields.push({
        label: item.rawLabel.replace(/\*+$/, '').trim(),
        mandatory: item.rawLabel.endsWith('*'),
        tag: item.tagName as 'select' | 'input' | 'textarea',
        type: item.type,
        locator: elements.nth(item.index),
      });
    }

    return fields;
  }

  /** Fills a plain (non-select) modal field with a generated value appropriate to its input type, and verifies it was accepted. */
  async fillAndVerifyModalField(field: ModalFieldInfo): Promise<void> {
    const value = generateValueForField(field.type, field.label);
    const currentField = await this.resolveFieldLocatorByLabel(field.label);
    await currentField.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await this.fill(currentField, value);
    const actualValue = await currentField.inputValue();
    expect(actualValue.length > 0, `Field '${field.label}' did not accept the entered value (entered '${value}', read back '${actualValue}').`).toBe(true);
  }

  /**
   * Fully validates one modal dropdown: reads and selects every real option, including large
   * option lists. After each selection, it diffs the modal's labeled fields against a snapshot taken just before,
   * so any dependent field a specific option reveals is caught and filled/verified.
   */
  async validateModalDropdown(field: ModalFieldInfo): Promise<ModalDropdownResult> {
    const allOptions = (await this.getSelectOptionTexts(field.locator)).filter(
      (text) => text.length > 0 && !/^(select|choose|--)/i.test(text),
    );
    expect(allOptions.length, `Dropdown '${field.label}' has no selectable options.`).toBeGreaterThan(0);

    const optionsToTest = allOptions;
    const dependentFieldsByOption: Record<string, string[]> = {};

    for (const option of optionsToTest) {
      // Re-resolved by label on every iteration, not reused from `field.locator` - selecting an
      // earlier option on this same dropdown can re-render the form, and a stale positional
      // locator can end up pointing at a different element by the next iteration. Exactly two
      // full-form rescans per option (before/after), not four - each is now a single cheap
      // in-browser round trip (see {@link getOrderedModalFields}), so this stays fast even across
      // every option of every dropdown in a 19-field form.
      const fieldsBefore = await this.getOrderedModalFields();
      const labelsBefore = new Set(fieldsBefore.map((f) => f.label));
      const selectBefore = fieldsBefore.find((f) => f.label === field.label);
      if (!selectBefore || selectBefore.tag !== 'select') continue; // already transformed by a prior option; nothing left to select

      await selectBefore.locator.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      await selectBefore.locator.selectOption({ label: option });
      await this.page.waitForTimeout(300);

      const fieldsAfter = await this.getOrderedModalFields();
      const selectAfter = fieldsAfter.find((f) => f.label === field.label);

      // A selection may swap this select for a free-text field. Back out of that data-creation
      // path immediately and never touch its confirm/save control.
      if (!selectAfter || selectAfter.tag !== 'select') {
        if (selectAfter) await selectAfter.locator.press('Escape').catch(() => {});
        continue;
      }

      const selectedText = await selectAfter.locator.evaluate((el) => (el as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? '');
      expect(selectedText, `Dropdown '${field.label}' did not select option '${option}' (selected '${selectedText}' instead).`).toBe(option);

      const newFields = fieldsAfter.filter((f) => !labelsBefore.has(f.label));
      for (const dependent of newFields) {
        if (dependent.tag === 'input' || dependent.tag === 'textarea') {
          await this.fillAndVerifyModalField(dependent);
        }
      }
      dependentFieldsByOption[option] = newFields.map((f) => f.label);
    }

    return { label: field.label, options: allOptions, dependentFieldsByOption };
  }

  /**
   * Walks the currently open Add/Edit modal field-by-field in on-screen order - not "fill
   * everything, then check every dropdown afterward". A plain field is filled and verified the
   * moment it's reached; a dropdown has every option selected and verified (via {@link
   * validateModalDropdown}) the moment it's reached, including any dependent field a specific
   * option reveals. Because the field list is re-read fresh before each step, a field that only
   * appears after an earlier dropdown's selection is picked up in its real position, not missed.
   */
  async validateModalFieldsInOrder(skipLabels: Set<string> = new Set()): Promise<{
    processedLabels: Set<string>;
    filledFieldLabels: string[];
    dropdownResults: Record<string, ModalDropdownResult>;
  }> {
    const processedLabels = new Set(skipLabels);
    const filledFieldLabels: string[] = [];
    const dropdownResults: Record<string, ModalDropdownResult> = {};

    // Safety cap against an infinite loop if something keeps producing fields that never settle -
    // far more than any real modal here would ever have.
    for (let step = 0; step < 200; step++) {
      const ordered = await this.getOrderedModalFields();
      const next = ordered.find((field) => !processedLabels.has(field.label));
      if (!next) break;

      if (next.tag === 'select') {
        dropdownResults[next.label] = await this.validateModalDropdown(next);
        processedLabels.add(next.label);
      } else {
        await this.fillAndVerifyModalField(next);
        filledFieldLabels.push(next.label);
        processedLabels.add(next.label);
      }
    }

    return { processedLabels, filledFieldLabels, dropdownResults };
  }

  // ----- Export -----

  /** Clicks Export and waits for the resulting file download. */
  async exportAndDownload(): Promise<Download> {
    const [download] = await Promise.all([this.page.waitForEvent('download'), this.click(this.exportButton)]);
    return download;
  }
}
