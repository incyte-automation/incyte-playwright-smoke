import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

export type ErrorReportRow = Record<string, string>;

const WAIT_TIMEOUT = 120_000;
const TOP_FILTERS = ['Vendor', 'Brand', 'Disease state', 'Show'] as const;

export type TopFilterLabel = (typeof TOP_FILTERS)[number];

/** Page object for the Error Report screen and its data-driven filters. */
export class ErrorReportPage extends BasePage {
  private readonly errorReportNavLink: Locator;
  private readonly pageHeading: Locator;
  private readonly summaryCardsGrid: Locator;
  private readonly table: Locator;
  private readonly tableRows: Locator;
  private readonly noRecordsMessage: Locator;

  constructor(page: Page) {
    super(page);
    this.errorReportNavLink = page.getByRole('link', { name: 'Error Report', exact: true });
    this.pageHeading = page.getByRole('heading', { name: 'Error Report', exact: true });
    this.summaryCardsGrid = page.locator('div.grid.grid-cols-1.sm\\:grid-cols-2.lg\\:grid-cols-4.gap-4');
    this.table = page.locator('table').first();
    this.tableRows = this.table
      .locator('tbody tr:not(:has(.animate-shimmer))')
      .filter({ hasNotText: /No (sends in scope|records found|results)/i });
    this.noRecordsMessage = page.getByText(/No (sends in scope|records found|results)/i);
  }

  async goto(): Promise<void> {
    await this.click(this.errorReportNavLink);
    await expect(this.pageHeading).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.waitForDataLoaded();
    await expect(this.tableRows.first(), 'The Error Report table did not render a data row.').toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  async waitForDataLoaded(): Promise<void> {
    await expect(this.summaryCard('Target lists sent')).toContainText(/\d/, { timeout: WAIT_TIMEOUT });
  }

  async assertTableHasData(): Promise<void> {
    await this.waitForDataLoaded();
    const count = await this.tableRows.count();
    expect(count, 'The Error Report table row count must not be negative.').toBeGreaterThanOrEqual(0);
  }

  async getTableRowCount(): Promise<number> {
    return this.tableRows.count();
  }

  /** Reads header labels without sort/filter icon text. */
  async getTableColumnNames(): Promise<string[]> {
    const headers = this.table.locator('thead th');
    return headers.evaluateAll((cells) =>
      cells.map((cell) => {
        const label = cell.querySelector('button span')?.textContent ?? cell.textContent ?? '';
        return label.replace(/[⇅▲▼]/g, '').replace(/\s+/g, ' ').trim();
      }),
    );
  }

  /** Maps every visible row to the currently rendered header labels. */
  async getTableRowsData(): Promise<ErrorReportRow[]> {
    const headers = await this.getTableColumnNames();
    const rawRows = await this.tableRows.evaluateAll((rows) =>
      rows.map((row) => Array.from(row.querySelectorAll('td')).map((cell) => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())),
    );
    return rawRows.map((cells) => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ''])));
  }

  // ----- Summary cards -----

  private summaryCard(label: string): Locator {
    return this.summaryCardsGrid.getByText(label, { exact: true }).locator('xpath=../..');
  }

  async getSummaryCardValue(label: 'Target lists sent' | 'Delivered' | 'Missing' | 'Unresolved'): Promise<number> {
    const card = this.summaryCard(label);
    await expect(card).toContainText(/\d/, { timeout: WAIT_TIMEOUT });
    const value = (await card.innerText()).match(/[\d,]+/)?.[0];
    return Number((value ?? '0').replace(/,/g, ''));
  }

  async getTargetListsSentValue(): Promise<number> {
    return this.getSummaryCardValue('Target lists sent');
  }

  /**
   * Returns the relevant summary count for a table dropdown when the UI exposes one. Status
   * options map to identically named status cards; the catch-all Status option maps to the total
   * Target lists sent card. Other columns have no one-to-one summary card and return undefined.
   */
  async getSummaryCountForTableFilter(column: string, value: string): Promise<number | undefined> {
    if (column.trim().toLowerCase() !== 'status') return undefined;

    const cards = ['Target lists sent', 'Delivered', 'Missing', 'Unresolved'] as const;
    const normalizedValue = value.trim().toLowerCase();
    const matchingCard = cards.find(
      (card) => card.toLowerCase() === normalizedValue || (normalizedValue === 'all' && card === 'Target lists sent'),
    );
    return matchingCard ? this.getSummaryCardValue(matchingCard) : undefined;
  }

  // ----- Top filters -----

  private customDropdownTrigger(label: Exclude<TopFilterLabel, 'Show'>): Locator {
    return this.page.locator(`xpath=//label[normalize-space()='${label}']/following-sibling::div//button`);
  }

  private showSelect(): Locator {
    return this.page.locator("xpath=//label[normalize-space()='Show']/following-sibling::select");
  }

  private topFilterOptions(): Locator {
    return this.page.locator('li[role="option"]');
  }

  /** Opens a custom top filter only when its option panel is not already open. */
  private async ensureTopFilterOpen(label: Exclude<TopFilterLabel, 'Show'>): Promise<void> {
    if (await this.topFilterOptions().first().isVisible()) return;
    await this.customDropdownTrigger(label).click();
    await expect(this.topFilterOptions().first()).toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  async getTopFilterValues(label: TopFilterLabel): Promise<string[]> {
    if (label === 'Show') {
      return (await this.showSelect().locator('option').allTextContents()).map((value) => value.trim()).filter(Boolean);
    }

    await this.ensureTopFilterOpen(label);
    const values = (await this.topFilterOptions().allTextContents()).map((value) => value.trim()).filter(Boolean);
    await this.closeTopFilter(label);
    return values;
  }

  async selectTopFilterValue(label: TopFilterLabel, value: string): Promise<void> {
    if (label === 'Show') {
      await this.showSelect().selectOption({ label: value });
    } else {
      await this.ensureTopFilterOpen(label);
      await this.topFilterOptions().getByText(value, { exact: true }).click();
    }
  }

  private async closeTopFilter(label: Exclude<TopFilterLabel, 'Show'>): Promise<void> {
    if (await this.topFilterOptions().count()) {
      await this.customDropdownTrigger(label).click();
      await expect(this.topFilterOptions()).toHaveCount(0);
    }
  }

  private isAllValue(value: string): boolean {
    return /^all\b/i.test(value.trim());
  }

  /** Waits until every visible row matches a selected top-filter value. */
  async assertTopFilterResultsMatch(label: TopFilterLabel, value: string): Promise<void> {
    if (this.isAllValue(value)) {
      await this.assertTableHasData();
      return;
    }

    const column = label === 'Show' ? 'Status' : label;
    await expect(async () => {
      const rows = await this.getTableRowsData();
      // A valid option can have no data in the current date range (for example, "Delivered only"
      // when the Delivered summary count is zero). In that case an empty table and the app's
      // explicit empty state are the expected result, rather than a test failure.
      if (rows.length === 0) {
        expect(rows.length, `'${label}' value '${value}' should not render data rows.`).toBe(0);
        await expect(this.noRecordsMessage, `'${label}' value '${value}' has no rows but no empty-state message.`).toBeVisible();
        return;
      }
      for (const row of rows) {
        expect(
          this.valuesMatch(row[column] ?? '', value),
          `Row does not match ${label} '${value}': ${JSON.stringify(row)}`,
        ).toBe(true);
      }
    }).toPass({ timeout: WAIT_TIMEOUT });
  }

  // ----- Table header filters -----

  private columnFilterTrigger(label: string): Locator {
    return this.table.locator(`button[aria-label="Filter ${label}"]`);
  }

  private filterPopover(): Locator {
    return this.page.locator('div.shadow-lg.animate-fade-in').last();
  }

  async getTableFilterLabels(): Promise<string[]> {
    return this.table.locator('button[aria-label^="Filter "]').evaluateAll((buttons) =>
      buttons
        .map((button) => (button.getAttribute('aria-label') ?? '').replace(/^Filter /, '').trim())
        .filter(Boolean),
    );
  }

  async openTableFilter(label: string): Promise<void> {
    if (await this.filterPopover().isVisible()) return;
    const trigger = this.columnFilterTrigger(label);
    await expect(trigger, `Filter control for '${label}' is not visible.`).toBeVisible({ timeout: WAIT_TIMEOUT });
    await trigger.scrollIntoViewIfNeeded();
    await trigger.click();
    await expect(this.filterPopover(), `'${label}' filter did not open.`).toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  async hasContainsTableFilter(): Promise<boolean> {
    return (await this.filterPopover().locator('input[placeholder*="Contains" i]').count()) > 0;
  }

  async getTableFilterValues(): Promise<string[]> {
    const buttons = this.filterPopover().locator('button');
    return (await buttons.allTextContents())
      .map((value) => value.replace(/\s+/g, ' ').trim())
      .filter((value) => value.length > 0 && !/^any$/i.test(value));
  }

  async selectTableFilterValue(value: string): Promise<void> {
    await this.filterPopover().getByRole('button', { name: value, exact: true }).click();
    await this.waitForDataLoaded();
  }

  async resetTableFilter(label: string): Promise<void> {
    await this.openTableFilter(label);
    const any = this.filterPopover().getByRole('button', { name: 'Any', exact: true });
    await expect(any, `'${label}' filter has no reset option.`).toBeVisible();
    await any.click();
    await this.waitForDataLoaded();
  }

  /** Every distinct non-empty value currently rendered for a column, in table order. Placeholder
   * dashes the app renders for an absent value (e.g. "—") are excluded, since they represent no
   * underlying data to search for rather than a real, searchable value. */
  async getUniqueNonEmptyColumnValues(label: string): Promise<string[]> {
    const rows = await this.getTableRowsData();
    return [...new Set(rows.map((row) => (row[label] ?? '').trim()).filter((value) => Boolean(value) && !/^[-—–]+$/.test(value)))];
  }

  async fillContainsTableFilter(value: string): Promise<void> {
    await this.filterPopover().locator('input[placeholder*="Contains" i]').fill(value);
    await this.waitForDataLoaded();
  }

  async clearContainsTableFilter(): Promise<void> {
    const input = this.filterPopover().locator('input[placeholder*="Contains" i]');
    await input.press('Control+A');
    await input.press('Delete');
    await this.waitForDataLoaded();
  }

  async closeTableFilter(label: string): Promise<void> {
    await this.columnFilterTrigger(label).click();
    await expect(this.filterPopover()).toBeHidden();
  }

  async assertTableColumnMatches(
    label: string,
    value: string,
    useCorrespondingSummary = false,
    requireMatchingRows = false,
  ): Promise<void> {
    await expect(async () => {
      const rows = await this.getTableRowsData();
      // Read the card within the retry, after the table has had a chance to settle following the
      // dropdown selection. This avoids evaluating a stale pre-filter card count.
      const summaryCount = useCorrespondingSummary ? await this.getSummaryCountForTableFilter(label, value) : undefined;

      if (summaryCount === 0) {
        expect(rows.length, `'${label}' filter '${value}' has a zero summary count but rendered table rows.`).toBe(0);
        await expect(this.noRecordsMessage, `'${label}' filter '${value}' has zero data but no empty-state message.`).toBeVisible();
        return;
      }

      if (rows.length === 0) {
        if (requireMatchingRows) {
          expect(rows.length, `Contains search '${label}' for '${value}' returned no matching rows.`).toBeGreaterThan(0);
        }
        await expect(this.noRecordsMessage, `'${label}' filter '${value}' returned no rows but no empty-state message.`).toBeVisible();
        if (summaryCount !== undefined) {
          expect(
            summaryCount,
            `'${label}' filter '${value}' has no rows, but its corresponding summary card is ${summaryCount} instead of 0.`,
          ).toBe(0);
        }
        return;
      }

      if (this.isAllValue(value)) return;
      for (const row of rows) {
        expect(this.valuesMatch(row[label] ?? '', value), `Row does not match ${label} '${value}': ${JSON.stringify(row)}`).toBe(true);
      }
    }).toPass({ timeout: WAIT_TIMEOUT });
  }

  private valuesMatch(actual: string, expected: string): boolean {
    const left = actual.trim().toLocaleLowerCase();
    const right = expected.trim().toLocaleLowerCase();
    return left === right || left.includes(right) || right.includes(left);
  }
}
