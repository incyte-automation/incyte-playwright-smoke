import { expect, type Locator, type Page } from '@playwright/test';
import { BasePage } from './base.page';

// The RFP submissions fetch behind this table settles well after the page's other initial
// requests - observed up to ~100s after navigating here - so this needs a generous ceiling.
const WAIT_TIMEOUT = 120_000;

// How long to pause after opening a dropdown - so its options are clearly visible for a moment -
// before selecting one, purely so a headed run is easy to watch. Not a wait for any app state.
const DROPDOWN_OPEN_PAUSE_MS = 600;

// How long to pause after selecting each dropdown option, purely so a headed run is easy to
// watch one option change at a time - not a wait for any app state.
const DROPDOWN_OPTION_PAUSE_MS = 800;

// Dependent fields revealed by earlier dropdown selections can take a few seconds to finish
// rendering - waited out before clicking "Add Another Sub-Tactic" so that click doesn't race
// content still settling into place.
const DEPENDENT_FIELDS_SETTLE_MS = 3_000;

/** Column headers expected on the Vendor Onboarding table, in on-screen order. */
export const EXPECTED_COLUMNS = ['ID', 'Submitted By', 'Date', 'Brand', 'Vendor', 'Cost'];

/**
 * Generates a valid, unique value for a form field based on its input `type` - not any one
 * field's business meaning - so this works for whatever fields the form currently renders.
 */
function generateValueForField(field: { type: string; name: string }): string {
  const unique = Date.now();
  switch (field.type) {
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
      return `QA Automation ${field.name} ${unique}`;
  }
}

/** A dropdown's verified options, and any dependent field names each option revealed (empty if none). */
export interface SelectVerificationResult {
  options: string[];
  dependentFieldsByOption: Record<string, string[]>;
}

/** Result of walking the form field-by-field in on-screen order. */
export interface FormValidationResult {
  /** Every field name processed so far (fillable fields and dropdowns) - pass back in as `skipNames` for a later section so it isn't redone. */
  processedNames: Set<string>;
  filledFieldNames: string[];
  dropdownResults: Record<string, SelectVerificationResult>;
}

/**
 * Locators and flows for the Vendor Onboarding Form page: navigating to it via the sidebar,
 * waiting for its table to finish loading, verifying it renders real vendor data, and driving
 * the "New RFP" form.
 */
export class VendorOnboardingFormPage extends BasePage {
  private readonly navLink: Locator;
  private readonly pageHeading: Locator;
  private readonly table: Locator;
  private readonly tableRows: Locator;
  private readonly submissionLinks: Locator;
  private readonly noDataMessage: Locator;

  private readonly newRfpButton: Locator;
  private readonly newRfpHeading: Locator;
  private readonly submitRfpButton: Locator;
  private readonly cancelFormButton: Locator;
  private readonly subTacticOneHeading: Locator;
  private readonly addAnotherSubTacticButton: Locator;

  constructor(page: Page) {
    super(page);
    this.navLink = page.getByRole('link', { name: 'Vendor Onboarding Form', exact: true });
    this.pageHeading = page.getByRole('heading', { name: 'Vendor Onboarding Form', exact: true });
    this.table = page.locator('table').first();
    this.tableRows = this.table.locator('tbody tr');
    // Each real row's first cell is a "View submission" link button - present only once actual
    // RFP data has rendered, unlike skeleton rows which are plain shimmering <div>s with no
    // button at all. Used as positive proof of real data, rather than just the shimmer's absence.
    this.submissionLinks = this.tableRows.locator('button[title="View submission"]');
    // Scoped to the table itself so an unrelated "no data" string elsewhere on the page can't
    // false-positive this check. The app renders this same empty state (with this exact wording)
    // both when there's genuinely no data and when a filter narrows the table to zero rows.
    this.noDataMessage = this.table.getByText(/no submissions match your filters/i);

    // The "New RFP" form is its own page (/vendor-onboarding/new), not a modal.
    this.newRfpButton = page.getByRole('button', { name: 'New RFP' });
    this.newRfpHeading = page.getByRole('heading', { name: 'New RFP', exact: true });
    this.submitRfpButton = page.getByRole('button', { name: 'Submit RFP', exact: true });
    this.cancelFormButton = page.getByRole('button', { name: 'Cancel', exact: true });
    this.subTacticOneHeading = page.getByRole('heading', { name: 'Sub-Tactic 1', exact: true });
    this.addAnotherSubTacticButton = page.getByRole('button', { name: 'Add Another Sub-Tactic', exact: true });
  }

  /**
   * Navigates to the Vendor Onboarding Form page via the sidebar nav link, and waits until the
   * page has genuinely finished loading - heading visible AND the table settled on real
   * submission data (or a confirmed empty state) - not just the heading. The table's data fetch
   * lags well behind the rest of the page (see {@link waitForTableLoaded}), so returning right
   * after the heading appears would leave callers free to screenshot a still-shimmering skeleton
   * table instead of the real page.
   */
  async goto(): Promise<void> {
    await this.click(this.navLink);
    await expect(this.pageHeading, 'Vendor Onboarding Form page did not load.').toBeVisible({ timeout: WAIT_TIMEOUT });
    await this.waitForTableLoaded();
  }

  /**
   * Waits until the page and its table have fully settled with real data (or a confirmed empty
   * state) - not just until the table element itself is present.
   *
   * This table's data fetch is slow and doesn't complete alongside the rest of the page - it
   * stays on shimmering skeleton placeholder rows well after everything else has loaded. Waiting
   * for an actual submission row or the app's own "no data" message (rather than just "the
   * shimmer disappeared") avoids treating a brief unmount/remount blip during that fetch as done.
   */
  async waitForTableLoaded(): Promise<void> {
    await expect(this.table, 'Vendor Onboarding table did not render.').toBeVisible({ timeout: WAIT_TIMEOUT });

    await expect
      .poll(
        async () => {
          const hasData = await this.submissionLinks.first().isVisible().catch(() => false);
          const noData = await this.noDataMessage.isVisible().catch(() => false);
          return hasData || noData;
        },
        {
          timeout: WAIT_TIMEOUT,
          message: 'Vendor Onboarding table never finished loading (no submission rows and no "no results" message appeared).',
        },
      )
      .toBe(true);

    let lastCount = -1;
    await expect
      .poll(
        async () => {
          const count = await this.tableRows.count();
          const stable = count === lastCount;
          lastCount = count;
          return stable;
        },
        { timeout: WAIT_TIMEOUT },
      )
      .toBe(true);
  }

  async isTableVisible(): Promise<boolean> {
    return this.table.isVisible();
  }

  async getTableRowCount(): Promise<number> {
    return this.tableRows.count();
  }

  /**
   * Column header labels in on-screen order, read from each header's label `<span>` (the first
   * span inside its sort button) rather than the header cell's full text - that full text also
   * picks up the trailing sort-arrow glyph ("ID⇅") and would never cleanly equal "ID". The header
   * row renders as soon as the table shell mounts, independent of the (slow) RFP data fetch, so
   * this doesn't need {@link waitForTableLoaded}.
   */
  async getColumnHeaders(): Promise<string[]> {
    await expect(this.table, 'Vendor Onboarding table did not render.').toBeVisible({ timeout: WAIT_TIMEOUT });
    return this.table.locator('thead th').evaluateAll((headers) =>
      headers
        .map((header) => (header.querySelector('button span')?.textContent ?? header.textContent ?? '').trim())
        .filter((text) => text.length > 0),
    );
  }

  /**
   * Fails with a clear message if the table isn't displayed, has no real submission rows (still
   * showing skeletons or genuinely empty), shows the app's own "no results" message, or simply
   * has zero rows.
   */
  async assertTableHasData(): Promise<void> {
    await expect(this.table, 'Vendor Onboarding table is not displayed.').toBeVisible({ timeout: WAIT_TIMEOUT });

    const noDataVisible = await this.noDataMessage.isVisible().catch(() => false);
    expect(noDataVisible, '"No submissions match your filters" is displayed - Vendor Onboarding table has no data.').toBe(false);

    await expect(
      this.submissionLinks.first(),
      'Vendor Onboarding table has no real submission rows (still showing skeleton placeholders or empty).',
    ).toBeVisible({ timeout: WAIT_TIMEOUT });

    const rowCount = await this.getTableRowCount();
    expect(rowCount, 'Vendor Onboarding table has no rows.').toBeGreaterThan(0);
  }

  // ----- New RFP form -----

  /** Opens the "New RFP" form via its button and waits for the form's own page to render. */
  async openNewRfpForm(): Promise<void> {
    await expect(this.newRfpButton, '"New RFP" button is not visible.').toBeVisible();
    await this.click(this.newRfpButton);
    await expect(this.newRfpHeading, 'New RFP form did not open.').toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  /** The form's own final action button - asserted visible/enabled as proof the form fully rendered, but never clicked, since the RFP must not be saved. */
  async assertSubmitButtonPresent(): Promise<void> {
    await expect(this.submitRfpButton, '"Submit RFP" button is not visible.').toBeVisible();
    await expect(this.submitRfpButton, '"Submit RFP" button is not enabled.').toBeEnabled();
  }

  /** The form renders its first sub-tactic section ("Sub-Tactic 1") by default - verified present without ever clicking "Add Another Sub-Tactic", which would create a second section. */
  async assertSubTacticOnePresent(): Promise<void> {
    await expect(this.subTacticOneHeading, '"Sub-Tactic 1" section is not present on the New RFP form.').toBeVisible({ timeout: WAIT_TIMEOUT });
  }

  /** Every fillable (non-hidden) input/textarea currently rendered on the form, with enough metadata to generate a valid value per field. */
  private async getFillableFieldMetadata(): Promise<Array<{ type: string; name: string }>> {
    return this.page.locator('main input, main textarea').evaluateAll((elements) =>
      elements
        .map((element) => ({
          type: (element as HTMLInputElement).type || 'textarea',
          name: element.getAttribute('name') ?? '',
        }))
        .filter((field) => field.name.length > 0 && field.type !== 'hidden'),
    );
  }

  /** Every `<select>` currently rendered on the form, by its `name`. */
  private async getSelectFieldNames(): Promise<string[]> {
    const names = await this.page.locator('main select').evaluateAll((elements) => elements.map((element) => element.getAttribute('name') ?? ''));
    return names.filter((name) => name.length > 0);
  }

  /**
   * Every fillable input/textarea/select currently rendered on the form, tagged by kind, in the
   * exact order they appear on screen - a single combined selector so a `<select>` sitting
   * between two text fields still comes back in its real document position, not grouped by tag.
   */
  private async getOrderedFieldMetadata(): Promise<Array<{ tag: 'select' | 'field'; type: string; name: string }>> {
    return this.page.locator('main input, main textarea, main select').evaluateAll((elements) =>
      elements
        .map((element) => {
          const tagName = element.tagName.toLowerCase();
          return {
            tag: (tagName === 'select' ? 'select' : 'field') as 'select' | 'field',
            type: (element as HTMLInputElement).type || tagName,
            name: element.getAttribute('name') ?? '',
          };
        })
        .filter((field) => field.name.length > 0 && field.type !== 'hidden'),
    );
  }

  /** Validates one field: visible, enabled, and accepts a dynamically generated value (or an in-memory file). `context` is only used to make the failure message specific - e.g. the field's position in the form, or which dropdown/option revealed it. */
  private async validateField(field: { type: string; name: string }, context: string): Promise<void> {
    const locator = this.page.locator(`[name="${field.name}"]`);
    await expect(locator, `Field '${field.name}' (${context}) is not visible.`).toBeVisible();
    await expect(locator, `Field '${field.name}' (${context}) is not enabled.`).toBeEnabled();

    if (field.type === 'file') {
      const fileName = `${field.name}.txt`;
      await locator.setInputFiles({ name: fileName, mimeType: 'text/plain', buffer: Buffer.from(`QA automation upload for ${field.name}`) });
      const acceptedFileName = await locator.evaluate((element) => (element as HTMLInputElement).files?.[0]?.name ?? '');
      expect(acceptedFileName, `File field '${field.name}' (${context}) did not accept the uploaded file.`).toBe(fileName);
    } else {
      const value = generateValueForField(field);
      await this.fill(locator, value);
      const actualValue = await locator.inputValue();
      expect(
        actualValue.length > 0,
        `Field '${field.name}' (${context}) did not accept the entered value (entered '${value}', read back '${actualValue}').`,
      ).toBe(true);
    }
  }

  /**
   * Fully validates one `<select>`: waits for its real options to finish loading (some, like
   * Brand, populate asynchronously), fetches every option except leading "Select…"/"Loading…"
   * placeholders, and selects each one in turn, verifying it actually becomes selected. After
   * each selection, diffs the form's fillable fields/dropdowns against a snapshot taken just
   * before, and validates any text-like field that newly appeared as a result of that specific
   * option - any newly-appeared dropdown is left for the caller's own field-by-field walk to
   * reach in its turn, but is still attributed here so the report shows what revealed it. Settles
   * back on the first real option afterward, so a dependent this dropdown reveals stays visible
   * for whatever comes next in form order. Fails with the dropdown's own name if any of this
   * doesn't hold.
   */
  private async validateOneSelect(
    name: string,
    onDropdownOpen?: (name: string, option: string) => Promise<void>,
  ): Promise<SelectVerificationResult & { filledDependentFieldNames: string[] }> {
    const select = this.page.locator(`select[name="${name}"]`);
    await expect(select, `Dropdown '${name}' is not visible.`).toBeVisible();
    await expect(select, `Dropdown '${name}' is not enabled.`).toBeEnabled();

    const readOptionTexts = () =>
      select.evaluate((element) => Array.from((element as HTMLSelectElement).options).map((option) => option.textContent?.trim() ?? ''));
    const isRealOption = (text: string) => text.length > 0 && !/^(select|loading)/i.test(text);

    await expect
      .poll(async () => (await readOptionTexts()).some(isRealOption), {
        timeout: WAIT_TIMEOUT,
        message: `Dropdown '${name}' never finished loading its options.`,
      })
      .toBe(true);

    const realOptions = (await readOptionTexts()).filter(isRealOption);
    expect(realOptions.length, `Dropdown '${name}' has no selectable options besides its placeholder.`).toBeGreaterThan(0);

    const dependentFieldsByOption: Record<string, string[]> = {};
    const filledDependentFieldNames: string[] = [];

    for (const option of realOptions) {
      const fieldNamesBefore = new Set((await this.getFillableFieldMetadata()).map((field) => field.name));
      const selectNamesBefore = new Set(await this.getSelectFieldNames());

      // Opens the dropdown and pauses before picking a value, so its options are clearly visible
      // for a moment first - rather than jumping straight to the new value with nothing to watch.
      await this.click(select);
      await this.page.waitForTimeout(DROPDOWN_OPEN_PAUSE_MS);

      // Lets a caller capture evidence (e.g. a report screenshot) of the dropdown open with its
      // options visible, right before the option below is selected and the dropdown closes.
      if (onDropdownOpen) {
        await onDropdownOpen(name, option);
      }

      await select.selectOption({ label: option });
      const selectedText = await select.evaluate((element) => (element as HTMLSelectElement).selectedOptions[0]?.textContent?.trim() ?? '');
      expect(selectedText, `Dropdown '${name}' did not select option '${option}' (selected '${selectedText}' instead).`).toBe(option);

      // A conditionally-revealed field/dropdown isn't always mounted the instant the change
      // event fires - give React a brief moment to re-render before diffing, so a dependent
      // isn't missed just because this ran a tick too early.
      await this.page.waitForTimeout(300);

      // Validate any text-like field that only appeared as a result of this specific option.
      const fieldsAfter = await this.getFillableFieldMetadata();
      const newFields = fieldsAfter.filter((field) => !fieldNamesBefore.has(field.name));
      for (const field of newFields) {
        await this.validateField(field, `dependent of '${name}' = '${option}'`);
      }
      filledDependentFieldNames.push(...newFields.map((field) => field.name));

      // Newly-revealed dropdowns are left for the field-by-field walk to reach in turn, but still
      // attributed here so the report shows what revealed them.
      const newSelectNames = (await this.getSelectFieldNames()).filter((selectName) => !selectNamesBefore.has(selectName));

      dependentFieldsByOption[option] = [...newFields.map((field) => field.name), ...newSelectNames];

      // Deliberate pause (not a wait for app state) so each option change - and any dependent
      // field it reveals - is visible when this runs headed.
      await this.page.waitForTimeout(DROPDOWN_OPTION_PAUSE_MS);
    }
    // Some dropdowns conditionally reveal other fields/dropdowns depending on which option is
    // selected (e.g. an "Available? Yes/No" select showing extra fields only for "Yes") -
    // settling back on the first real option after cycling through all of them keeps this generic
    // (no knowledge of which field depends on which) while avoiding ending on a value that would
    // hide a dependent before the field-by-field walk gets a chance to reach it.
    await select.selectOption({ label: realOptions[0] });

    return { options: realOptions, dependentFieldsByOption, filledDependentFieldNames };
  }

  /**
   * Walks the form field-by-field in on-screen order - not "fill everything, then check every
   * dropdown afterward". Each control is handled the moment it's reached: a text-like field is
   * filled and verified on the spot; a dropdown has every one of its options selected and
   * verified (via {@link validateOneSelect}), including any dependent field/dropdown a specific
   * option reveals. Because the field list is re-read fresh before each step, a field that only
   * appears after an earlier dropdown's selection is picked up in its real position, not missed.
   *
   * `skipNames` lets a later call - e.g. after "Add Another Sub-Tactic" adds a new section - pick
   * up only the fields that weren't already processed, instead of redoing the whole form. Pass
   * the previous call's `processedNames` back in for that.
   */
  async validateFormFieldsInOrder(
    skipNames: Set<string> = new Set(),
    onDropdownOpen?: (name: string, option: string) => Promise<void>,
  ): Promise<FormValidationResult> {
    const processedNames = new Set(skipNames);
    const filledFieldNames: string[] = [];
    const dropdownResults: Record<string, SelectVerificationResult> = {};

    // Safety cap against an infinite loop if something keeps producing fields that never settle -
    // far more than any real form here would ever have.
    for (let step = 0; step < 300; step++) {
      const ordered = await this.getOrderedFieldMetadata();
      const next = ordered.find((field) => !processedNames.has(field.name));
      if (!next) break;

      if (next.tag === 'select') {
        const result = await this.validateOneSelect(next.name, onDropdownOpen);
        dropdownResults[next.name] = { options: result.options, dependentFieldsByOption: result.dependentFieldsByOption };
        processedNames.add(next.name);
        // Dependent text fields validateOneSelect already filled shouldn't be redone when the
        // walk later reaches their position in form order.
        result.filledDependentFieldNames.forEach((depName) => processedNames.add(depName));
      } else {
        await this.validateField(next, 'encountered in form order');
        filledFieldNames.push(next.name);
        processedNames.add(next.name);
      }
    }

    return { processedNames, filledFieldNames, dropdownResults };
  }

  /**
   * Waits out {@link DEPENDENT_FIELDS_SETTLE_MS} for any dependent fields to finish rendering,
   * then clicks "Add Another Sub-Tactic" once and verifies a new "Sub-Tactic N" section actually
   * appeared - N computed from how many such sections already exist, so this isn't hardcoded to
   * "Sub-Tactic 2" and works correctly regardless of how many sections are already on the form.
   */
  async addAnotherSubTactic(): Promise<string> {
    await this.page.waitForTimeout(DEPENDENT_FIELDS_SETTLE_MS);

    const subTacticHeadingPattern = /^Sub-Tactic \d+$/;
    const headingsBefore = (await this.page.locator('main h2, main h3, main h4').allTextContents()).map((heading) => heading.trim());
    const countBefore = headingsBefore.filter((heading) => subTacticHeadingPattern.test(heading)).length;
    const expectedHeading = `Sub-Tactic ${countBefore + 1}`;

    await expect(this.addAnotherSubTacticButton, '"Add Another Sub-Tactic" button is not visible.').toBeVisible();
    await expect(this.addAnotherSubTacticButton, '"Add Another Sub-Tactic" button is not enabled.').toBeEnabled();
    await this.click(this.addAnotherSubTacticButton);

    await expect(
      this.page.getByRole('heading', { name: expectedHeading, exact: true }),
      `Clicking "Add Another Sub-Tactic" did not add a new '${expectedHeading}' section.`,
    ).toBeVisible({ timeout: WAIT_TIMEOUT });

    return expectedHeading;
  }

  /** Clicks Cancel and verifies the form actually closes, returning to the Vendor Onboarding Form list. */
  async cancelNewRfpForm(): Promise<void> {
    await expect(this.cancelFormButton, 'Cancel button is not visible.').toBeVisible();
    await this.click(this.cancelFormButton);
    await expect(this.pageHeading, 'Cancelling the New RFP form did not return to the Vendor Onboarding Form page.').toBeVisible({
      timeout: WAIT_TIMEOUT,
    });
  }
}
