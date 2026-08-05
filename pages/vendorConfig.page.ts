import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

/** Escapes regex metacharacters so an arbitrary (often dynamically-discovered) name — e.g. a
 * "QA Automation Type 1784272135705 (Updated)" data type, whose parentheses would otherwise be
 * read as a regex group — can be matched as a literal, exact string via RegExp. */
function escapeForRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Locators and flows for the Vendor Config screen: the vendor table (search,
 * column filters, column headers), and the Add/Edit Vendor modal.
 */
export class VendorConfigPage extends BasePage {
  // How long a vendor row is allowed to take to appear/update after a search or filter before
  // it's treated as stuck rather than just slow - well above the default 5s assertion timeout to
  // absorb real backend/network latency without masking an actual failure.
  private static readonly DATA_LOAD_TIMEOUT_MS = 30_000;

  // Add/Edit Vendor modal shares this overlay selector.
  private readonly modal: Locator;

  // Vendor Config table
  private readonly vendorConfigNavLink: Locator;
  private readonly vendorConfigHeading: Locator;
  private readonly vendorConfigDescription: Locator;
  private readonly slaInfoBanner: Locator;
  private readonly addVendorButton: Locator;
  private readonly vendorTableRows: Locator;
  private readonly vendorNameCells: Locator;
  private readonly vendorEmailCells: Locator;
  private readonly vendorSearchInput: Locator;
  private readonly vendorCountLabel: Locator;
  private readonly vendorTableHeaderRow: Locator;
  private readonly vendorTableHeaderCells: Locator;

  constructor(page: Page) {
    super(page);
    this.modal = page.locator('.fixed.inset-0.z-50');

    this.vendorConfigNavLink = page.getByRole('link', { name: 'Vendor Config', exact: true });
    this.vendorConfigHeading = page.getByRole('heading', { name: 'Vendor Config', exact: true });
    this.vendorConfigDescription = this.vendorConfigHeading.locator('xpath=following-sibling::p[1]');
    this.slaInfoBanner = page.getByText('SLA threshold drives monitoring', { exact: false });
    this.addVendorButton = page.getByRole('button', { name: /Add vendor/i });
    this.vendorTableRows = page.locator('table tbody tr');
    this.vendorNameCells = this.vendorTableRows.locator('.font-semibold.text-primary.truncate');
    this.vendorEmailCells = this.vendorTableRows.locator('.text-muted.truncate.font-mono');
    this.vendorSearchInput = page.getByPlaceholder(/Search vendors by name/);
    // Reads either "293 vendors" (no filter) or "1 of 293 vendors" (filtered).
    this.vendorCountLabel = page.getByText(/^\d+( of \d+)? vendors?$/);
    this.vendorTableHeaderRow = page.locator('table thead tr');
    this.vendorTableHeaderCells = this.vendorTableHeaderRow.locator('th');
  }

  /**
   * Verifies every structural element of the freshly-loaded Vendor Config page: the left-nav
   * link is marked active (`aria-current="page"`), the heading, description, and SLA info banner
   * are displayed, the search box and vendor count are visible, the Add vendor button is visible
   * and enabled, and the vendor table itself has rows.
   */
  async assertVendorConfigPageLoaded(): Promise<void> {
    await expect(this.vendorConfigNavLink).toHaveAttribute('aria-current', 'page');
    await expect(this.vendorConfigHeading).toBeVisible();
    await expect(this.vendorConfigDescription).toBeVisible();
    await expect(this.slaInfoBanner).toBeVisible();
    await expect(this.vendorSearchInput).toBeVisible();
    await this.getVendorCountLabelText(); // asserts the count label itself is visible
    await expect(this.addVendorButton).toBeVisible();
    await expect(this.addVendorButton).toBeEnabled();
    await this.assertVendorTableHasRows();
  }

  /** Navigates via the sidebar to the Vendor Config screen. */
  async gotoVendorConfig(): Promise<void> {
    await this.click(this.vendorConfigNavLink);
    await expect(this.vendorConfigHeading).toBeVisible();
  }

  /**
   * Confirms Vendor Config is not accessible to the current (role-restricted) user: the sidebar
   * link is hidden. Only the nav-link check is asserted here - unlike RolesPermissionsPage/
   * ConfigurationPage's equivalents, this deliberately skips a direct-URL-redirect check since
   * the exact admin route for this screen hasn't been confirmed live.
   */
  async assertVendorConfigNotAccessible(): Promise<void> {
    await expect(this.vendorConfigNavLink).toBeHidden();
  }

  async highlightVendorTableHeader(): Promise<void> {
    await this.highlight(this.vendorTableHeaderRow);
  }

  async clearVendorTableHeaderHighlight(): Promise<void> {
    await this.clearHighlight(this.vendorTableHeaderRow);
  }

  /** Reads the vendor table's column headers, stripping sort-icon glyphs and blank action columns. */
  async getVendorTableColumnHeaders(): Promise<string[]> {
    const rawHeaders = await this.vendorTableHeaderCells.allTextContents();
    return rawHeaders.map((header) => header.replace(/[⇅↑↓]/g, '').trim()).filter((header) => header.length > 0);
  }

  /** Verifies the vendor table displays exactly the expected columns, in order. */
  async assertVendorTableColumnHeaders(expectedColumns: string[]): Promise<void> {
    const actualColumns = await this.getVendorTableColumnHeaders();
    expect(actualColumns).toEqual(expectedColumns);
  }

  /** Whether the app's own "no results" message (confirmed live: "No vendors match your
   * filters") is currently displayed - used for an invalid/non-matching search term. */
  async hasNoVendorsMatchMessage(): Promise<boolean> {
    return (await this.page.getByText('No vendors match your filters', { exact: false }).count()) > 0;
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
    await expect(this.vendorNameCells.first()).toBeVisible({ timeout: VendorConfigPage.DATA_LOAD_TIMEOUT_MS });
    const count = await this.getVendorTableRowCount();
    expect(count, 'No vendor records found in the Vendor Config table.').toBeGreaterThan(0);
  }

  async getVendorNames(): Promise<string[]> {
    const names = await this.vendorNameCells.allTextContents();
    return names.map((name) => name.trim());
  }

  /** Every currently-rendered row's POC email, in row order (aligned with {@link getVendorNames}). */
  async getVendorEmails(): Promise<string[]> {
    const emails = await this.vendorEmailCells.allTextContents();
    return emails.map((email) => email.trim());
  }

  /** Picks the first vendor currently rendered, so the search term always comes from live data. */
  async getFirstVendorName(): Promise<string> {
    await expect(this.vendorNameCells.first()).toBeVisible({ timeout: VendorConfigPage.DATA_LOAD_TIMEOUT_MS });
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

  /** Confirms a vendor's row is listed after a search/filter. Given a generous timeout rather
   * than the default 5s - unlike its sibling `assertSearchResultsMatch` above (which already
   * retries via `.toPass()`), this was a bare `toBeVisible()` call, making it the one place in
   * this file exposed to real backend/search latency across the many search loops that call it
   * (`verifyVendorSearch`, `verifyDynamicVendorSearchMatrix`, etc.) - confirmed as an intermittent
   * failure point under real (non-mocked) network conditions. */
  async assertVendorListed(vendorName: string): Promise<void> {
    await expect(this.vendorRowByName(vendorName), `Vendor '${vendorName}' is not listed.`).toBeVisible({
      timeout: VendorConfigPage.DATA_LOAD_TIMEOUT_MS,
    });
  }

  // ----- Vendor count label ("293 vendors" / "1 of 293 vendors") -----

  /** Retries until the (debounced) count label settles and reads it as raw text. */
  async getVendorCountLabelText(): Promise<string> {
    await expect(this.vendorCountLabel.first()).toBeVisible();
    return ((await this.vendorCountLabel.first().textContent()) ?? '').trim();
  }

  /** Parses the total vendor count from the count label — always its trailing number. */
  async getDisplayedVendorTotal(): Promise<number> {
    const text = await this.getVendorCountLabelText();
    const match = text.match(/(\d+)\s+vendors?$/);
    if (!match) {
      throw new Error(`Could not parse a vendor total out of the count label "${text}".`);
    }
    return Number(match[1]);
  }

  // ----- Row lookup by vendor name -----

  private vendorRowByName(vendorName: string): Locator {
    return this.vendorTableRows.filter({ has: this.page.locator('.font-semibold.text-primary.truncate', { hasText: vendorName }) });
  }

  /** Every cell's text content for a given vendor's row, in column order — used to spot-check for blank/placeholder fields. */
  async getVendorRowCellTexts(vendorName: string): Promise<string[]> {
    const texts = await this.vendorRowByName(vendorName).locator('td').allTextContents();
    return texts.map((text) => text.trim());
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
    await trigger.scrollIntoViewIfNeeded();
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

  /** List-type filter (e.g. Delivery, Cadence, Audience, Contract, Integration): selects an option
   * by its exact visible text in the already-open popover, then waits for the popover's own
   * close transition to finish (it auto-closes on a real selection) so callers reading the
   * filtered table afterward are never racing that animation. */
  async selectVendorFilterOption(value: string): Promise<void> {
    await this.click(this.vendorFilterPopover().getByRole('button', { name: value, exact: true }));
    await expect(this.vendorFilterPopover()).toBeHidden();
  }

  /** Resets a list-type filter back to "Any" — reopens the popover first since selecting a real
   * value auto-closes it. */
  async resetVendorListFilterToAny(label: string): Promise<void> {
    await this.openVendorColumnFilter(label);
    await this.click(this.vendorFilterPopover().getByRole('button', { name: 'Any', exact: true }));
  }

  /** Every real (non-"Any") option currently offered in the already-open list-type filter popover —
   * read live so callers never have to hardcode which values a filter currently has. */
  async getVendorFilterOptionNames(): Promise<string[]> {
    const options = this.vendorFilterPopover().locator('button').filter({ hasNotText: 'Any' });
    const texts = await options.allTextContents();
    return texts.map((text) => text.trim()).filter((text) => text.length > 0);
  }

  /** Contains-type filter (e.g. Brand-Indication, Data Types): fills the "Contains…" input in the
   * already-open popover — this filter type has no "Any" reset option and stays open while typing. */
  async fillVendorContainsFilter(value: string): Promise<void> {
    await this.fill(this.vendorFilterPopover().getByPlaceholder('Contains…'), value);
  }

  /** Clears whatever was typed into a contains-type filter, then closes its popover via the same trigger that opened it. */
  async clearAndCloseVendorContainsFilter(label: string): Promise<void> {
    await this.fill(this.vendorFilterPopover().getByPlaceholder('Contains…'), '');
    await this.click(this.vendorFilterTriggerButton(label));
    await expect(this.vendorFilterPopover()).toBeHidden();
  }

  /** Every currently-rendered row's value in the given column, found dynamically by its header
   * text — used to verify a column filter's result (or just that a column renders data at all). */
  async getColumnValues(headerName: string): Promise<string[]> {
    const headers = await this.getVendorTableColumnHeaders();
    const index = headers.indexOf(headerName);
    if (index === -1) {
      throw new Error(`Column '${headerName}' not found. Available columns: ${headers.join(', ')}`);
    }
    const texts = await this.vendorTableRows.locator(`td:nth-child(${index + 1})`).allTextContents();
    return texts.map((text) => text.trim());
  }

  /** Scrolls the vendor table's own horizontally-scrolling container (a wrapping <div>, not the
   * page) all the way to the right, so trailing columns (Data Types, Integration, Latest
   * Comments) and the row-level Edit action become visible. */
  async scrollVendorTableFullyRight(): Promise<void> {
    await this.page.locator('table').locator('xpath=..').evaluate((el) => {
      el.scrollLeft = el.scrollWidth;
    });
  }

  /** Scrolls the vendor table's own horizontally-scrolling container all the way back to the
   * left, so the leading columns (Vendor, Delivery) are visible again. */
  async scrollVendorTableFullyLeft(): Promise<void> {
    await this.page.locator('table').locator('xpath=..').evaluate((el) => {
      el.scrollLeft = 0;
    });
  }

  /** Verifies a column header (e.g. "Data Types", "Integration", "Latest Comments") is visible —
   * used after scrolling the table horizontally. A plain substring match (not an exact anchor) is
   * used deliberately: the header cell's real text includes a trailing sort-icon glyph (e.g.
   * "Integration⇅"), which an exact `^...$` match would otherwise never satisfy. */
  async assertColumnHeaderVisible(headerName: string): Promise<void> {
    await expect(this.vendorTableHeaderCells.filter({ hasText: headerName })).toBeVisible();
  }

  async assertFirstRowEditButtonVisible(): Promise<void> {
    await expect(this.vendorTableRows.first().locator('button', { hasText: 'Edit' })).toBeVisible();
  }

  /** Verifies every currently-rendered row's Edit button is enabled. */
  async assertEveryRowEditButtonEnabled(): Promise<void> {
    const editButtons = this.vendorTableRows.locator('button', { hasText: 'Edit' });
    const count = await editButtons.count();
    expect(count, 'No Edit buttons found in the vendor table').toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      await expect(editButtons.nth(i)).toBeEnabled();
    }
  }

  // ----- Add Vendor -----

  async assertAddVendorButtonReady(): Promise<void> {
    await expect(this.addVendorButton).toBeVisible();
    await expect(this.addVendorButton).toBeEnabled();
  }

  async openAddVendorModal(): Promise<void> {
    await this.click(this.page.getByRole('button', { name: /Add vendor/i }));
    await expect(this.modal.getByRole('heading', { name: 'Add New Vendor', exact: true })).toBeVisible();
  }

  /** Verifies the Vendor name field (the "Select or create a vendor…" combobox trigger) is visible. */
  async assertVendorNameFieldVisible(): Promise<void> {
    await expect(this.modal.locator('button', { hasText: 'Select or create a vendor…' })).toBeVisible();
  }

  /** Verifies the Vendor POC email field is visible. */
  async assertVendorPocEmailFieldVisible(): Promise<void> {
    await expect(this.modal.locator('input[type="email"]').first()).toBeVisible();
  }

  /** Verifies a checkbox field (e.g. "Active contract signed", "Eligible for target list") is
   * visible in the currently-open Add/Edit Vendor modal, found by its own label text. */
  async assertCheckboxVisible(labelText: string): Promise<void> {
    await expect(this.modal.locator('label', { hasText: labelText }).locator('input[type="checkbox"]')).toBeVisible();
  }

  /** Verifies the modal's footer Cancel and submit buttons (e.g. "Add vendor" or "Save config")
   * are both visible, without clicking either. */
  async assertModalFooterButtonsVisible(submitButtonName: string): Promise<void> {
    await expect(this.modal.locator('button', { hasText: 'Cancel' }).first()).toBeVisible();
    await expect(this.modal.getByRole('button', { name: submitButtonName, exact: true })).toBeVisible();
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
    // The Add Vendor form only re-validates (e.g. enabling "Add vendor") on blur, not on input.
    await input.blur();
  }

  async selectVendorTypeByIndex(index: number): Promise<void> {
    const select = this.modal.locator('select').first();
    await expect(select).toBeVisible();
    await select.selectOption({ index });
  }

  /** The "Vendor type" select's currently chosen option text. */
  async getVendorTypeSelectedLabel(): Promise<string> {
    const text = await this.modal.locator('select').first().locator('option:checked').textContent();
    return (text ?? '').trim();
  }

  /** Every option currently offered by the "Vendor type" native <select> — read live rather than
   * hardcoded, so a new/renamed option never silently falls out of coverage. */
  async getVendorTypeOptionLabels(): Promise<string[]> {
    const texts = await this.modal.locator('select').first().locator('option').allTextContents();
    return texts.map((text) => text.trim()).filter((text) => text.length > 0);
  }

  /** Selects the "Vendor type" native <select> by its visible option label, rather than a fixed index. */
  async selectVendorType(label: string): Promise<void> {
    await this.modal.locator('select').first().selectOption({ label });
  }

  /** Verifies the "Vendor type" native <select> is visible - a structurally distinct field from
   * the other label+button dropdowns on this form. */
  async assertVendorTypeFieldVisible(): Promise<void> {
    await expect(this.modal.locator('select').first()).toBeVisible();
  }

  // ----- Shared Add/Edit Vendor field dropdowns (Integration status, Cadence, DTC/HCP, Delivery
  // method, Brand, Indication) — every one of these fields is a <label> wrapping a <span> title and
  // a dropdown trigger <button>, so they're all driven the same way regardless of current value. -----

  private fieldTriggerButton(labelText: string): Locator {
    return this.modal.locator(`xpath=.//label[.//span[normalize-space()='${labelText}']]//button`).first();
  }

  /** Verifies a labeled field (Integration status, Cadence/Target list cadence, DTC/HCP, Delivery
   * method, Brand, Indication) is visible in the currently-open Add/Edit Vendor modal. */
  async assertFieldVisible(labelText: string): Promise<void> {
    await expect(this.fieldTriggerButton(labelText)).toBeVisible();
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

  /** Selects an option, then waits for the popover's own close transition to finish (selecting a
   * real option auto-closes it) so callers reading the field's new value afterward are never
   * racing that animation. */
  async selectFieldDropdownOption(optionText: string): Promise<void> {
    await this.click(this.page.locator('li[role="option"]', { hasText: optionText }).first());
    await expect(this.page.locator('li[role="option"]')).toHaveCount(0);
  }

  async getFieldButtonText(labelText: string): Promise<string> {
    return ((await this.fieldTriggerButton(labelText).textContent()) ?? '').trim();
  }

  async isFieldButtonEnabled(labelText: string): Promise<boolean> {
    return this.fieldTriggerButton(labelText).isEnabled();
  }

  async cancelVendorForm(): Promise<void> {
    await this.click(this.modal.locator('button', { hasText: 'Cancel' }).first());
    await expect(this.modal).toBeHidden();
  }

  // ----- Edit Vendor -----

  /** Opens Edit for the first table row by position — avoids any ambiguity from duplicate vendor names. */
  async openEditVendorModalForFirstRow(): Promise<void> {
    await this.click(this.vendorTableRows.first().locator('button', { hasText: 'Edit' }));
    await expect(this.modal.locator('button', { hasText: 'Save config' })).toBeVisible();
  }

  /** Opens Edit for a specific vendor, found by name. */
  async openEditVendorModal(vendorName: string): Promise<void> {
    await this.click(this.vendorRowByName(vendorName).locator('button', { hasText: 'Edit' }));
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

  // ----- Data types toggle chips (Add/Edit Vendor) -----

  /** The "Data types" field's own <label> — scopes chip lookups so they can't collide with any
   * other same-named button elsewhere in the modal. */
  private dataTypesFieldContainer(): Locator {
    return this.modal.locator('label', { hasText: 'Data types' }).first();
  }

  /** A "Data types" toggle pill (e.g. "HLD") in the open Add/Edit Vendor modal. These render as
   * toggle buttons, not a dropdown-with-list like the other fields on this form - and, confirmed
   * directly against the app, `getByRole('button', { name })` does not match them at all (returns
   * 0 even for an exact, visible `<button>HLD</button>`), so a plain hasText locator is used instead. */
  private dataTypeChip(name: string): Locator {
    return this.dataTypesFieldContainer().locator('button', { hasText: new RegExp(`^${escapeForRegExp(name)}$`) });
  }

  /** Every "Data types" toggle pill currently offered, read live rather than hardcoded — this set
   * grows over time as new data types get created elsewhere in the app. */
  async getDataTypeChipNames(): Promise<string[]> {
    const texts = await this.dataTypesFieldContainer().locator('button').allTextContents();
    return texts.map((text) => text.trim()).filter((text) => text.length > 0);
  }

  async isDataTypeChipSelected(name: string): Promise<boolean> {
    return (await this.dataTypeChip(name).getAttribute('aria-pressed')) === 'true';
  }

  async toggleDataTypeChip(name: string): Promise<void> {
    await this.click(this.dataTypeChip(name));
  }

  // ----- Contracted feeds: Brand -> Indication (Edit Vendor) -----

  private contractedFeedsBrandTrigger(): Locator {
    return this.modal.locator('label', { hasText: 'Contracted feeds' }).locator('div.relative').first().locator('button');
  }

  async openContractedFeedsBrandDropdown(): Promise<void> {
    await this.click(this.contractedFeedsBrandTrigger());
    await expect(this.page.locator('li[role="option"]').first()).toBeVisible();
  }

  /** Selects an option, then waits for the popover's own close transition to finish, same
   * reasoning as {@link selectFieldDropdownOption}. */
  async selectContractedFeedsBrand(name: string): Promise<void> {
    await this.click(this.page.locator('li[role="option"]', { hasText: name }).first());
    await expect(this.page.locator('li[role="option"]')).toHaveCount(0);
  }

  async getContractedFeedsBrandButtonText(): Promise<string> {
    return ((await this.contractedFeedsBrandTrigger().textContent()) ?? '').trim();
  }

  // ----- Vendor POC emails (Edit Vendor) -----

  private vendorPocEmailsField(): Locator {
    return this.modal.locator(`xpath=.//label[.//span[normalize-space()='Vendor POC emails']]`);
  }

  async getVendorPocEmails(): Promise<string[]> {
    const removeButtons = this.vendorPocEmailsField().locator('button[aria-label^="Remove "]');
    const labels = await removeButtons.evaluateAll((btns) =>
      btns.map((b) => (b.getAttribute('aria-label') ?? '').replace(/^Remove /, '')),
    );
    return labels.filter((label) => label.length > 0);
  }

  // ----- Global search highlight -----

  async highlightVendorSearchInput(): Promise<void> {
    await this.highlight(this.vendorSearchInput);
  }

  async clearVendorSearchInputHighlight(): Promise<void> {
    await this.clearHighlight(this.vendorSearchInput);
  }
}
