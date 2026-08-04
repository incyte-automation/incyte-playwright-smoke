import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

/** The 4 summary cards at the top of the Ingest Monitor page, in on-screen order. */
export const SUMMARY_CARDS = ['Total events', 'Files completed', 'In flight', 'Failed / quarantined'];

/** Columns expected in the "By source" table (it also renders a leading "Source" column, not required here). */
export const BY_SOURCE_COLUMNS = ['Path', 'Files', 'Completed', 'Processing', 'Failed', 'Events stored', 'Credited (done)'];

/** Every status filter pill the Files grid renders, in on-screen order. */
export const FILES_STATUS_OPTIONS = ['All', 'Processing', 'Failed', 'Completed', 'Pending', 'Quarantined'];

/** Sums a numeric column (comma-formatted, e.g. "1,204") across every row of a By source-style table. */
export function columnTotal(headers: string[], rows: string[][], column: string): number {
  const index = headers.indexOf(column);
  if (index === -1) return 0;
  return rows.reduce((sum, row) => sum + (Number((row[index] ?? '0').replace(/,/g, '')) || 0), 0);
}

/**
 * Locators and flows for the Data Ingestion screen (the "Ingest Monitor" page): its Monitor tab
 * (summary cards, "By source" breakdown table, Files grid with status filters/search, and the
 * "Recent runs" history with its "Run now" action) and its Configuration tab (ingest source
 * selection, the continuous-ingest worker toggle, and the header's Auto-refresh checkbox, which
 * is shared by both tabs).
 */
export class DataIngestionPage extends BasePage {
  private readonly pageHeading: Locator;
  private readonly bySourceCard: Locator;
  private readonly filesCard: Locator;
  private readonly filesSearchInput: Locator;
  private readonly monitorTab: Locator;
  private readonly configurationTab: Locator;
  private readonly autoRefreshCheckbox: Locator;
  private readonly continuousIngestCheckbox: Locator;
  private readonly continuousIngestSaveButton: Locator;
  private readonly recentRunsCard: Locator;
  private readonly runNowButton: Locator;
  private readonly manualIngestQueuedToast: Locator;

  constructor(page: Page) {
    super(page);
    this.pageHeading = page.getByRole('heading', { name: 'Ingest Monitor', exact: true });
    this.bySourceCard = page
      .getByRole('heading', { name: 'By source', exact: true })
      .locator('xpath=ancestor::div[contains(@class,"bg-surface")][1]');
    this.filesCard = page
      .getByRole('heading', { name: 'Files', exact: true })
      .locator('xpath=ancestor::div[contains(@class,"bg-surface") and contains(@class,"rounded-lg")][1]');
    this.filesSearchInput = this.filesCard.locator('input[type="text"], input[type="search"]').first();
    this.monitorTab = page.locator('[role="tab"]', { hasText: 'Monitor' });
    this.configurationTab = page.locator('[role="tab"]', { hasText: 'Configuration' });
    // The "Auto-refresh" checkbox has no accessible name of its own - it's a bare <input> whose
    // only label is the plain text sitting next to it inside the same <label> element.
    this.autoRefreshCheckbox = page.locator('label', { hasText: 'Auto-refresh' }).locator('input[type="checkbox"]');
    this.continuousIngestCheckbox = page.locator('input[aria-label="Enable continuous ingest"]');
    this.continuousIngestSaveButton = this.continuousIngestCheckbox.locator('xpath=ancestor::div[1]/button');
    this.recentRunsCard = page.getByText('Recent runs', { exact: true }).locator('xpath=ancestor::div[contains(@class,"bg-surface")][1]');
    this.runNowButton = page.getByRole('button', { name: 'Run now', exact: true });
    this.manualIngestQueuedToast = page.getByText(/Manual ingest queued/i);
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

  private filesStatusFilterButton(label: string): Locator {
    return this.filesCard.getByRole('button', { name: label, exact: true });
  }

  /** Files are filtered with a row of pill buttons, not a native <select>. */
  async selectFilesStatusFilter(label: string): Promise<void> {
    await this.click(this.filesStatusFilterButton(label));
    // Matches the old suite's fixed settle delay after clicking a status pill.
    await this.page.waitForTimeout(1_000);
  }

  async highlightFilesStatusFilter(label: string): Promise<void> {
    await this.highlight(this.filesStatusFilterButton(label));
  }

  async clearFilesStatusFilterHighlight(label: string): Promise<void> {
    await this.clearHighlight(this.filesStatusFilterButton(label));
  }

  /** Whether every row currently in the (already-filtered) Files grid is visible. */
  async assertFilesGridRowsVisible(): Promise<void> {
    const rowLocator = this.filesCard.locator('table tbody tr');
    const rowCount = await rowLocator.count();
    for (let i = 0; i < rowCount; i++) {
      await expect(rowLocator.nth(i)).toBeVisible();
    }
  }

  /** The Files grid's leading "Status" column value for every currently visible row. */
  async getFilesGridStatusValues(): Promise<string[]> {
    const cells = await this.filesCard.locator('table tbody tr td:first-child').allTextContents();
    return cells.map((cell) => cell.trim());
  }

  /** Confirms every row left in the (already-filtered) grid actually carries the selected status -
   * catches a filter that silently matches the wrong status instead of just failing to narrow at all. */
  async assertFilesGridStatusMatches(filterLabel: string): Promise<void> {
    const statuses = await this.getFilesGridStatusValues();
    for (const status of statuses) {
      expect(
        status.toLowerCase(),
        `A ${filterLabel} filter returned "${status}".`,
      ).toContain(filterLabel.toLowerCase());
    }
  }

  async searchFiles(term: string): Promise<void> {
    await this.fill(this.filesSearchInput, term);
    await this.page.waitForTimeout(1_000);
  }

  async clearFilesSearch(): Promise<void> {
    await this.fill(this.filesSearchInput, '');
    await this.page.waitForTimeout(1_000);
  }

  /** Every "Source" column value currently in the Files grid, in row order (for picking a real search term). */
  async getFilesGridSourceValues(): Promise<string[]> {
    const headers = await this.filesCard.locator('table thead th').allTextContents();
    const sourceIndex = headers.map((h) => h.trim()).indexOf('Source');
    if (sourceIndex === -1) return [];
    const rows = this.filesCard.locator('table tbody tr');
    const count = await rows.count();
    const values: string[] = [];
    for (let i = 0; i < count; i++) {
      const cells = await rows.nth(i).locator('td').allTextContents();
      values.push((cells[sourceIndex] ?? '').trim());
    }
    return values;
  }

  private async getFilesColumnIndex(columnName: string): Promise<number> {
    const headers = await this.filesCard.locator('table thead th').allTextContents();
    return headers.map((h) => h.trim()).indexOf(columnName);
  }

  /**
   * Every "Blob" column value currently in the Files grid - just the file path (the cell's first
   * line), in row order. A row with an ingest error renders a second line underneath the path
   * (see {@link getFilesGridBlobErrors}), so this can't just read the cell's whole text.
   */
  async getFilesGridBlobPaths(): Promise<string[]> {
    const index = await this.getFilesColumnIndex('Blob');
    if (index === -1) return [];
    const cells = this.filesCard.locator(`table tbody tr td:nth-child(${index + 1}) > div:first-child`);
    return (await cells.allTextContents()).map((text) => text.trim());
  }

  /** Every row's Blob-column error line, in row order - an empty string for a row with no error. */
  async getFilesGridBlobErrors(): Promise<string[]> {
    const index = await this.getFilesColumnIndex('Blob');
    if (index === -1) return [];
    const rows = this.filesCard.locator('table tbody tr');
    const rowCount = await rows.count();
    const errors: string[] = [];
    for (let i = 0; i < rowCount; i++) {
      const errorLine = rows.nth(i).locator(`td:nth-child(${index + 1}) > div:nth-child(2)`);
      errors.push((await errorLine.count()) > 0 ? (await errorLine.innerText()).trim() : '');
    }
    return errors;
  }

  /** Confirms every row left in the (already-searched) grid actually has a Blob path containing the term. */
  async assertFilesGridBlobPathsContain(term: string): Promise<void> {
    const paths = await this.getFilesGridBlobPaths();
    for (const path of paths) {
      expect(path, `A Blob search for "${term}" returned a row whose Blob path is "${path}".`).toContain(term);
    }
  }

  /** Confirms every row left in the (already-searched) grid actually has an error line containing the term. */
  async assertFilesGridErrorsContain(term: string): Promise<void> {
    const errors = await this.getFilesGridBlobErrors();
    for (const error of errors) {
      expect(error, `An Error search for "${term}" returned a row whose error text is "${error}".`).toContain(term);
    }
  }

  // ----- Configuration tab -----

  async gotoConfigurationTab(): Promise<void> {
    await this.click(this.configurationTab);
    await expect(this.continuousIngestCheckbox).toBeVisible();
  }

  async gotoMonitorTab(): Promise<void> {
    await this.click(this.monitorTab);
    await expect(this.pageHeading).toBeVisible();
  }

  /** Every input/select/button on the Configuration tab (the page's own header controls are part
   * of the same content area and are counted too, matching how the original smoke suite counted them). */
  async getConfigurationControlCount(): Promise<number> {
    return this.page.locator('main input, main select, main button, main [role="switch"], main [role="checkbox"]').count();
  }

  async isContinuousIngestToggleEnabled(): Promise<boolean> {
    return this.continuousIngestCheckbox.isEnabled();
  }

  async isContinuousIngestChecked(): Promise<boolean> {
    return this.continuousIngestCheckbox.isChecked();
  }

  async toggleContinuousIngest(): Promise<void> {
    await this.click(this.continuousIngestCheckbox);
  }

  async assertContinuousIngestSaveEnabled(): Promise<void> {
    await expect(this.continuousIngestSaveButton).toBeEnabled();
  }

  async assertContinuousIngestSaveDisabled(): Promise<void> {
    await expect(this.continuousIngestSaveButton).toBeDisabled();
  }

  // ----- Auto-refresh (header checkbox, shared by both tabs) -----

  async isAutoRefreshPresent(): Promise<boolean> {
    return (await this.autoRefreshCheckbox.count()) > 0;
  }

  async isAutoRefreshEnabled(): Promise<boolean> {
    return this.autoRefreshCheckbox.isEnabled();
  }

  async isAutoRefreshChecked(): Promise<boolean> {
    return this.autoRefreshCheckbox.isChecked();
  }

  async toggleAutoRefresh(): Promise<void> {
    await this.click(this.autoRefreshCheckbox);
  }

  // ----- Recent runs / Run now -----

  private firstRecentRunRow(): Locator {
    return this.recentRunsCard.locator('table tbody tr').first();
  }

  /** The most recent run's whole row, as one string - e.g. "8/4/2026, 1:58:49 PM 11s ago 1s 0 0 0 0 —". */
  async getLatestRunRowText(): Promise<string> {
    return (await this.firstRecentRunRow().innerText()).replace(/\s+/g, ' ').trim();
  }

  async clickRunNow(): Promise<void> {
    await this.click(this.runNowButton);
  }

  async assertManualIngestQueuedToastShown(): Promise<void> {
    await expect(this.manualIngestQueuedToast).toBeVisible({ timeout: 5_000 });
  }

  /** Waits for the "Recent runs" table's first row to change from whatever it read before Run Now
   * was clicked - proof a new run was actually queued and recorded, not just that a toast appeared. */
  async waitForLatestRunRowToChange(previousRowText: string): Promise<string> {
    await expect
      .poll(() => this.getLatestRunRowText(), { timeout: 30_000 })
      .not.toBe(previousRowText);
    return this.getLatestRunRowText();
  }
}
