import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

export interface ErrorReportRow {
  status: string;
  vendor: string;
  brand: string;
  diseaseState: string;
  owner: string;
  targetListSent: string;
  npisSent: string;
}

const WAIT_TIMEOUT = 120_000;

/**
 * Locators and flows for the Error Report screen: the date/Vendor/Brand/Disease state/Show
 * filters, the Vendor/Brand/Disease state/Owner table, the "Target lists sent" summary card
 * (and its brand/disease-state breakdown), Status/Vendor column sorting, and the optional
 * standalone search box.
 */
export class ErrorReportPage extends BasePage {
  private readonly errorReportNavLink: Locator;
  private readonly pageHeading: Locator;

  // The 4-column responsive grid wrapping the summary cards, scoped so label lookups below
  // never spill into the table (whose Status badges reuse the same words: "Delivered", "Missing", "Unresolved").
  private readonly summaryCardsGrid: Locator;

  private readonly tableBody: Locator;
  private readonly tableRows: Locator;
  private readonly dropdownOptions: Locator;
  private readonly searchCandidates: Locator;

  constructor(page: Page) {
    super(page);
    this.errorReportNavLink = page.getByRole('link', { name: 'Error Report', exact: true });
    this.pageHeading = page.getByRole('heading', { name: 'Error Report', exact: true });

    // Any standalone text/search input whose placeholder mentions "search" — this page may or
    // may not have one outside of the filter dropdowns, checked dynamically rather than assumed.
    this.searchCandidates = page.locator(
      'input[type="text"][placeholder*="search" i], input[type="search"][placeholder*="search" i]',
    );

    this.summaryCardsGrid = page.locator('div.grid.grid-cols-1.sm\\:grid-cols-2.lg\\:grid-cols-4.gap-4');

    this.tableBody = page.locator('table tbody');
    // Skeleton placeholder rows can render briefly before real data loads - excluded here so
    // row counts and column reads below are always trustworthy.
    this.tableRows = this.tableBody.locator('tr:not(:has(.animate-shimmer))');
    // The custom Vendor/Brand/Disease state dropdowns render their option list as <li role="option">,
    // unlike the native <select> used for "Show".
    this.dropdownOptions = page.locator('li[role="option"]');
  }

  // ----- Navigation -----

  async goto(): Promise<void> {
    await this.click(this.errorReportNavLink);
    await expect(this.pageHeading).toBeVisible({ timeout: WAIT_TIMEOUT });
    await expect(this.tableRows.first()).toBeVisible({ timeout: WAIT_TIMEOUT });

    // The stat cards' subtitle briefly shows a "no sends in scope" placeholder while the async
    // count aggregation is still running, the same skeleton delay other pages in this suite
    // settle for after login.
    await expect
      .poll(async () => !(await this.page.locator('body').innerText()).toLowerCase().includes('no sends in scope'), {
        timeout: WAIT_TIMEOUT,
      })
      .toBe(true);

    await this.waitForDataLoaded();
  }

  /**
   * The page auto-refreshes its data periodically, briefly reverting the summary cards to a
   * "—" placeholder (and the table to shimmer skeleton rows) while it refetches. Waiting for the
   * Target Lists Sent card to contain an actual digit is unambiguous: the loading placeholder is
   * always the "—" character, never a digit, even when the real, loaded value turns out to be zero.
   */
  async waitForDataLoaded(): Promise<void> {
    await expect(this.targetListsSentCard()).toContainText(/\d/, { timeout: 20_000 });
  }

  // ----- Summary cards -----

  /**
   * The label, KPI number, and subtext are siblings two levels below the card container. Matching
   * the label by exact text within the cards grid (never the table) avoids two collisions: the
   * table's Status badges reuse these same words, and one card's subtext can contain another
   * card's label as a plain word (e.g. "all sends delivered" under Missing).
   */
  private summaryCard(label: string): Locator {
    return this.summaryCardsGrid.getByText(label, { exact: true }).locator('xpath=../..');
  }

  private targetListsSentCard(): Locator {
    return this.summaryCard('Target lists sent');
  }

  private deliveredCard(): Locator {
    return this.summaryCard('Delivered');
  }

  private missingCard(): Locator {
    return this.summaryCard('Missing');
  }

  private unresolvedCard(): Locator {
    return this.summaryCard('Unresolved');
  }

  /**
   * Reads the first standalone number in a card's text — always the KPI value, ahead of any
   * subtext counts. Re-confirms the card is showing real data (not a "—" from an in-flight
   * auto-refresh) immediately before reading, so this is safe to call regardless of when the
   * last check ran.
   */
  private async getCardNumericValue(card: Locator): Promise<number> {
    await expect(card).toContainText(/\d/, { timeout: 20_000 });
    const text = await card.innerText();
    const match = text.match(/[\d,]+/);
    return match ? Number(match[0].replace(/,/g, '')) : 0;
  }

  async getTargetListsSentValue(): Promise<number> {
    return this.getCardNumericValue(this.targetListsSentCard());
  }

  async getDeliveredValue(): Promise<number> {
    return this.getCardNumericValue(this.deliveredCard());
  }

  async getMissingValue(): Promise<number> {
    return this.getCardNumericValue(this.missingCard());
  }

  async getUnresolvedValue(): Promise<number> {
    return this.getCardNumericValue(this.unresolvedCard());
  }

  /** Parses the "<N> brands ... <M> disease states" subtext under the Target Lists Sent card. */
  async getTargetListsSentBreakdown(): Promise<{ brands: number; diseaseStates: number }> {
    const card = this.targetListsSentCard();
    await expect(card).toContainText(/\d/, { timeout: 20_000 });
    const text = await card.innerText();
    const brandsMatch = text.match(/(\d+)\s+brands?/i);
    const diseaseStatesMatch = text.match(/(\d+)\s+disease states?/i);
    return {
      brands: brandsMatch ? Number(brandsMatch[1]) : 0,
      diseaseStates: diseaseStatesMatch ? Number(diseaseStatesMatch[1]) : 0,
    };
  }

  // ----- Table rows -----

  async getTableRowCount(): Promise<number> {
    return this.tableRows.count();
  }

  /**
   * Reads every (non-skeleton) row's Status/Vendor/Brand/Disease state/Owner/Target list
   * sent/NPIs sent cells, in column order (fixed: Status, Vendor, Brand, Disease state, Owner,
   * Target list sent, NPIs sent).
   */
  async getTableRowsData(): Promise<ErrorReportRow[]> {
    await expect(this.tableRows.first()).not.toBeEmpty({ timeout: 20_000 });
    const rowCount = await this.tableRows.count();
    const rows: ErrorReportRow[] = [];
    for (let i = 0; i < rowCount; i++) {
      const cells = await this.tableRows.nth(i).locator('td').allTextContents();
      rows.push({
        status: (cells[0] ?? '').trim(),
        vendor: (cells[1] ?? '').trim(),
        brand: (cells[2] ?? '').trim(),
        diseaseState: (cells[3] ?? '').trim(),
        owner: (cells[4] ?? '').trim(),
        targetListSent: (cells[5] ?? '').trim(),
        npisSent: (cells[6] ?? '').trim(),
      });
    }
    return rows;
  }

  /** Number of distinct, non-empty values in the Brand column. */
  async getUniqueBrandCount(): Promise<number> {
    const rows = await this.getTableRowsData();
    return new Set(rows.map((row) => row.brand).filter((brand) => brand.length > 0)).size;
  }

  /** Number of distinct, non-empty values in the Disease state column. */
  async getUniqueDiseaseStateCount(): Promise<number> {
    const rows = await this.getTableRowsData();
    return new Set(rows.map((row) => row.diseaseState).filter((diseaseState) => diseaseState.length > 0)).size;
  }

  // ----- Date / dropdown / Show filters -----

  private dateInput(label: 'Start' | 'End'): Locator {
    return this.page.locator(`xpath=//label[normalize-space()='${label}']/following-sibling::input`);
  }

  async getDateFilterValue(label: 'Start' | 'End'): Promise<string> {
    return this.dateInput(label).inputValue();
  }

  private customDropdownTrigger(label: string): Locator {
    return this.page.locator(`xpath=//label[normalize-space()='${label}']/following-sibling::div//button`);
  }

  async openCustomDropdown(label: string): Promise<void> {
    await this.click(this.customDropdownTrigger(label));
    await expect(this.dropdownOptions.first()).toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  async getCustomDropdownOptionTexts(): Promise<string[]> {
    const texts = await this.dropdownOptions.allTextContents();
    return texts.map((text) => text.trim());
  }

  /** Closes the currently open dropdown panel via the page heading, without selecting anything. */
  async closeCustomDropdown(): Promise<void> {
    await this.click(this.page.locator('h1').first());
    await expect(this.dropdownOptions).toHaveCount(0);
  }

  async getShowDropdownOptionTexts(): Promise<string[]> {
    const select = this.page.locator("xpath=//label[normalize-space()='Show']/following-sibling::select");
    return (await select.locator('option').allTextContents()).map((text) => text.trim());
  }

  // ----- Table sorting -----

  private sortButton(column: 'Status' | 'Vendor'): Locator {
    return this.page.locator(`xpath=//span[normalize-space()='${column}']/parent::button`);
  }

  /** The sort control's own arrow glyph: ⇅ (unsorted), ▲ (ascending), or ▼ (descending). */
  async getSortArrow(column: 'Status' | 'Vendor'): Promise<string> {
    const text = await this.sortButton(column).locator('span').nth(1).textContent();
    return (text ?? '').trim();
  }

  /** Cycles the sort control back to its neutral (⇅) state, regardless of whatever state a
   * previous check left it in — the control cycles ⇅ -> ▲ -> ▼ -> ⇅ on repeated clicks. */
  async resetSortToNeutral(column: 'Status' | 'Vendor'): Promise<void> {
    for (let i = 0; i < 3; i++) {
      if ((await this.getSortArrow(column)) === '⇅') return;
      await this.click(this.sortButton(column));
      await this.page.waitForTimeout(500);
    }
  }

  async clickSortButton(column: 'Status' | 'Vendor'): Promise<void> {
    await this.click(this.sortButton(column));
  }

  /** Every value currently rendered in a given (fixed-position) column, by its 1-based index. */
  async getColumnValuesByPosition(columnIndex1Based: number): Promise<string[]> {
    const values = await this.tableRows.locator(`td:nth-child(${columnIndex1Based})`).allTextContents();
    return values.map((value) => value.trim());
  }

  // ----- Search (only present if the page renders a standalone search box) -----

  async hasSearchBox(): Promise<boolean> {
    return (await this.searchCandidates.count()) > 0;
  }

  async searchTable(term: string): Promise<void> {
    await this.fill(this.searchCandidates.first(), term);
  }

  /** Retries until the (debounced) filter settles and every rendered row matches the search term. */
  async assertSearchResultsMatch(term: string): Promise<void> {
    const lowerTerm = term.toLowerCase();
    await expect(async () => {
      const rowTexts = await this.tableRows.allTextContents();
      expect(rowTexts.length).toBeGreaterThan(0);
      for (const rowText of rowTexts) {
        expect(rowText.toLowerCase()).toContain(lowerTerm);
      }
    }).toPass({ timeout: WAIT_TIMEOUT });
  }
}
