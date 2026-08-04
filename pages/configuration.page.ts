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

  // Toast notifications (e.g. "Disabled source \"...\"") render into a fixed corner region
  // outside the table/modal - shared across every tab's Disable/Deactivate/Reactivate actions.
  private readonly toastRegion: Locator;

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

    this.toastRegion = page.locator('div.fixed.top-4.right-4');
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

  // ----- Role-based access -----

  async assertConfigurationAccessible(): Promise<void> {
    await expect(this.configurationNavLink).toBeVisible();
  }

  /**
   * Confirms a role has no access to Configuration: the sidebar link isn't rendered, and
   * navigating straight to the route redirects away rather than rendering the page - covers
   * roles where access is denied server-side, not just hidden from the nav.
   */
  async assertConfigurationNotAccessible(): Promise<void> {
    await expect(this.configurationNavLink).toBeHidden();
    await this.goto('/admin/configuration');
    await expect(this.page).not.toHaveURL(/\/admin\/configuration/);
    // Let the post-redirect dashboard fully settle before a caller (e.g. logout()) interacts with
    // the header - clicking immediately after the redirect was occasionally flaky.
    await expect(this.page.getByRole('link', { name: 'Operations Home', exact: true })).toBeVisible();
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

  /** First row whose text matches, e.g. an existing "QA Automation Test Source" or "QA MultiRole"
   * seed record - lets the disable/deactivate smoke checks target a known-safe existing row
   * instead of a hardcoded name that seed data may not always contain. A plain string (rather
   * than a regex prefix) re-targets the one specific row by its exact, already-known name - this
   * still resolves correctly (to nothing) once that row is disabled and drops out of the table,
   * whereas re-filtering by the original generic pattern would just match the next similar row. */
  findRowMatching(pattern: RegExp | string): Locator {
    return this.tableRows.filter({ hasText: pattern }).first();
  }

  // ----- Toasts -----

  /** The most recently shown toast's text (e.g. `Disabled source "..."`) - toasts stack and
   * persist until dismissed, so the last one in the region is the latest. */
  async getLatestToastText(): Promise<string> {
    const toasts = this.toastRegion.locator('> div');
    await expect(toasts.last()).toBeVisible();
    return (await toasts.last().innerText()).trim();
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

  /** Confirms the Edit Source dialog's fields and actions are all present, per the smoke test's
   * required field list. Reads live text/labels rather than a screenshot diff. */
  async assertIngestSourceEditFieldsVisible(): Promise<void> {
    await expect(this.modal.getByText('Label', { exact: true })).toBeVisible();
    await expect(this.modal.getByText(/Connection string/i)).toBeVisible();
    await expect(this.modal.getByText('Containers', { exact: true })).toBeVisible();
    await expect(this.modal.getByText('Root prefixes', { exact: true })).toBeVisible();
    await expect(this.modal.getByText('Layout mode', { exact: true })).toBeVisible();
    await expect(this.modal.getByText('Vendor from CSV column', { exact: true })).toBeVisible();
    await expect(this.modal.getByText('Enabled', { exact: true })).toBeVisible();
    await expect(this.modal.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
    await expect(this.modal.getByRole('button', { name: 'Save changes', exact: true })).toBeVisible();
  }

  /**
   * Clicks a source row's Disable button and captures the native `window.confirm()` popup this
   * app uses for that action (unlike every other Configuration dialog, which is a custom
   * [role="dialog"]). Accepts the popup and returns its message so the caller can assert it names
   * the right source.
   */
  async disableIngestSourceRowAndCaptureConfirm(row: Locator): Promise<string> {
    // window.confirm() blocks the page's JS thread the instant it opens, so the click itself
    // won't resolve until the dialog is accepted. A `page.once` callback runs independently of
    // whatever the caller is awaiting, so it can call dialog.accept() the moment the dialog
    // opens - unlike `Promise.all([page.waitForEvent('dialog'), click()])`, which deadlocks
    // because both promises only settle together and neither side calls accept() first.
    let message = '';
    this.page.once('dialog', async (dialog) => {
      message = dialog.message();
      await dialog.accept();
    });
    await this.click(row.getByRole('button', { name: 'Disable', exact: true }));
    return message;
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
