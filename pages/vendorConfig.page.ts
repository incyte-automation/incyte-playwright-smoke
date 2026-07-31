import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

/**
 * Locators and flows for the Vendor Config screen: the vendor table (search,
 * column filters), and the Add/Edit Vendor modal — covers exactly what the
 * smoke test exercises (table load, search, column filter popovers, and the
 * Add/Edit Vendor form fields, both cancelled without saving).
 */
export class VendorConfigPage extends BasePage {
  // Add/Edit Vendor modal shares this overlay selector.
  private readonly modal: Locator;

  // Vendor Config table
  private readonly vendorConfigNavLink: Locator;
  private readonly vendorConfigHeading: Locator;
  private readonly vendorTableRows: Locator;
  private readonly vendorNameCells: Locator;
  private readonly vendorSearchInput: Locator;
  private readonly vendorCountLabel: Locator;

  constructor(page: Page) {
    super(page);
    this.modal = page.locator('.fixed.inset-0.z-50');

    this.vendorConfigNavLink = page.getByRole('link', { name: 'Vendor Config', exact: true });
    this.vendorConfigHeading = page.getByRole('heading', { name: 'Vendor Config', exact: true });
    this.vendorTableRows = page.locator('table tbody tr');
    this.vendorNameCells = this.vendorTableRows.locator('.font-semibold.text-primary.truncate');
    this.vendorSearchInput = page.getByPlaceholder(/Search vendors by name/);
    // Reads either "293 vendors" (no filter) or "1 of 293 vendors" (filtered).
    this.vendorCountLabel = page.getByText(/^\d+( of \d+)? vendors?$/);
  }

  /** Navigates via the sidebar to the Vendor Config screen. */
  async gotoVendorConfig(): Promise<void> {
    await this.click(this.vendorConfigNavLink);
    await expect(this.vendorConfigHeading).toBeVisible();
  }

  // ----- Vendor table rows & search -----

  /**
   * Counts rows by real vendor-name cells, not raw <tr> elements — the table
   * shows skeleton "loading" placeholder rows first, which are also <tr>s
   * but carry no vendor data yet.
   */
  async getVendorTableRowCount(): Promise<number> {
    return this.vendorNameCells.count();
  }

  /** Row count isn't fixed (vendors are added/removed over time) — just confirm real data actually rendered. */
  async assertVendorTableHasRows(): Promise<void> {
    await expect(this.vendorNameCells.first()).toBeVisible();
    const count = await this.getVendorTableRowCount();
    expect(count, 'No vendor records found in the Vendor Config table.').toBeGreaterThan(0);
  }

  async getVendorNames(): Promise<string[]> {
    const names = await this.vendorNameCells.allTextContents();
    return names.map((name) => name.trim());
  }

  /** Picks the first vendor currently rendered, so the search term always comes from live data. */
  async getFirstVendorName(): Promise<string> {
    await expect(this.vendorNameCells.first()).toBeVisible();
    const names = await this.getVendorNames();
    expect(names.length).toBeGreaterThan(0);
    return names[0];
  }

  async searchVendors(term: string): Promise<void> {
    await this.fill(this.vendorSearchInput, term);
  }

  /** Delete via real key events - this app's search box only reacts to real key events, not the
   * value removal `.fill('')` does. */
  async clearVendorSearch(): Promise<void> {
    await this.vendorSearchInput.press('Control+A');
    await this.vendorSearchInput.press('Delete');
  }

  /** Retries until the (debounced) filter settles and every rendered row matches the search term. */
  async assertSearchResultsMatch(term: string): Promise<void> {
    const lowerTerm = term.toLowerCase();
    await expect(async () => {
      const names = await this.getVendorNames();
      expect(names.length, `Searching for '${term}' returned no results.`).toBeGreaterThan(0);
      for (const name of names) {
        expect(name.toLowerCase(), `Search results do not all match '${term}'.`).toContain(lowerTerm);
      }
    }).toPass();
  }

  // ----- Vendor count label ("293 vendors" / "1 of 293 vendors") -----

  /** Retries until the (debounced) count label settles and reads it as raw text. */
  async getVendorCountLabelText(): Promise<string> {
    await expect(this.vendorCountLabel.first()).toBeVisible();
    return ((await this.vendorCountLabel.first().textContent()) ?? '').trim();
  }

  // ----- Vendor Config column filters -----

  private vendorFilterTriggerButton(label: string): Locator {
    return this.page.locator(`button[aria-label="Filter ${label}"]`);
  }

  private vendorFilterPopover(): Locator {
    return this.page.locator('div.shadow-lg.animate-fade-in');
  }

  /** Every "Filter <Column>" trigger currently rendered on the Vendor Config table, discovered dynamically. */
  async getVendorFilterLabels(): Promise<string[]> {
    const buttons = this.page.locator('button[aria-label^="Filter "]');
    const labels = await buttons.evaluateAll((btns) =>
      btns.map((b) => (b.getAttribute('aria-label') ?? '').replace(/^Filter /, '')),
    );
    return labels.filter((label) => label.length > 0);
  }

  async openVendorColumnFilter(label: string): Promise<void> {
    const trigger = this.vendorFilterTriggerButton(label);
    await expect(trigger).toBeVisible();
    await this.click(trigger);
    await expect(this.vendorFilterPopover(), `'${label}' filter did not open a popover.`).toBeVisible();
  }

  /** Re-clicking the same trigger closes its own popover — clicking a different trigger while one
   * is open just closes the current one instead of opening the next, so every popover here is
   * closed the same way it was opened. */
  async closeVendorColumnFilter(label: string): Promise<void> {
    await this.click(this.vendorFilterTriggerButton(label));
    await expect(this.vendorFilterPopover()).toBeHidden();
  }

  // ----- Add Vendor -----

  async openAddVendorModal(): Promise<void> {
    await this.click(this.page.getByRole('button', { name: /Add vendor/i }));
    await expect(this.modal.getByRole('heading', { name: 'Add New Vendor', exact: true })).toBeVisible();
  }

  /** Opens the vendor-name combobox, searches, and selects an existing vendor by exact name. */
  async searchAndSelectVendorName(name: string): Promise<void> {
    await this.click(this.modal.locator('button', { hasText: 'Select or create a vendor…' }));
    const searchInput = this.page.getByPlaceholder('Search…', { exact: true });
    await this.fill(searchInput, name);
    await this.click(this.page.locator('li[role="option"]', { hasText: name }).first());
  }

  async assertVendorNameSelected(name: string): Promise<void> {
    await expect(this.modal.locator('button', { hasText: name }).first(), `Selected vendor name '${name}' is not displayed.`).toBeVisible();
  }

  async fillVendorPocEmail(email: string): Promise<void> {
    const input = this.modal.locator('input[type="email"]').first();
    await expect(input).toBeVisible();
    await this.fill(input, email);
  }

  async selectVendorTypeByIndex(index: number): Promise<void> {
    const select = this.modal.locator('select').first();
    await expect(select).toBeVisible();
    await select.selectOption({ index });
  }

  // ----- Shared Add/Edit Vendor field dropdowns (Integration status, Cadence, DTC/HCP, Delivery
  // method, Brand, Indication) — every one of these fields is a <label> wrapping a <span> title and
  // a dropdown trigger <button>, so they're all driven the same way regardless of current value. -----

  private fieldTriggerButton(labelText: string): Locator {
    return this.modal.locator(`xpath=.//label[.//span[normalize-space()='${labelText}']]//button`).first();
  }

  async openFieldDropdown(labelText: string): Promise<void> {
    const trigger = this.fieldTriggerButton(labelText);
    await expect(trigger).toBeVisible();
    await this.click(trigger);
    await expect(this.page.locator('li[role="option"]').first()).toBeVisible();
  }

  /** Re-clicking the same trigger toggles its own popover shut. */
  async closeFieldDropdown(labelText: string): Promise<void> {
    await this.click(this.fieldTriggerButton(labelText));
    await expect(this.page.locator('li[role="option"]').first()).toBeHidden();
  }

  async getFieldDropdownOptionTexts(): Promise<string[]> {
    const texts = await this.page.locator('li[role="option"]').allTextContents();
    return texts.map((text) => text.trim());
  }

  async selectFieldDropdownOption(optionText: string): Promise<void> {
    await this.click(this.page.locator('li[role="option"]', { hasText: optionText }).first());
  }

  async isFieldButtonEnabled(labelText: string): Promise<boolean> {
    return this.fieldTriggerButton(labelText).isEnabled();
  }

  async cancelVendorForm(): Promise<void> {
    await this.click(this.modal.locator('button', { hasText: 'Cancel' }).first());
  }

  // ----- Edit Vendor -----

  /** Opens Edit for the first table row by position. */
  async openEditVendorModalForFirstRow(): Promise<void> {
    await this.click(this.vendorTableRows.first().locator('button', { hasText: 'Edit' }));
    await expect(this.modal.locator('button', { hasText: 'Save config' })).toBeVisible();
  }

  async fillVendorComment(text: string): Promise<void> {
    const comment = this.modal.getByPlaceholder('Add a comment…');
    await expect(comment).toBeVisible();
    await this.fill(comment, text);
  }

  async getVendorCommentValue(): Promise<string> {
    return this.modal.getByPlaceholder('Add a comment…').inputValue();
  }
}
