import { expect, type FileChooser, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

const WAIT_TIMEOUT = 60_000;

/** The 5 Target List filter dropdowns exercised by TL-TC-04, in the order they're rendered. */
export const TARGET_LIST_FILTERS = ['Vendor', 'Brand', 'Indication', 'Delivery', 'Email'] as const;
export type TargetListFilter = (typeof TARGET_LIST_FILTERS)[number];

/** A Target List grid/table row's identifying columns. */
export interface VendorRow {
  vendor: string;
  brand: string;
  indication: string;
}

/** A sampled grid row - identifying columns plus the date column being validated. */
export interface DatedVendorRow extends VendorRow {
  date: string;
}

/** The "Send via Outlook" per-record message dialog's populated fields. */
export interface MessageDialogFields {
  vendor: string;
  recipient: string;
  subject: string;
}

/** Escapes regex metacharacters so an arbitrary option name (e.g. "3M", "Dr. Reddy's (US)") can be
 * matched as a literal, exact string via RegExp rather than interpreted as a pattern. */
function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Strips the trailing "N sends" annotation a TL Sent/PLD Received date cell shows alongside its
 * primary date when a combination has more than one historical send (e.g. "Jun 15, 2026\n2 sends")
 * - leaving just the date text itself (or "NULL").
 */
function cleanDateCellText(raw: string): string {
  return raw
    .replace(/\n/g, ' ')
    .replace(/\d+\s*sends?\s*$/i, '')
    .trim();
}

// ===== TEMP QA FILTER START =====
// TEMPORARY: QA seed vendors only exist in the TEST environment, not Production - excluded here
// so every scenario iterates real vendors only. Remove this filter before running against Prod.
function isNotQaVendor(name: string): boolean {
  return !/qa/i.test(name);
}
// ===== TEMP QA FILTER END =====

/**
 * Page object for Target Lists: the initial vendor/brand/indication summary and search, the 5
 * filter dropdowns, the TL Sent / PLD Received date-range filters, the Send Target List / Send
 * Multiple dialogs, the Target List details panel, the per-row List Match upload and Send
 * Message controls, and Email pending / Refresh.
 */
export class TargetListsPage extends BasePage {
  private readonly targetListsNavLink: Locator;
  private readonly filterDropdownPanel: Locator;
  private readonly filterDropdownOptionSpans: Locator;
  private readonly searchInput: Locator;
  private readonly showAllCombinationsButton: Locator;
  private readonly sendTargetListButton: Locator;
  private readonly sendMultipleButton: Locator;
  private readonly emailPendingButton: Locator;
  private readonly refreshButton: Locator;
  private readonly mostRecentActivityHeading: Locator;
  private readonly dialog: Locator;

  constructor(page: Page) {
    super(page);
    // "Target Lists" also labels a pipeline-stage <button> on Operations Home, in addition to
    // this sidebar nav link - matching the anchor tag specifically is unambiguous regardless of
    // DOM order.
    this.targetListsNavLink = page.locator("xpath=//a[normalize-space()='Target Lists']");
    this.filterDropdownPanel = page.locator("xpath=//ul[contains(@class,'overflow-y-auto')]");
    this.filterDropdownOptionSpans = page.locator(
      "xpath=//ul[contains(@class,'overflow-y-auto')]//span[contains(@class,'truncate') and contains(@class,'text-ink-900')]",
    );
    // Matched by a leading-substring regex, not the full placeholder text - the real page ends it
    // with a "…" ellipsis character rather than three literal periods, which an exact/literal
    // match would silently never find (leaving any action on this locator to hang indefinitely).
    this.searchInput = page.getByPlaceholder(/^Search by vendor, brand or indication/i);
    this.showAllCombinationsButton = page.getByRole('button', { name: /Show all combinations/i });
    this.sendTargetListButton = page.getByRole('button', { name: 'Send target list', exact: true });
    this.sendMultipleButton = page.getByRole('button', { name: 'Send multiple', exact: true });
    this.emailPendingButton = page.getByRole('button', { name: /Email pending/i });
    this.refreshButton = page.getByRole('button', { name: 'Refresh', exact: true });
    this.mostRecentActivityHeading = page.getByText('Most recent activity', { exact: false });
    this.dialog = page.getByRole('dialog');
  }

  // ----- Navigation / page load -----

  async goto(): Promise<void> {
    await this.click(this.targetListsNavLink);
  }

  /** Confirms the "Target List Sent & PLD Received" grid has rendered, so callers don't act before the page is ready. */
  async assertPageLoaded(): Promise<void> {
    await expect(this.page.getByText('Target List Sent & PLD Received'), 'Target Lists page did not load.').toBeVisible();
  }

  /** Waits for the "Most recent activity" grid - the page's initial vendor/brand/indication
   * summary - to render, so callers don't read vendor names (e.g. via `getVendorSummaryNames()`)
   * before the page's data has actually loaded. */
  async waitForVendorSummaryLoaded(): Promise<void> {
    await expect(this.mostRecentActivityRows().first(), 'Most recent activity grid did not render.').toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  // ----- "Most recent activity" grid -----

  private mostRecentActivityTable(): Locator {
    return this.mostRecentActivityHeading.locator('xpath=following::table[1]');
  }

  private mostRecentActivityRows(): Locator {
    return this.mostRecentActivityTable().locator('tbody tr');
  }

  private async readRow(row: Locator): Promise<VendorRow> {
    const cells = row.locator('td');
    return {
      vendor: (await cells.nth(0).innerText()).trim(),
      brand: (await cells.nth(1).innerText()).trim(),
      indication: (await cells.nth(2).innerText()).trim(),
    };
  }

  /** Reads {vendor, brand, indication} off every row currently shown in "Most recent activity". */
  async getVisibleActivityRows(): Promise<VendorRow[]> {
    const rows = this.mostRecentActivityRows();
    const count = await rows.count();
    const results: VendorRow[] = [];
    for (let i = 0; i < count; i++) {
      results.push(await this.readRow(rows.nth(i)));
    }
    return results;
  }

  /** Every vendor name currently in the grid, read via the Vendor filter dropdown (the same reliable source used for Brand/Indication) rather than a hardcoded list. */
  async getVendorSummaryNames(): Promise<string[]> {
    const names = await this.getAllOptionsForFilter('Vendor');
    return names.filter(isNotQaVendor); // ===== TEMP QA FILTER =====
  }

  /** The numeric badge on "Show all combinations" - the total vendor+brand+indication combination count for the current search/filter. */
  async getShowAllCombinationsCount(): Promise<number> {
    await expect(this.showAllCombinationsButton, '"Show all combinations" control is not visible.').toBeVisible();
    const text = (await this.showAllCombinationsButton.innerText()).trim();
    const match = text.match(/(\d+)/);
    expect(match, `"Show all combinations" has no numeric count in "${text}".`).not.toBeNull();
    return Number(match![1]);
  }

  /** Opens the "Show all combinations" dialog and returns every {vendor, brand, indication} row it lists, then closes it. */
  async openAllCombinationsDialogAndClose(): Promise<VendorRow[]> {
    await this.click(this.showAllCombinationsButton);
    await expect(this.dialog, '"Show all combinations" dialog did not open.').toBeVisible();

    const rows = this.dialog.locator('tbody tr');
    const count = await rows.count();
    const results: VendorRow[] = [];
    for (let i = 0; i < count; i++) {
      results.push(await this.readRow(rows.nth(i)));
    }

    await this.dialog.getByRole('button', { name: /^(Close|Cancel)$/i }).click();
    await expect(this.dialog, '"Show all combinations" dialog did not close.').toBeHidden();
    return results;
  }

  // ----- Free-text search (vendor / brand / indication) -----

  async searchTargetList(term: string): Promise<void> {
    await this.fill(this.searchInput, term);
  }

  async clearSearch(): Promise<void> {
    await this.searchInput.fill('');
  }

  /**
   * Searches for `term` and verifies every row it narrows "Most recent activity" down to belongs
   * to it under the given column (vendor/brand/indication) - both in the default preview and, if
   * present, in the full "Show all combinations" list. Leaves the search box filled; the caller
   * clears it via `clearSearch()`.
   */
  async searchAndVerifyMatches(column: keyof VendorRow, term: string): Promise<{ combinationCount: number }> {
    await this.searchTargetList(term);

    // "Most recent activity" always has rows before the search filter re-renders, so polling for
    // just "row count > 0" can pass immediately on stale, pre-filter rows still on screen from
    // before the app's debounced filter finished. Poll for the rows actually reflecting the
    // searched term instead, and fall through to the explicit per-row assertion below for a
    // message that names the offending row rather than surfacing the poll's generic timeout.
    const lowerTerm = term.toLowerCase();
    let preview: VendorRow[] = [];
    try {
      await expect
        .poll(
          async () => {
            preview = await this.getVisibleActivityRows();
            return preview.length > 0 && preview.every((row) => row[column].toLowerCase().includes(lowerTerm));
          },
          { timeout: WAIT_TIMEOUT },
        )
        .toBe(true);
    } catch {
      // Handled by the explicit assertions below.
    }

    // The search box matches substrings (searching "DLBCL" also returns the distinct indication
    // "DLBCL-FL"), so "belongs to" means the column contains the term, not that it equals it.
    expect(preview.length, `Search for "${term}" narrowed "Most recent activity" to no rows.`).toBeGreaterThan(0);
    for (const row of preview) {
      expect(row[column].toLowerCase(), `Preview row does not belong to "${term}": ${JSON.stringify(row)}`).toContain(term.toLowerCase());
    }

    // "Show all combinations" only renders when there's more to show beyond the single preview
    // row - a term matching just one combination leaves it absent entirely, so the preview row
    // count is the combination count in that case.
    const hasShowAll = await this.showAllCombinationsButton.isVisible().catch(() => false);
    if (!hasShowAll) {
      return { combinationCount: preview.length };
    }

    const combinationCount = await this.getShowAllCombinationsCount();
    const all = await this.openAllCombinationsDialogAndClose();
    for (const row of all) {
      expect(
        row[column].toLowerCase(),
        `"Show all combinations" row does not belong to "${term}": ${JSON.stringify(row)}`,
      ).toContain(term.toLowerCase());
    }

    return { combinationCount };
  }

  // ----- Filter dropdowns (Vendor/Brand/Indication/Delivery/Email) -----

  private filterTriggerButton(label: string): Locator {
    return this.page.locator(`xpath=//button[.//span[normalize-space()='${label}']]`);
  }

  /** Opens a Target List filter dropdown by its label (Vendor/Brand/Indication/Delivery/Email). */
  async openFilterDropdown(label: string): Promise<void> {
    const trigger = this.filterTriggerButton(label);
    await expect(trigger).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.click(trigger);
  }

  /** Opens the dropdown only if it isn't already open - some options (e.g. Email's "All") close the panel on selection, others don't, so this is safe to call before every option pick in a loop. */
  async ensureFilterDropdownOpen(label: string): Promise<void> {
    const isOpen = await this.filterDropdownPanel.isVisible().catch(() => false);
    if (!isOpen) {
      await this.openFilterDropdown(label);
    }
  }

  /**
   * Reads the currently open filter dropdown's option names, ignoring blank entries. If no
   * option ever appears, this checks whether the panel itself rendered: if it did, the dropdown
   * simply has no data for this filter (an empty array is returned so the caller can soft-skip
   * and report it); if it didn't, the click that opened it never actually worked and that timeout
   * is a genuine failure that's re-raised instead of being swallowed.
   */
  async getFilterDropdownOptionNames(): Promise<string[]> {
    try {
      await expect(this.filterDropdownOptionSpans.first()).toBeVisible({ timeout: WAIT_TIMEOUT });
    } catch (exc) {
      if ((await this.filterDropdownPanel.count()) === 0) {
        throw exc;
      }
      return [];
    }
    const texts = await this.filterDropdownOptionSpans.allInnerTexts();
    return texts.map((text) => text.trim()).filter(Boolean);
  }

  /**
   * Selects a specific option by its exact text (not substring - a substring match would let an
   * option name that's a prefix of another, e.g. "Merck" vs "Merck Inc.", select the wrong button).
   */
  async selectFilterOption(name: string): Promise<void> {
    const optionButton = this.filterDropdownPanel
      .locator('button')
      .filter({
        has: this.page.locator('span.truncate.text-ink-900', { hasText: new RegExp(`^${escapeForRegExp(name)}$`) }),
      })
      .first();
    await expect(optionButton).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.click(optionButton);
  }

  /** Opens a filter dropdown, reads every (non-blank) option name, and closes it again. */
  async getAllOptionsForFilter(label: TargetListFilter): Promise<string[]> {
    await this.openFilterDropdown(label);
    const options = await this.getFilterDropdownOptionNames();
    await this.closeFilterDropdown();
    return options;
  }

  /** The Target List table's currently displayed row count, after a filter has been applied. */
  async getFilteredRowCount(): Promise<number> {
    return this.page.locator('xpath=//table/tbody/tr').count();
  }

  /** Some filters (e.g. Email's "All") reset without ever creating an active filter chip - probed
   * for instead of assumed to always be there, so there may be nothing to clear. */
  async clearFilterIfPresent(label: string): Promise<void> {
    const clearButton = this.page.locator(`xpath=//button[@aria-label='Clear ${label} filter']`);
    try {
      await expect(clearButton).toBeVisible({ timeout: 5_000 });
      await this.click(clearButton);
      await expect(clearButton).toBeHidden({ timeout: WAIT_TIMEOUT });
    } catch {
      // No active filter chip present - nothing to clear.
    }
  }

  /** Closes the filter dropdown panel via the page heading, and doesn't proceed until it's
   * actually gone - otherwise a slow-closing panel can still be open when the next filter tries
   * to click through it. */
  async closeFilterDropdown(): Promise<void> {
    await this.click(this.page.locator('h1'));
    await expect(this.filterDropdownPanel).toBeHidden();
  }

  // ----- TL Sent / PLD Received date-range filters -----

  /**
   * The "dd-mm-yyyy" text next to each date input is a display mask, not a real `placeholder`
   * attribute - the inputs themselves are unlabeled, so they're matched by DOM position (the two
   * inputs immediately following the range's own label) rather than by placeholder text.
   */
  private dateRangeInputs(label: 'TL Sent' | 'PLD received'): { from: Locator; to: Locator } {
    const anchor = this.page.getByText(label, { exact: false }).first();
    const inputs = anchor.locator('xpath=following::input');
    return { from: inputs.nth(0), to: inputs.nth(1) };
  }

  /** Fills both ends of a date-range filter - native <input type="date"> elements, so values must be ISO yyyy-mm-dd - and waits for the grid to settle. Passing the same date for both ends isolates that single day. */
  async setDateRangeFilter(label: 'TL Sent' | 'PLD received', fromIsoDate: string, toIsoDate: string): Promise<void> {
    const { from, to } = this.dateRangeInputs(label);
    await this.fill(from, fromIsoDate);
    await this.fill(to, toIsoDate);
    await this.page.waitForTimeout(1_000);
  }

  /**
   * Clears an applied TL Sent / PLD Received date-range filter by emptying both its inputs - the
   * filter's own "Clear ... range" chip button only reliably empties one of the two inputs per
   * click, so both are emptied directly instead - and waits for the grid to settle back to its
   * unfiltered state.
   */
  async clearDateRangeFilter(label: 'TL Sent' | 'PLD received'): Promise<void> {
    const { from, to } = this.dateRangeInputs(label);
    await this.fill(from, '');
    await this.fill(to, '');
    await this.page.waitForTimeout(1_000);
  }

  /** Reads {vendor, brand, indication, date} for every row currently shown in "Most recent activity" - the date cell cleaned of any "N sends" annotation. */
  async getVisibleActivityRowsWithDate(dateColumnIndex: number): Promise<DatedVendorRow[]> {
    const rows = this.mostRecentActivityRows();
    const count = await rows.count();
    const results: DatedVendorRow[] = [];
    for (let i = 0; i < count; i++) {
      const base = await this.readRow(rows.nth(i));
      const rawDate = (await rows.nth(i).locator('td').nth(dateColumnIndex).innerText()).trim();
      results.push({ ...base, date: cleanDateCellText(rawDate) });
    }
    return results;
  }

  /** Opens "Show all combinations", reads {vendor, brand, indication, date} (date cleaned of any "N sends" annotation) for every row it lists, then closes it. */
  async getAllCombinationsWithDate(dateColumnIndex: number): Promise<DatedVendorRow[]> {
    await this.click(this.showAllCombinationsButton);
    await expect(this.dialog, '"Show all combinations" dialog did not open.').toBeVisible();

    const rows = this.dialog.locator('tbody tr');
    const count = await rows.count();
    const results: DatedVendorRow[] = [];
    for (let i = 0; i < count; i++) {
      const base = await this.readRow(rows.nth(i));
      const rawDate = (await rows.nth(i).locator('td').nth(dateColumnIndex).innerText()).trim();
      results.push({ ...base, date: cleanDateCellText(rawDate) });
    }

    await this.dialog.getByRole('button', { name: /^(Close|Cancel)$/i }).click();
    await expect(this.dialog, '"Show all combinations" dialog did not close.').toBeHidden();
    return results;
  }

  /**
   * Every row currently matching the active search/filter, with its date column - drawn from
   * "Show all combinations" when it's present (more than the single previewed combination),
   * otherwise from the "Most recent activity" preview alone. Waits (bounded) for "Show all
   * combinations" to render before deciding it's absent - called right after navigation/a filter
   * change, its badge count can still be catching up, and checking too early would wrongly fall
   * back to just the single previewed row.
   */
  async getAllMatchingRowsWithDate(dateColumnIndex: number): Promise<DatedVendorRow[]> {
    await expect(this.mostRecentActivityRows().first(), 'Most recent activity grid did not render.').toBeVisible({ timeout: WAIT_TIMEOUT });
    const hasShowAll = await this.showAllCombinationsButton
      .waitFor({ state: 'visible', timeout: 5_000 })
      .then(() => true)
      .catch(() => false);
    return hasShowAll ? this.getAllCombinationsWithDate(dateColumnIndex) : this.getVisibleActivityRowsWithDate(dateColumnIndex);
  }

  // ----- Send Target List (single vendor) -----

  async openSendTargetListDialog(): Promise<void> {
    await expect(this.sendTargetListButton, '"Send target list" button is not visible.').toBeVisible();
    await this.click(this.sendTargetListButton);
    await expect(this.dialog, '"Send target list" dialog did not open.').toBeVisible();
  }

  // Both the Vendor and Brand/Indication pickers are the same custom listbox widget used by the
  // main-page filter dropdowns (a button that opens a portaled `<ul class="...overflow-y-auto...">`
  // of `<li role="option">` entries) - not a native <select>, so they're driven the same way.
  private sendDialogVendorButton(): Locator {
    return this.dialog.getByRole('button', { name: /^Vendor/ }).first();
  }

  private sendDialogComboButton(): Locator {
    return this.dialog.getByRole('button', { name: /Brand \/ Indication/i }).first();
  }

  private optionsListPanel(): Locator {
    return this.page.locator("xpath=//ul[contains(@class,'overflow-y-auto')]").last();
  }

  async getSendDialogVendorNames(): Promise<string[]> {
    const trigger = this.sendDialogVendorButton();
    await this.click(trigger);
    const panel = this.optionsListPanel();
    await expect(panel.locator('li[role="option"]').first(), 'Vendor picker has no options.').toBeVisible({ timeout: WAIT_TIMEOUT });
    const names = (await panel.locator('li[role="option"] span').allInnerTexts()).map((text) => text.trim()).filter(Boolean);
    // Escape closes the whole "Send target list" dialog, not just this listbox (it isn't its own
    // escape-aware widget) - re-clicking the trigger toggles just the listbox shut instead.
    await this.click(trigger);
    await expect(panel, 'Vendor picker did not close.').toBeHidden();
    return names.filter(isNotQaVendor); // ===== TEMP QA FILTER =====
  }

  async selectSendDialogVendor(name: string): Promise<void> {
    await this.click(this.sendDialogVendorButton());
    const panel = this.optionsListPanel();
    const option = panel
      .locator('li[role="option"]')
      .filter({ has: this.page.locator('span', { hasText: new RegExp(`^${escapeForRegExp(name)}$`) }) })
      .first();
    await expect(option, `Vendor option "${name}" is not visible.`).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.click(option);
    await expect(this.sendDialogVendorButton(), `Vendor button did not update to "${name}".`).toContainText(name);
  }

  /** Every Brand/Indication combo option (e.g. "JAKAFI · GVHD") offered for the currently selected vendor - empty when that vendor has no contracted feeds (the picker button stays disabled). */
  async getSendDialogComboOptions(): Promise<string[]> {
    const comboButton = this.sendDialogComboButton();
    if (await comboButton.isDisabled()) return [];

    await this.click(comboButton);
    const panel = this.optionsListPanel();
    await expect(panel.locator('li[role="option"]').first(), 'Brand/Indication picker has no options.').toBeVisible({ timeout: WAIT_TIMEOUT });
    const options = (await panel.locator('li[role="option"] span').allInnerTexts()).map((text) => text.trim()).filter(Boolean);
    // Escape closes the whole dialog rather than just this listbox - toggle it shut instead.
    await this.click(comboButton);
    await expect(panel, 'Brand/Indication picker did not close.').toBeHidden();
    return options;
  }

  /** Selects a Brand/Indication combo option and reports whether "Send target list" became enabled. */
  async selectSendDialogComboAndCheckSend(combo: string): Promise<boolean> {
    await this.click(this.sendDialogComboButton());
    const panel = this.optionsListPanel();
    const option = panel.locator('li[role="option"]').filter({ hasText: combo }).first();
    await expect(option, `Brand/Indication option "${combo}" is not visible.`).toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.click(option);
    await expect(this.sendDialogComboButton(), `Brand/Indication button did not update to "${combo}".`).toContainText(combo);

    const sendButton = this.dialog.getByRole('button', { name: 'Send target list', exact: true });
    return sendButton.isEnabled();
  }

  async cancelSendDialog(): Promise<void> {
    await this.dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(this.dialog, '"Send target list" dialog did not close.').toBeHidden();
  }

  // ----- Send Multiple Vendor Target Lists -----

  async openSendMultipleDialog(): Promise<void> {
    await expect(this.sendMultipleButton, '"Send multiple" button is not visible.').toBeVisible();
    await this.click(this.sendMultipleButton);
    await expect(this.dialog, '"Send multiple" dialog did not open.').toBeVisible();
  }

  private sendMultipleSearchInput(): Locator {
    return this.dialog.locator('input[type="text"], input:not([type])').first();
  }

  async searchInSendMultipleDialog(term: string): Promise<void> {
    await this.fill(this.sendMultipleSearchInput(), term);
  }

  async clearSendMultipleSearch(): Promise<void> {
    await this.sendMultipleSearchInput().fill('');
  }

  private sendMultipleRows(): Locator {
    return this.dialog.locator('table tbody tr');
  }

  /** Reads {vendor, brand, indication} off every row currently shown in the Send Multiple dialog's checkbox table (column 0 is the checkbox itself). */
  async getSendMultipleRows(): Promise<VendorRow[]> {
    const rows = this.sendMultipleRows();
    const count = await rows.count();
    const results: VendorRow[] = [];
    for (let i = 0; i < count; i++) {
      const cells = rows.nth(i).locator('td');
      results.push({
        vendor: (await cells.nth(1).innerText()).trim(),
        brand: (await cells.nth(2).innerText()).trim(),
        indication: (await cells.nth(3).innerText()).trim(),
      });
    }
    return results;
  }

  /** Checks every checkbox currently visible in the Send Multiple table and returns how many were checked. */
  async checkAllVisibleSendMultipleRows(): Promise<number> {
    const rows = this.sendMultipleRows();
    const count = await rows.count();
    for (let i = 0; i < count; i++) {
      const checkbox = rows.nth(i).locator('input[type="checkbox"]');
      if (!(await checkbox.isChecked())) await checkbox.check();
    }
    return count;
  }

  /** The "X of Y selected" counter text shown above the Send Multiple checkbox table. */
  async getSendMultipleSelectionSummary(): Promise<string> {
    const summary = this.dialog.getByText(/\d+\s+of\s+\d+\s+selected/i);
    return (await summary.innerText()).trim();
  }

  async cancelSendMultipleDialog(): Promise<void> {
    await this.dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(this.dialog, '"Send multiple" dialog did not close.').toBeHidden();
  }

  // ----- Row-level actions: Target List details panel -----

  /** The first row currently shown in "Most recent activity" - "any available" record, read dynamically rather than a hardcoded one. */
  private firstActivityRow(): Locator {
    return this.mostRecentActivityRows().first();
  }

  private activityRowCell(row: Locator, index: number): Locator {
    return row.locator('td').nth(index);
  }

  /**
   * Clicks the first row's "TL Sent" date, which opens a "Full send history" dialog (even for a
   * single send) rather than the full details view directly - drilling into its first history
   * row is what actually opens the "Editable fields" details panel. Reads the read-only Target
   * List / Vendor & Brand fields, leaving the panel open. All field lookups are scoped to the
   * open dialog, since the main grid has its own same-named column headers (Vendor/Brand/
   * Indication/Delivery/Comments) that would otherwise collide with an unscoped page-wide lookup.
   */
  /** The topmost open dialog - clicking a history row stacks the full "Editable fields" details
   * panel on top of the "Full send history" dialog it was opened from, so both are open at once
   * and the most-recently-opened (last in DOM order) is the one every details-panel lookup needs. */
  private topDialog(): Locator {
    return this.dialog.last();
  }

  async openFirstRowDetails(): Promise<{ title: string; fields: Record<string, string> }> {
    const row = this.firstActivityRow();
    // The date cell renders its own clickable <button> - clicking the <td> itself doesn't
    // reliably hit it, so the button inside is targeted directly.
    await this.click(this.activityRowCell(row, 3).locator('button'));
    await expect(this.dialog, 'Send history dialog did not open.').toBeVisible();
    await this.click(this.dialog.locator('table tbody tr').first());

    const detailsDialog = this.topDialog();
    await expect(detailsDialog.getByRole('heading', { name: 'Editable fields' }), 'Target List details panel did not open.').toBeVisible();

    const title = (await detailsDialog.locator('h2, h1').filter({ hasText: /·/ }).first().innerText()).trim();

    const fieldNames = ['Target list ID', 'Name', 'Batch ID', 'Rows sent', 'Vendor', 'Brand', 'Indication'];
    const fields: Record<string, string> = {};
    for (const name of fieldNames) {
      const value = detailsDialog.getByText(name, { exact: true }).locator('xpath=following-sibling::*[1]');
      fields[name] = (await value.innerText().catch(() => '')).trim();
    }
    return { title, fields };
  }

  /** Opens the details panel's Delivery dropdown and edits the Comments field, without saving. Returns the Delivery dropdown's (non-blank) options. */
  async interactWithDetailsEditableFields(): Promise<string[]> {
    const detailsDialog = this.topDialog();
    const deliveryDropdown = detailsDialog.getByText('Delivery', { exact: true }).locator('xpath=following::select[1]');
    await expect(deliveryDropdown, 'Delivery dropdown is not visible in the details panel.').toBeVisible();
    const deliveryOptions = await deliveryDropdown.locator('option').allTextContents();
    expect(deliveryOptions.length, 'Delivery dropdown has no options.').toBeGreaterThan(0);

    const commentsField = detailsDialog.getByText('Comments', { exact: true }).locator('xpath=following::textarea[1]');
    await expect(commentsField, 'Comments field is not visible in the details panel.').toBeVisible();
    await commentsField.fill('QA verification - not saved');

    return deliveryOptions.map((text) => text.trim()).filter(Boolean);
  }

  /**
   * Discards the edited fields (Reset, where offered) and closes the details panel - never Save
   * changes - then also closes the "Full send history" dialog left open underneath it, so no
   * dialog remains open behind the grid.
   */
  async closeDetailsPanelWithoutSaving(): Promise<void> {
    const detailsDialog = this.topDialog();
    const resetButton = detailsDialog.getByRole('button', { name: 'Reset', exact: true });
    if (await resetButton.isEnabled().catch(() => false)) await resetButton.click();

    const closeButton = detailsDialog.locator('button[aria-label="Close" i]').first();
    await expect(closeButton, 'Target List details panel has no visible Close control.').toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.click(closeButton);

    await expect(this.dialog, 'Target List details panel did not close.').toHaveCount(1, { timeout: WAIT_TIMEOUT });
    const historyCloseButton = this.dialog.locator('button[aria-label="Close" i]').first();
    await this.click(historyCloseButton);
    await expect(this.dialog, 'Send history dialog did not close.').toBeHidden();
  }

  // ----- Row-level actions: List Match upload -----

  /**
   * Clicks the first row's List Match upload control and verifies the browser's file chooser
   * opens - never selects a file (`setFiles([])` dismisses the chooser cleanly; leaving it
   * unresolved blocks all further page interaction). The row itself also has its own click
   * handler (for opening its send-history dialog) that the upload button's click bubbles up to
   * as a side effect, so any dialog left open by that is closed before returning.
   */
  async openFirstRowListMatchFileChooser(): Promise<boolean> {
    const row = this.firstActivityRow();
    const uploadButton = this.activityRowCell(row, 7).locator('button');
    await expect(uploadButton, 'List Match upload control is not visible.').toBeVisible({ timeout: WAIT_TIMEOUT });
    await expect(uploadButton, 'List Match column\'s control is not the upload button.').toHaveAttribute('title', /upload/i);

    const chooserPromise = this.page.waitForEvent('filechooser', { timeout: WAIT_TIMEOUT });
    await this.click(uploadButton);
    const chooser: FileChooser = await chooserPromise;
    await chooser.setFiles([]);

    if (await this.dialog.count() > 0) {
      await this.page.keyboard.press('Escape');
      await expect(this.dialog, 'Send-history dialog opened as a side effect of the List Match click did not close.').toBeHidden();
    }

    return chooser !== null;
  }

  // ----- Row-level actions: per-row Send Message (Outlook) -----

  /**
   * The "Send via Outlook" dialog has two elements matched by role+name "Close" - a small
   * icon-only header button (name via aria-label) and the footer text button - so `hasText` picks
   * the visible-text one specifically, avoiding a strict-mode ambiguity between the two.
   */
  private dialogCloseButton(): Locator {
    return this.dialog.getByRole('button', { name: 'Close', exact: true }).filter({ hasText: 'Close' });
  }

  /** Clicks the first row's per-record Send Message icon, verifies the "Send via Outlook" dialog opens, and reads its Vendor/Recipient/Subject fields - leaving it open for the caller to screenshot before closing it via `closeMessageDialog()`. */
  async openFirstRowMessageDialog(): Promise<MessageDialogFields> {
    const row = this.firstActivityRow();
    const vendor = (await this.activityRowCell(row, 0).innerText()).trim();
    const messageButton = this.activityRowCell(row, 8).locator('button');
    await this.click(messageButton);
    await expect(this.dialog.getByText('Send via Outlook'), 'Per-row "Send via Outlook" dialog did not open.').toBeVisible();

    // Recipients render as removable chips (e.g. "jane@vendor.com" + a Remove button) inside the
    // "To (vendor POCs)" field, not a plain input with a value - so the container's own text is
    // read instead of trying `.inputValue()` on it.
    const recipientContainer = this.dialog.getByText(/^To\s*\(/i).first().locator('xpath=following-sibling::*[1]');
    const recipient = (await recipientContainer.innerText().catch(() => '')).trim();
    const subjectField = this.dialog.getByLabel(/subject/i).first();
    const subject = (await subjectField.inputValue().catch(() => '')).trim();

    return { vendor, recipient, subject };
  }

  async closeMessageDialog(): Promise<void> {
    await this.dialogCloseButton().click();
    await expect(this.dialog, 'Per-row "Send via Outlook" dialog did not close.').toBeHidden();
  }

  // ----- Email pending / Refresh -----

  async isEmailPendingVisible(): Promise<boolean> {
    return this.emailPendingButton.isVisible().catch(() => false);
  }

  /** The numeric badge count on the "Email pending" button. */
  async getEmailPendingCount(): Promise<number> {
    const text = (await this.emailPendingButton.innerText()).trim();
    const match = text.match(/(\d+)/);
    expect(match, `"Email pending" has no numeric count in "${text}".`).not.toBeNull();
    return Number(match![1]);
  }

  /** Clicks the bulk "Email pending" button and verifies the "Send via Outlook" dialog opens, leaving it open. */
  async openSendViaOutlookFromEmailPending(): Promise<void> {
    await this.click(this.emailPendingButton);
    await expect(this.dialog.getByText('Send via Outlook'), '"Send via Outlook" dialog did not open.').toBeVisible();
  }

  async closeSendViaOutlookDialog(): Promise<void> {
    await this.dialogCloseButton().click();
    await expect(this.dialog, '"Send via Outlook" dialog did not close.').toBeHidden();
  }

  /** Clicks Refresh and returns the success toast's text (e.g. "Target lists refreshed."). */
  async clickRefreshAndGetNotification(): Promise<string> {
    await this.click(this.refreshButton);
    const toast = this.page.getByText(/refreshed/i);
    await expect(toast, 'Refresh success notification did not appear.').toBeVisible({ timeout: WAIT_TIMEOUT });
    return (await toast.innerText()).trim();
  }
}
