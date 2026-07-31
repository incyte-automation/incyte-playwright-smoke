import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

/** The 4 summary cards at the top of the Ingest Monitor page, in on-screen order. */
export const SUMMARY_CARDS = ['Total events', 'Files completed', 'In flight', 'Failed / quarantined'];

/** Columns expected in the "By source" table (it also renders a leading "Source" column, not required here). */
export const BY_SOURCE_COLUMNS = ['Path', 'Files', 'Completed', 'Processing', 'Failed', 'Events stored', 'Credited (done)'];

/** Options expected among the Files grid's status filter buttons (the page also renders "Failed" and "Pending"). */
export const FILES_STATUS_OPTIONS = ['All', 'Processing', 'Completed', 'Quarantined'];

/** Sums a numeric column (comma-formatted, e.g. "1,204") across every row of a By source-style table. */
export function columnTotal(headers: string[], rows: string[][], column: string): number {
  const index = headers.indexOf(column);
  if (index === -1) return 0;
  return rows.reduce((sum, row) => sum + (Number((row[index] ?? '0').replace(/,/g, '')) || 0), 0);
}

/**
 * Locators and flows for the Data Ingestion screen (the "Ingest Monitor" page): the Monitor
 * summary cards, the "By source" breakdown table, and the Files grid's status filters.
 */
export class DataIngestionPage extends BasePage {
  private readonly pageHeading: Locator;
  private readonly bySourceCard: Locator;
  private readonly filesCard: Locator;

  constructor(page: Page) {
    super(page);
    this.pageHeading = page.getByRole('heading', { name: 'Ingest Monitor', exact: true });
    this.bySourceCard = page
      .getByRole('heading', { name: 'By source', exact: true })
      .locator('xpath=ancestor::div[contains(@class,"bg-surface")][1]');
    this.filesCard = page
      .getByRole('heading', { name: 'Files', exact: true })
      .locator('xpath=ancestor::div[contains(@class,"bg-surface") and contains(@class,"rounded-lg")][1]');
  }

  async goto(): Promise<void> {
    await this.page.getByRole('link', { name: 'Data Ingestion', exact: true }).click();
    await expect(this.pageHeading).toBeVisible();
  }

  /**
   * The value div is a sibling of the label's *parent* wrapper, not of the label itself — each
   * label sits in its own "flex items-start..." row alongside an icon. "not(*)" excludes that
   * wrapper row (whose only text, ignoring the iconless svg, is the label itself) and keeps only
   * the actual leaf label div.
   */
  private summaryCardValue(label: string): Locator {
    return this.page.locator(
      `xpath=//div[normalize-space()='${label}' and not(*)]/parent::div/following-sibling::div[1]`,
    );
  }

  /** Stat cards render a loading placeholder briefly before filling in with a real number. */
  async waitForSummaryCardLoaded(label: string): Promise<void> {
    await expect(this.summaryCardValue(label)).toContainText(/\d/, { timeout: 50_000 });
  }

  async getSummaryCardValue(label: string): Promise<number> {
    await this.waitForSummaryCardLoaded(label);
    const text = await this.summaryCardValue(label).innerText();
    const match = text.replace(/,/g, '').match(/\d+/);
    return match ? Number(match[0]) : 0;
  }

  // ----- By source table -----

  async highlightBySourceCard(): Promise<void> {
    await this.highlight(this.bySourceCard);
  }

  async clearBySourceCardHighlight(): Promise<void> {
    await this.clearHighlight(this.bySourceCard);
  }

  /** Column headers as rendered in the DOM (not CSS-transformed), matching {@link BY_SOURCE_COLUMNS}. */
  async getBySourceColumnHeaders(): Promise<string[]> {
    const headers = await this.bySourceCard.locator('table thead th').allTextContents();
    return headers.map((header) => header.trim()).filter((header) => header.length > 0);
  }

  async assertBySourceColumnsPresent(expectedColumns: string[]): Promise<void> {
    const headers = await this.getBySourceColumnHeaders();
    for (const column of expectedColumns) {
      expect(headers, `'By source' table is missing expected column: '${column}'`).toContain(column);
    }
  }

  /** Every row's cells, in column order, matching the order of {@link getBySourceColumnHeaders}. */
  async getBySourceRows(): Promise<string[][]> {
    const rowLocator = this.bySourceCard.locator('table tbody tr');
    const rowCount = await rowLocator.count();
    const rows: string[][] = [];
    for (let i = 0; i < rowCount; i++) {
      const cells = await rowLocator.nth(i).locator('td').allTextContents();
      rows.push(cells.map((cell) => cell.trim()));
    }
    return rows;
  }

  // ----- Files grid -----

  async highlightFilesCard(): Promise<void> {
    await this.highlight(this.filesCard);
  }

  async clearFilesCardHighlight(): Promise<void> {
    await this.clearHighlight(this.filesCard);
  }

  async assertFilesGridDisplayed(): Promise<void> {
    await expect(this.filesCard).toBeVisible();
    expect(await this.getFilesGridRowCount(), 'Files grid has no rows.').toBeGreaterThan(0);
  }

  async getFilesGridRowCount(): Promise<number> {
    return this.filesCard.locator('table tbody tr').count();
  }

  /** Every status filter pill button's label (All/Processing/Failed/Completed/Pending/Quarantined). */
  async getFilesStatusFilterOptionNames(): Promise<string[]> {
    const texts = await this.filesCard.getByRole('button').allTextContents();
    return texts.map((text) => text.trim()).filter((text) => text.length > 0);
  }

  async assertFilesStatusOptionsPresent(expectedOptions: string[]): Promise<void> {
    const options = await this.getFilesStatusFilterOptionNames();
    for (const option of expectedOptions) {
      expect(options, `Files status filter is missing expected option: '${option}'`).toContain(option);
    }
  }

  /** Files are filtered with a row of pill buttons, not a native <select>. */
  async selectFilesStatusFilter(label: string): Promise<void> {
    await this.click(this.filesCard.getByRole('button', { name: label, exact: true }));
    // Matches the old suite's fixed settle delay after clicking a status pill.
    await this.page.waitForTimeout(1_000);
  }

  /** Whether every row currently in the (already-filtered) Files grid is visible. */
  async assertFilesGridRowsVisible(): Promise<void> {
    const rowLocator = this.filesCard.locator('table tbody tr');
    const rowCount = await rowLocator.count();
    for (let i = 0; i < rowCount; i++) {
      await expect(rowLocator.nth(i)).toBeVisible();
    }
  }
}
