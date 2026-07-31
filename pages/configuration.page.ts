import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

/**
 * Picks which table row to open for editing: the 2nd row when the tab has at
 * least two, otherwise the 1st (and only) row. Mirrors the row Smoke's
 * Configuration smoke test has always edited, regardless of which tab or how
 * much seed data that tab currently has.
 */
export function resolveEditableRowIndex(rowCount: number): number {
  return Math.min(1, rowCount - 1);
}

/**
 * Locators and flows for the Configuration screen's four tabs (Administration
 * > Configuration): Ingest sources, Cadences, Delivery methods, and Data types.
 *
 * Kept intentionally lightweight - this only covers navigation, the shared
 * table checks (rows present / column headers), and opening + cancelling the
 * per-tab Edit and Add dialogs, since that's all the current smoke test needs.
 */
export class ConfigurationPage extends BasePage {
  private readonly configurationNavLink: Locator;

  private readonly ingestSourcesTab: Locator;
  private readonly cadencesTab: Locator;
  private readonly deliveryMethodsTab: Locator;
  private readonly dataTypesTab: Locator;

  private readonly ingestSourcesHeading: Locator;
  private readonly cadencesHeading: Locator;
  private readonly deliveryMethodsHeading: Locator;
  private readonly dataTypesHeading: Locator;

  private readonly modal: Locator;
  private readonly modalHeading: Locator;
  private readonly tableHeaderRow: Locator;
  private readonly tableHeaderCells: Locator;
  private readonly tableBody: Locator;
  private readonly tableRows: Locator;

  constructor(page: Page) {
    super(page);
    this.configurationNavLink = page.getByRole('link', { name: 'Configuration', exact: true });

    this.ingestSourcesTab = page.getByRole('button', { name: 'Ingest sources', exact: true });
    this.cadencesTab = page.getByRole('button', { name: 'Cadences', exact: true });
    this.deliveryMethodsTab = page.getByRole('button', { name: 'Delivery methods', exact: true });
    this.dataTypesTab = page.getByRole('button', { name: 'Data types', exact: true });

    this.ingestSourcesHeading = page.getByRole('heading', { name: 'Ingest sources', exact: true });
    this.cadencesHeading = page.getByRole('heading', { name: 'Cadences', exact: true });
    this.deliveryMethodsHeading = page.getByRole('heading', { name: 'Delivery methods', exact: true });
    this.dataTypesHeading = page.getByRole('heading', { name: 'Data types', exact: true });

    // Only one tab's table/modal is ever present at a time, so these
    // generic locators are reused across all four tabs.
    this.modal = page.locator('[role="dialog"]');
    this.modalHeading = this.modal.getByRole('heading').first();
    this.tableHeaderRow = page.locator('table thead tr');
    this.tableHeaderCells = this.tableHeaderRow.locator('th');
    this.tableBody = page.locator('table tbody');
    this.tableRows = this.tableBody.locator('tr');
  }

  // ----- Navigation -----

  async gotoIngestSources(): Promise<void> {
    await this.configurationNavLink.click();
    await this.ingestSourcesTab.click();
    await expect(this.ingestSourcesHeading).toBeVisible();
  }

  async gotoCadences(): Promise<void> {
    await this.configurationNavLink.click();
    await this.cadencesTab.click();
    await expect(this.cadencesHeading).toBeVisible();
  }

  async gotoDeliveryMethods(): Promise<void> {
    await this.configurationNavLink.click();
    await this.deliveryMethodsTab.click();
    await expect(this.deliveryMethodsHeading).toBeVisible();
  }

  async gotoDataTypes(): Promise<void> {
    await this.configurationNavLink.click();
    await this.dataTypesTab.click();
    await expect(this.dataTypesHeading).toBeVisible();
  }

  // ----- Table validation (shared across all four tabs) -----

  async getTableColumnHeaders(): Promise<string[]> {
    await expect(this.tableHeaderCells.first()).toBeVisible();
    const rawHeaders = await this.tableHeaderCells.allTextContents();
    return rawHeaders.map((header) => header.trim()).filter((header) => header.length > 0);
  }

  async assertTableColumnHeaders(expectedColumns: string[]): Promise<void> {
    const actualColumns = await this.getTableColumnHeaders();
    expect(actualColumns).toEqual(expectedColumns);
  }

  async getTableRowCount(): Promise<number> {
    return this.tableRows.count();
  }

  /** Confirms the seed rows (and any others) actually rendered. */
  async assertTableHasRows(): Promise<void> {
    await expect(this.tableRows.first()).toBeVisible();
    const count = await this.getTableRowCount();
    expect(count).toBeGreaterThan(0);
  }

  async highlightTable(): Promise<void> {
    await this.highlight(this.tableBody);
  }

  async clearTableHighlight(): Promise<void> {
    await this.clearHighlight(this.tableBody);
  }

  // ----- Shared modal actions -----

  private async openModal(triggerButtonName: string): Promise<void> {
    await this.click(this.page.getByRole('button', { name: triggerButtonName, exact: true }));
    await expect(this.modal).toBeVisible();
  }

  /** Opens a row action dialog (e.g. Edit) by row position rather than row text, since the smoke
   * test picks "the 2nd row, or the 1st if that's the only one" instead of targeting specific data. */
  private async openRowModalByIndex(rowIndex: number, actionButtonName: string): Promise<void> {
    await this.click(this.tableRows.nth(rowIndex).getByRole('button', { name: actionButtonName, exact: true }));
    await expect(this.modal).toBeVisible();
  }

  /** The open dialog's heading text (e.g. "Edit ingest source", "Add cadence"), read live since it
   * differs per tab rather than being hardcoded. */
  async getModalHeadingText(): Promise<string> {
    await expect(this.modalHeading).toBeVisible();
    return (await this.modalHeading.innerText()).trim();
  }

  /** Closes the open dialog without saving. */
  async cancelModal(): Promise<void> {
    await this.click(this.modal.getByRole('button', { name: 'Cancel', exact: true }));
    await expect(this.modal).toBeHidden();
  }

  // ===================================================================
  // Ingest sources
  // ===================================================================

  async openAddIngestSourceModal(): Promise<void> {
    await this.openModal('Add ingest source');
  }

  async openEditIngestSourceModalByIndex(rowIndex: number): Promise<void> {
    await this.openRowModalByIndex(rowIndex, 'Edit');
  }

  // ===================================================================
  // Cadences
  // ===================================================================

  async openAddCadenceModal(): Promise<void> {
    await this.openModal('Add cadence');
  }

  async openEditCadenceModalByIndex(rowIndex: number): Promise<void> {
    await this.openRowModalByIndex(rowIndex, 'Edit');
  }

  // ===================================================================
  // Delivery methods
  // ===================================================================

  async openAddDeliveryMethodModal(): Promise<void> {
    await this.openModal('Add method');
  }

  async openEditDeliveryMethodModalByIndex(rowIndex: number): Promise<void> {
    await this.openRowModalByIndex(rowIndex, 'Edit');
  }

  // ===================================================================
  // Data types
  // ===================================================================

  async openAddDataTypeModal(): Promise<void> {
    await this.openModal('Add data type');
  }

  async openEditDataTypeModalByIndex(rowIndex: number): Promise<void> {
    await this.openRowModalByIndex(rowIndex, 'Edit');
  }
}
