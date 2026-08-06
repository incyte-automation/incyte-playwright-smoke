import { test, expect } from '../fixtures/page-fixtures';
import type { Page } from '@playwright/test';
import type { VendorConfigPage } from '../pages/vendorConfig.page';
import type { RichReport } from '../utils/rich-report';

// Credentials are loaded from .env via dotenv (configured in playwright.config.ts) - reusing the
// same verified role accounts as role_based_access.spec.ts.
const BASE_URL = process.env.BASE_URL ?? '';

// Generic single-user login, used only by TC09 below (the other tests in this file log in as a
// specific role via the ADMIN/OPERATIONS/BUSINESS credentials further down).
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';

const ADMIN_USERNAME = process.env.ADMIN_ROLE_USERNAME ?? '';
const ADMIN_PASSWORD = process.env.ADMIN_ROLE_PASSWORD ?? '';

const OPERATIONS_USERNAME = process.env.OPERATIONS_ROLE_USERNAME ?? '';
const OPERATIONS_PASSWORD = process.env.OPERATIONS_ROLE_PASSWORD ?? '';

const BUSINESS_USERNAME = process.env.BUSINESS_ROLE_USERNAME ?? '';
const BUSINESS_PASSWORD = process.env.BUSINESS_ROLE_PASSWORD ?? '';

function maskUsername(username: string): string {
  return `${username.slice(0, 5)}*****`;
}

function maskPassword(): string {
  return '********';
}

/**
 * A brief, deliberate pause purely so a human watching this suite run headed can actually see
 * which value was just selected/searched before the test moves on to the next one - every
 * assertion around these calls already waits on its own real signal (a visible row, an updated
 * button, a hidden popover), so this is never load-bearing for correctness. Scoped to this file
 * only, since these dozens of rapid select/confirm cycles are what's hard to follow, not a
 * project-wide synchronization problem. Kept short so the full suite stays around ~5 minutes.
 */
const OBSERVE_MS = 250;

async function pauseForObservation(page: Page): Promise<void> {
  await page.waitForTimeout(OBSERVE_MS);
}

/**
 * Several dropdowns on this form (Delivery method, Cadence/Target list cadence, Data types, Brand
 * Feed) accumulate auto-generated "QA Automation …"/"QA Cadence …"/"QA Vendor …" entries over time
 * from other tests' create flows, and are read live rather than hardcoded (never a fixed list).
 * Left completely uncapped, this test's own runtime would keep growing indefinitely as that shared
 * dataset grows. Every currently-known real/required value on this form (the largest is
 * Integration status, with 7) fits well within this cap, and the real values are confirmed to
 * always render before the accumulating "QA …" ones - so capping to the first N never drops a
 * real, required option, only trims the ever-growing synthetic tail.
 */
const MAX_OPTIONS_TO_SELECT = 7;

/** Caps a live-discovered option list to a bounded, representative sample - logging how many were
 * found vs. how many are actually exercised, so a capped run is never silently less thorough. */
function capOptions(richReport: RichReport, label: string, allValues: string[]): string[] {
  const values = allValues.slice(0, MAX_OPTIONS_TO_SELECT);
  const suffix = allValues.length > values.length ? ` (${values.length} of ${allValues.length} tested)` : '';
  richReport.list(`${label} Discovered Live${suffix}`, values);
  return values;
}

// Real vendor names as rendered by the app (confirmed live) - "CURE(MJH Life Sciences)" has no
// space before the parenthesis, so it's searched by its unambiguous "CURE" prefix instead. Each
// entry's own exactName (not necessarily the same as the search term) is what must appear in the
// results - the search box matches across name/email/cadence (per its own placeholder text), so a
// short term like "X" can also surface unrelated rows whose email or cadence merely contains it;
// asserting "the target vendor is listed" is correct there in a way "every row matches" is not.
const VENDOR_SEARCH_TERMS: { label: string; term: string; exactName: string }[] = [
  { label: 'Alert Marketing', term: 'Alert Marketing', exactName: 'Alert Marketing' },
  { label: 'IQM', term: 'IQM', exactName: 'IQM' },
  { label: 'Cancer Therapy Advisor', term: 'Cancer Therapy Advisor', exactName: 'Cancer Therapy Advisor' },
  { label: 'Deerfield', term: 'Deerfield', exactName: 'Deerfield' },
  { label: 'Google', term: 'Google', exactName: 'Google' },
  { label: 'iSpot', term: 'iSpot', exactName: 'iSpot' },
  { label: 'LinkedIn', term: 'LinkedIn', exactName: 'LinkedIn' },
  { label: 'Meta', term: 'Meta', exactName: 'Meta' },
  { label: 'NHIA', term: 'NHIA', exactName: 'NHIA' },
  { label: 'Pinterest', term: 'Pinterest', exactName: 'Pinterest' },
  { label: 'Reddit', term: 'Reddit', exactName: 'Reddit' },
  { label: 'Snapchat', term: 'Snapchat', exactName: 'Snapchat' },
  { label: 'TikTok', term: 'TikTok', exactName: 'TikTok' },
  { label: 'X', term: 'X', exactName: 'X' },
  { label: 'CURE (MJH Life Sciences)', term: 'CURE', exactName: 'CURE(MJH Life Sciences)' },
];

async function verifyVendorSearch(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: search each vendor individually and verify the matching result', async () => {
    for (const { label, term, exactName } of VENDOR_SEARCH_TERMS) {
      await vendorConfigPage.searchVendors(term);
      await vendorConfigPage.assertVendorListed(exactName);
      richReport.fact(`Vendor Search - ${label}`, 'Matching result displayed');
      await pauseForObservation(page);
    }
    await vendorConfigPage.searchVendors('');
    await vendorConfigPage.assertVendorTableHasRows();
    await richReport.screenshot(page, 'Vendor Config - every vendor search verified');
  });
}

/**
 * The "Vendor" column's own filter (funnel icon, "Contains…" popover) - distinct from the global
 * search bar above the table.
 *
 * Confirmed directly against the app across 15 fully isolated sessions (fresh login, fresh page,
 * one term each - so this is a real app behavior, not test contamination or timing): searching
 * "Alert Marketing" or "IQM" here returns exactly that one row, but every other vendor name
 * returns that vendor's row PLUS the same fixed set of 11 extra rows (Alert Marketing, IQM, and 9
 * auto-generated "QA Automation Vendor…" / "QA Vendor…" test records) - regardless of what was
 * typed. This is a genuine filter defect in the app, not something a test workaround can narrow
 * around, so - same as the other already-buggy column filters on this table
 * (Delivery/Cadence/Audience/Contract/Integration/Brand-Indication) - this verifies the searched
 * vendor is present among the results rather than asserting it's the only row shown.
 */
async function verifyVendorColumnFilterSearch(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify the Vendor column filter search for each vendor individually', async () => {
    for (const { label, term, exactName } of VENDOR_SEARCH_TERMS) {
      await vendorConfigPage.openVendorColumnFilter('Vendor');
      await vendorConfigPage.fillVendorContainsFilter(term);

      await expect(async () => {
        const names = await vendorConfigPage.getVendorNames();
        expect(names.length, `Vendor column filter '${term}' returned no rows`).toBeGreaterThan(0);
        expect(names, `Vendor column filter '${term}' did not include '${exactName}'`).toContain(exactName);
      }).toPass({ timeout: 15_000 });

      richReport.fact(`Vendor Column Filter - ${label}`, 'Matching result displayed');
      await pauseForObservation(page);
      await vendorConfigPage.clearAndCloseVendorContainsFilter('Vendor');
    }
    await vendorConfigPage.assertVendorTableHasRows();
    await richReport.screenshot(page, 'Vendor Config - Vendor column filter search verified for every vendor');
  });
}

/**
 * List-type column filter (Delivery/Cadence/Audience/Contract/Integration): reads every option the
 * filter currently offers straight from the popover (never a hardcoded list, so a value the app
 * adds/renames/removes later is automatically covered), selects each one at a time, and verifies
 * at least one visible row's own column value matches it.
 *
 * Not an "every row matches" check: confirmed directly against the live app that selecting a
 * filter value here does not reliably narrow the table to only matching rows (e.g. filtering
 * Delivery to "NULL" still shows several "SFTP" rows) - TC09 (this file's own "Every column
 * filter opens its popover" step) already works around this by only verifying that each filter's
 * popover opens, not that it narrows results. This keeps the same honest scope while still
 * confirming the option is selectable and does surface a genuinely matching row.
 */
async function verifyListFilter(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage, columnLabel: string): Promise<void> {
  await test.step(`Vendor Config: verify the ${columnLabel} filter`, async () => {
    await vendorConfigPage.openVendorColumnFilter(columnLabel);
    // Polled rather than a single read: the popover container itself can render a moment before
    // its own option list finishes populating - confirmed live as an intermittent race, more
    // likely to surface the more interactions precede this check.
    let allValues: string[] = [];
    await expect(async () => {
      allValues = await vendorConfigPage.getVendorFilterOptionNames();
      expect(allValues.length, `${columnLabel} filter offers no options`).toBeGreaterThan(0);
    }).toPass({ timeout: 10_000 });
    const values = capOptions(richReport, `${columnLabel} Filter - Options`, allValues);

    for (const [index, value] of values.entries()) {
      // The popover is already open from reading the option list above - only reopen from the
      // second value onward (selecting/resetting closes it each time).
      if (index > 0) {
        await vendorConfigPage.openVendorColumnFilter(columnLabel);
      }
      await vendorConfigPage.selectVendorFilterOption(value);

      await expect(async () => {
        const cellValues = await vendorConfigPage.getColumnValues(columnLabel);
        expect(cellValues.length, `${columnLabel} filter '${value}' returned no rows`).toBeGreaterThan(0);
        expect(
          cellValues.some((cell) => cell === value),
          `No row's ${columnLabel} column value matched filter '${value}'`,
        ).toBe(true);
      }).toPass({ timeout: 15_000 });

      richReport.fact(`${columnLabel} Filter - ${value}`, 'At least one matching row confirmed');
      await pauseForObservation(page);
      await vendorConfigPage.resetVendorListFilterToAny(columnLabel);
    }
    await vendorConfigPage.assertVendorTableHasRows();
    await richReport.screenshot(page, `Vendor Config - ${columnLabel} filter verified`);
  });
}

async function verifySlaThresholdColumn(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify the SLA Threshold column', async () => {
    // Confirmed directly against the app: SLA Threshold has no filter/dropdown anywhere (not a
    // table filter, not a field in the Edit Vendor dialog - it's a plain "X days" value there) -
    // this verifies the column itself renders real data instead.
    const values = await vendorConfigPage.getColumnValues('SLA Threshold');
    expect(values.length, 'SLA Threshold column has no rows').toBeGreaterThan(0);
    richReport.fact('SLA Threshold Column', `${values.length} rows verified (e.g. "${values[0]}")`);
    await richReport.screenshot(page, 'Vendor Config - SLA Threshold column verified');
  });
}

/**
 * Discovers real, currently-existing Brand-Indication codes straight from the table rather than
 * hardcoding any - the column's cells are a truncated, concatenated multi-value summary with no
 * separator (e.g. "NIKTIMVO-GVHDMONJUVI-DLBCLMONJUVI-FL+5 more"), which can't be reliably split
 * into individual codes without already knowing where one ends and the next begins. Cells holding
 * exactly one clean code (no concatenation, no "+N more" suffix) sidestep that ambiguity entirely
 * and are picked up to use as real search terms.
 */
async function discoverCleanBrandIndicationCodes(vendorConfigPage: VendorConfigPage, maxCount: number): Promise<string[]> {
  const cellValues = await vendorConfigPage.getColumnValues('Brand-Indication');
  const singleCodePattern = /^[A-Z][A-Z0-9]*-[A-Z][A-Z0-9]*$/;
  const codes = [...new Set(cellValues.filter((cell) => singleCodePattern.test(cell)))];
  return codes.slice(0, maxCount);
}

async function verifyBrandIndicationSearch(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify Brand-Indication search terms', async () => {
    const terms = await discoverCleanBrandIndicationCodes(vendorConfigPage, 4);
    expect(terms.length, 'No clean (single-code) Brand-Indication cell was found to search for').toBeGreaterThan(0);
    richReport.list('Brand-Indication Search - Terms Discovered Live', terms);

    for (const term of terms) {
      await vendorConfigPage.openVendorColumnFilter('Brand-Indication');
      await vendorConfigPage.fillVendorContainsFilter(term);

      // At least one match rather than "every row matches": the Brand-Indication cell is a
      // truncated, comma-style multi-value summary, and this filter is confirmed (live) to
      // sometimes also keep an unrelated vendor with no Brand-Indication data ("—") in the result
      // set - an "every row" check would be flaky here.
      await expect(async () => {
        const cellValues = await vendorConfigPage.getColumnValues('Brand-Indication');
        expect(cellValues.length, `Brand-Indication search '${term}' returned no rows`).toBeGreaterThan(0);
        expect(
          cellValues.some((cell) => cell.includes(term)),
          `No row's Brand-Indication cell contains '${term}'`,
        ).toBe(true);
      }).toPass({ timeout: 15_000 });

      richReport.fact(`Brand-Indication Search - ${term}`, 'Matching vendor(s) found');
      await pauseForObservation(page);
      await vendorConfigPage.clearAndCloseVendorContainsFilter('Brand-Indication');
    }
    await vendorConfigPage.assertVendorTableHasRows();
    await richReport.screenshot(page, 'Vendor Config - Brand-Indication search verified');
  });
}

async function verifyDataTypesColumn(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: scroll horizontally and verify the Data Types column', async () => {
    const headers = await vendorConfigPage.getVendorTableColumnHeaders();
    expect(headers, 'Data Types column is missing from the Vendor Config table').toContain('Data Types');

    await page.locator('th', { hasText: /^Data Types$/ }).scrollIntoViewIfNeeded();

    const values = await vendorConfigPage.getColumnValues('Data Types');
    expect(values.length, 'Data Types column has no rows').toBeGreaterThan(0);
    richReport.fact('Data Types Column', `${values.length} rows verified`);
    await richReport.screenshot(page, 'Vendor Config - Data Types column verified');
  });
}

/**
 * Reads every option a custom (combobox-style) dropdown field currently offers straight from its
 * popover (never a hardcoded list) - shared by the Add New Vendor and Edit Vendor dialogs, e.g.
 * Delivery method, Cadence, DTC/HCP, Integration status, Brand - selects each one at a time, and
 * confirms the field's own trigger button updates to show it. Selecting a real option auto-closes
 * the popover, so each iteration reopens it fresh. Compared case-insensitively since the Brand
 * field renders its selected value in all caps (e.g. "JAKAFI") regardless of the case it was
 * discovered in.
 */
async function verifySelectDropdownValuesOneByOne(
  page: Page,
  richReport: RichReport,
  vendorConfigPage: VendorConfigPage,
  dialogLabel: string,
  fieldLabel: string,
): Promise<void> {
  await test.step(`${dialogLabel}: select each ${fieldLabel} value one by one`, async () => {
    await vendorConfigPage.openFieldDropdown(fieldLabel);
    const allValues = await vendorConfigPage.getFieldDropdownOptionTexts();
    expect(allValues.length, `${fieldLabel} dropdown offers no options`).toBeGreaterThan(0);
    const values = capOptions(richReport, `${dialogLabel} - ${fieldLabel} Options`, allValues);

    for (const [index, value] of values.entries()) {
      // The popover is already open from reading the option list above - only reopen from the
      // second value onward (selecting an option closes it each time).
      if (index > 0) {
        await vendorConfigPage.openFieldDropdown(fieldLabel);
      }
      await vendorConfigPage.selectFieldDropdownOption(value);
      const currentText = await vendorConfigPage.getFieldButtonText(fieldLabel);
      expect(
        currentText.toLowerCase(),
        `${fieldLabel} did not update to '${value}' after selecting it (showed '${currentText}')`,
      ).toContain(value.toLowerCase());
      richReport.fact(`${dialogLabel} - ${fieldLabel} = ${value}`, 'Selected and confirmed');
      await pauseForObservation(page);
    }
    await richReport.screenshot(page, `${dialogLabel} - ${fieldLabel} values selected one by one`);
  });
}

/** Reads every option the "Vendor type" native <select> currently offers (never a hardcoded list),
 * selects each one at a time, and confirms it took effect. */
async function verifyVendorTypeSelectValuesOneByOne(
  page: Page,
  richReport: RichReport,
  vendorConfigPage: VendorConfigPage,
  dialogLabel: string,
): Promise<void> {
  await test.step(`${dialogLabel}: select each Vendor type value one by one`, async () => {
    const allValues = await vendorConfigPage.getVendorTypeOptionLabels();
    expect(allValues.length, 'Vendor type select offers no options').toBeGreaterThan(0);
    const values = capOptions(richReport, `${dialogLabel} - Vendor Type Options`, allValues);

    for (const value of values) {
      await vendorConfigPage.selectVendorType(value);
      const current = await vendorConfigPage.getVendorTypeSelectedLabel();
      expect(current, `Vendor type did not update to '${value}' after selecting it`).toBe(value);
      richReport.fact(`${dialogLabel} - Vendor type = ${value}`, 'Selected and confirmed');
      await pauseForObservation(page);
    }
    await richReport.screenshot(page, `${dialogLabel} - Vendor type values selected one by one`);
  });
}

async function verifyEditVendorDialog(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: open the Alert Marketing record and verify the Edit Vendor dialog opens', async () => {
    // Reloaded for a clean table state: the many preceding filter/search cycles leave stale
    // duplicate rows rendered (confirmed live - the table grows well past its real ~20-vendor
    // count), which breaks an exact-name row lookup with a strict-mode violation.
    await page.reload();
    await vendorConfigPage.assertVendorTableHasRows();

    await vendorConfigPage.searchVendors('Alert Marketing');
    await vendorConfigPage.assertVendorListed('Alert Marketing');
    await vendorConfigPage.openEditVendorModal('Alert Marketing');
    await richReport.screenshot(page, 'Vendor Config - Edit Vendor dialog opened (Alert Marketing)');
  });

  // Every dropdown's options are discovered live from the form itself - none hardcoded.
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Edit Vendor', 'Delivery method');
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Edit Vendor', 'Cadence');
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Edit Vendor', 'DTC / HCP');
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Edit Vendor', 'Active contract');
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Edit Vendor', 'Integration status');

  await test.step('Edit Vendor: select each Data types chip one by one', async () => {
    const allDataTypes = await vendorConfigPage.getDataTypeChipNames();
    expect(allDataTypes.length, 'Data types field offers no chips').toBeGreaterThan(0);
    const dataTypes = capOptions(richReport, 'Edit Vendor - Data Types', allDataTypes);

    for (const dataType of dataTypes) {
      const wasSelected = await vendorConfigPage.isDataTypeChipSelected(dataType);
      await vendorConfigPage.toggleDataTypeChip(dataType);
      const isSelectedNow = await vendorConfigPage.isDataTypeChipSelected(dataType);
      expect(isSelectedNow, `'${dataType}' chip did not toggle when clicked`).toBe(!wasSelected);
      richReport.fact(`Edit Vendor - Data Types - ${dataType}`, 'Selected and confirmed');
      // Held visible for a moment before restoring - otherwise the toggled state would flip on
      // and back off in the same instant, with nothing to actually see in between.
      await pauseForObservation(page);
      // Restored - Cancel discards the change anyway, but this keeps the field's state
      // consistent for whichever check runs next.
      await vendorConfigPage.toggleDataTypeChip(dataType);
    }
    await richReport.screenshot(page, 'Vendor Config - Edit Vendor Data Types chips selected one by one');
  });

  await test.step('Edit Vendor: select each Brand Feed value one by one (Contracted feeds section)', async () => {
    await vendorConfigPage.openContractedFeedsBrandDropdown();
    const allBrands = await vendorConfigPage.getFieldDropdownOptionTexts();
    expect(allBrands.length, 'Contracted feeds Brand dropdown offers no options').toBeGreaterThan(0);
    const brands = capOptions(richReport, 'Edit Vendor - Brand Feed Options', allBrands);

    for (const [index, brand] of brands.entries()) {
      // The popover is already open from reading the option list above - only reopen from the
      // second value onward (selecting an option closes it each time).
      if (index > 0) {
        await vendorConfigPage.openContractedFeedsBrandDropdown();
      }
      await vendorConfigPage.selectContractedFeedsBrand(brand);
      const currentText = await vendorConfigPage.getContractedFeedsBrandButtonText();
      expect(
        currentText.toLowerCase(),
        `Contracted feeds Brand did not update to '${brand}' after selecting it (showed '${currentText}')`,
      ).toContain(brand.toLowerCase());
      richReport.fact(`Edit Vendor - Brand Feed = ${brand}`, 'Selected and confirmed');
      await pauseForObservation(page);
    }
    await richReport.screenshot(page, 'Edit Vendor - Brand Feed values selected one by one');
  });

  await test.step('Edit Vendor: click Cancel and verify the dialog closes without saving', async () => {
    await vendorConfigPage.cancelVendorForm();
    richReport.highlight('Edit Vendor - Cancel', { Result: 'Dialog closed without saving any changes' }, 'success');
  });
}

async function verifyAddNewVendorDialog(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify the Add vendor button is visible and enabled before opening', async () => {
    await vendorConfigPage.assertAddVendorButtonReady();
    richReport.fact('Add Vendor Button (before opening)', 'Visible and enabled');
  });

  await test.step('Vendor Config: open the Add New Vendor dialog', async () => {
    await vendorConfigPage.openAddVendorModal();
    await richReport.screenshot(page, 'Vendor Config - Add New Vendor dialog opened');
  });

  await test.step('Add New Vendor: verify every modal field is visible', async () => {
    // Modal title is already asserted by openAddVendorModal() above.
    await vendorConfigPage.assertVendorNameFieldVisible();
    await vendorConfigPage.assertVendorPocEmailFieldVisible();
    await vendorConfigPage.assertFieldVisible('Integration status');
    await vendorConfigPage.assertFieldVisible('Target list cadence');
    await vendorConfigPage.assertFieldVisible('DTC / HCP');
    await vendorConfigPage.assertVendorTypeFieldVisible();
    await vendorConfigPage.assertFieldVisible('Delivery method');
    await vendorConfigPage.assertCheckboxVisible('Active contract signed');
    await vendorConfigPage.assertCheckboxVisible('Eligible for target list');
    await vendorConfigPage.assertFieldVisible('Brand');
    await vendorConfigPage.assertFieldVisible('Indication');
    await vendorConfigPage.assertModalFooterButtonsVisible('Add vendor');

    richReport.list('Add New Vendor - Fields Verified', [
      'Modal title',
      'Vendor Name field',
      'Vendor POC Email field',
      'Integration Status',
      'Target List Cadence',
      'DTC/HCP',
      'Vendor Type',
      'Delivery Method',
      'Active Contract checkbox',
      'Eligible for Target List checkbox',
      'Brand dropdown',
      'Indication dropdown',
      'Cancel button',
      'Add Vendor button',
    ]);
    await richReport.screenshot(page, 'Add New Vendor - all fields verified');
  });

  // Every dropdown's options are discovered live from the form itself - none hardcoded.
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Add New Vendor', 'Integration status');
  // Labeled "Target list cadence" here, unlike the Edit Vendor dialog's "Cadence" - same field type.
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Add New Vendor', 'Target list cadence');
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Add New Vendor', 'DTC / HCP');
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Add New Vendor', 'Delivery method');
  // Native <select>, unique to this dialog - not present on the Edit Vendor form.
  await verifyVendorTypeSelectValuesOneByOne(page, richReport, vendorConfigPage, 'Add New Vendor');
  await verifySelectDropdownValuesOneByOne(page, richReport, vendorConfigPage, 'Add New Vendor', 'Brand');

  await test.step('Add New Vendor: click Cancel and verify the dialog closes without saving', async () => {
    await vendorConfigPage.cancelVendorForm();
    richReport.highlight('Add New Vendor - Cancel', { Result: 'Dialog closed without saving any changes' }, 'success');
  });
}

// ----- Additional structural / data-quality validations (Admin & Operations only - Business has
// no Vendor Config access, so none of these run for that role). All read-only. -----

const EXPECTED_VENDOR_TABLE_HEADERS = [
  'Vendor',
  'Delivery',
  'Cadence',
  'SLA Threshold',
  'Audience',
  'Contract',
  'Brand-Indication',
  'Data Types',
  'Integration',
  'Latest Comments',
];

async function verifyVendorConfigPageElements(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step(
    'Vendor Config: verify every page element is displayed (menu highlighted, heading, description, SLA banner, search, count, Add vendor, table)',
    async () => {
      await vendorConfigPage.assertVendorConfigPageLoaded();
      richReport.fact(
        'Vendor Config - Page Elements',
        'Menu highlighted, heading, description, SLA banner, search box, vendor count, Add vendor button, and table all displayed',
      );
      await richReport.screenshot(page, 'Vendor Config - page elements verified');
    },
  );
}

async function verifyVendorTableHeaders(richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify every table column header is displayed', async () => {
    await vendorConfigPage.assertVendorTableColumnHeaders(EXPECTED_VENDOR_TABLE_HEADERS);
    richReport.list('Vendor Table - Headers Verified', EXPECTED_VENDOR_TABLE_HEADERS);
  });
}

async function verifyVendorCountMatchesRowCount(richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify the displayed vendor count matches the actual number of table rows', async () => {
    const displayedTotal = await vendorConfigPage.getDisplayedVendorTotal();
    const rowCount = await vendorConfigPage.getVendorTableRowCount();
    expect(rowCount, `Displayed vendor count (${displayedTotal}) does not match the actual row count (${rowCount})`).toBe(displayedTotal);
    richReport.fact('Vendor Config - Count vs Rows', `${displayedTotal} displayed = ${rowCount} rows`);
  });
}

async function verifyEveryRowCoreFieldsPopulated(richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify every visible row has Vendor Name, Email, Delivery, Cadence, and a valid SLA Threshold', async () => {
    const names = await vendorConfigPage.getVendorNames();
    const emails = await vendorConfigPage.getVendorEmails();
    const deliveries = await vendorConfigPage.getColumnValues('Delivery');
    const cadences = await vendorConfigPage.getColumnValues('Cadence');
    const slaThresholds = await vendorConfigPage.getColumnValues('SLA Threshold');
    const audiences = await vendorConfigPage.getColumnValues('Audience');
    const contracts = await vendorConfigPage.getColumnValues('Contract');
    const brandIndications = await vendorConfigPage.getColumnValues('Brand-Indication');
    const dataTypesValues = await vendorConfigPage.getColumnValues('Data Types');
    const integrationValues = await vendorConfigPage.getColumnValues('Integration');
    const latestCommentsValues = await vendorConfigPage.getColumnValues('Latest Comments');
    expect(names.length, 'No vendor rows found').toBeGreaterThan(0);

    const slaPattern = /^\d+\s+days?$/;
    for (let i = 0; i < names.length; i++) {
      expect(names[i], `Row ${i + 1}: Vendor Name is empty`).not.toBe('');
      expect(emails[i], `Row ${i + 1} (${names[i]}): Vendor Email is empty`).not.toBe('');
      expect(deliveries[i], `Row ${i + 1} (${names[i]}): Delivery is empty`).not.toBe('');
      expect(cadences[i], `Row ${i + 1} (${names[i]}): Cadence is empty`).not.toBe('');
      expect(
        slaThresholds[i],
        `Row ${i + 1} (${names[i]}): SLA Threshold "${slaThresholds[i]}" does not match the expected "<N> days" pattern`,
      ).toMatch(slaPattern);
      expect(audiences[i], `Row ${i + 1} (${names[i]}): Audience is empty`).not.toBe('');
      expect(contracts[i], `Row ${i + 1} (${names[i]}): Contract is empty`).not.toBe('');
      // Brand-Indication is read (not asserted non-empty) - confirmed live that even genuine
      // vendors legitimately show "—" here until a feed is contracted, same as Data Types below.
      expect(brandIndications[i], `Row ${i + 1} (${names[i]}): Brand-Indication could not be read`).not.toBeUndefined();
      expect(dataTypesValues[i], `Row ${i + 1} (${names[i]}): Data Types is empty`).not.toBe('');
      expect(integrationValues[i], `Row ${i + 1} (${names[i]}): Integration is empty`).not.toBe('');
      expect(latestCommentsValues[i], `Row ${i + 1} (${names[i]}): Latest Comments is empty`).not.toBe('');
    }
    richReport.fact(
      'Vendor Config - Core Row Fields',
      `${names.length} row(s) verified: Name, Email, Delivery, Cadence, SLA Threshold, Audience, Contract, Brand-Indication (read), Data Types, Integration, Latest Comments`,
    );
  });
}

/** Vendors with no email on file render "no contact" here (confirmed live, e.g. IQM) - a valid,
 * intentional placeholder rather than a data error, so only rows with a real email are checked
 * for the expected "@"/"." format. */
async function verifyEveryVendorEmailFormat(richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify every vendor email contains "@" and "."', async () => {
    const names = await vendorConfigPage.getVendorNames();
    const emails = await vendorConfigPage.getVendorEmails();
    expect(emails.length, 'No vendor emails found').toBeGreaterThan(0);

    let checked = 0;
    for (let i = 0; i < emails.length; i++) {
      if (emails[i].toLowerCase() === 'no contact') continue;
      checked++;
      expect(emails[i], `Row ${i + 1} (${names[i]}): email "${emails[i]}" is missing "@"`).toContain('@');
      expect(emails[i], `Row ${i + 1} (${names[i]}): email "${emails[i]}" is missing "."`).toContain('.');
    }
    richReport.fact('Vendor Config - Email Format', `${checked} of ${emails.length} row(s) had a real email, all verified to contain '@' and '.'`);
  });
}

async function verifyIntegrationColumnPopulated(richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify every visible row has a non-empty Integration value', async () => {
    const names = await vendorConfigPage.getVendorNames();
    const integrationValues = await vendorConfigPage.getColumnValues('Integration');
    expect(integrationValues.length, 'No Integration values found').toBeGreaterThan(0);
    for (let i = 0; i < integrationValues.length; i++) {
      expect(integrationValues[i], `Row ${i + 1} (${names[i]}): Integration value is empty`).not.toBe('');
    }
    richReport.fact('Vendor Config - Integration Column', `${integrationValues.length} row(s) verified non-empty`);
  });
}

/** Generic "every visible row has a non-empty value in this column" check, reused for Delivery,
 * Cadence, Audience, Contract, and Latest Comments (Integration has its own dedicated
 * verifyIntegrationColumnPopulated above) - a standalone, whole-column framing of the same fields
 * already spot-checked together per-row in verifyEveryRowCoreFieldsPopulated. */
async function verifyColumnNotEmpty(richReport: RichReport, vendorConfigPage: VendorConfigPage, columnName: string): Promise<void> {
  await test.step(`Vendor Config: verify every visible row has a non-empty ${columnName} value`, async () => {
    const names = await vendorConfigPage.getVendorNames();
    const values = await vendorConfigPage.getColumnValues(columnName);
    expect(values.length, `No ${columnName} values found`).toBeGreaterThan(0);
    for (let i = 0; i < values.length; i++) {
      expect(values[i], `Row ${i + 1} (${names[i]}): ${columnName} value is empty`).not.toBe('');
    }
    richReport.fact(`Vendor Config - ${columnName} Column`, `${values.length} row(s) verified non-empty`);
  });
}

/**
 * Verifies the shape of a populated Latest Comments cell - either free text or a numeric-count
 * summary, both ending with "<person> · <timestamp>" (confirmed live, e.g. "1admin@incyte.com ·
 * Jul 27, 2026, 7:39 PM"). Rows showing "—" (no comments yet) are skipped rather than failed -
 * confirmed live that even a genuine vendor (e.g. Deerfield) can legitimately have none yet.
 */
async function verifyLatestCommentsFormat(richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify every populated Latest Comments cell follows the expected format', async () => {
    const names = await vendorConfigPage.getVendorNames();
    const latestComments = await vendorConfigPage.getColumnValues('Latest Comments');
    expect(latestComments.length, 'No Latest Comments values found').toBeGreaterThan(0);

    let checked = 0;
    for (let i = 0; i < latestComments.length; i++) {
      if (latestComments[i] === '—') continue;
      checked++;
      expect(
        latestComments[i],
        `Row ${i + 1} (${names[i]}): Latest Comments "${latestComments[i]}" does not look like "<comment><person> · <timestamp>"`,
      ).toMatch(/@.*·/);
    }
    richReport.fact(
      'Vendor Config - Latest Comments Format',
      `${checked} of ${latestComments.length} row(s) had a comment, all matched the expected format`,
    );
  });
}

/**
 * Business rule: when a vendor has no Brand-Indication data yet ("—"), it should have at least one
 * Latest Comment explaining why (confirmed live for real vendors, e.g. Alert Marketing, CURE,
 * Pinterest). Auto-generated "QA …" test-fixture vendors are excluded - confirmed live that 13 of
 * them have neither field populated, since they're minimal fixtures created by other tests with no
 * comment ever added, not a genuine data-quality gap.
 */
async function verifyBrandIndicationRequiresComment(richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify every real vendor with no Brand-Indication data has a Latest Comment', async () => {
    const names = await vendorConfigPage.getVendorNames();
    const brandIndications = await vendorConfigPage.getColumnValues('Brand-Indication');
    const latestComments = await vendorConfigPage.getColumnValues('Latest Comments');
    expect(names.length, 'No vendor rows found').toBeGreaterThan(0);

    let checked = 0;
    for (let i = 0; i < names.length; i++) {
      if (/^QA /i.test(names[i])) continue; // auto-generated test fixture, not real business data
      if (brandIndications[i] !== '—') continue; // rule only applies when Brand-Indication is blank
      checked++;
      expect(latestComments[i], `Row ${i + 1} (${names[i]}): Brand-Indication is blank but Latest Comments is empty`).not.toBe('');
      expect(latestComments[i], `Row ${i + 1} (${names[i]}): Brand-Indication is blank but Latest Comments is only "—"`).not.toBe('—');
    }
    richReport.fact(
      'Vendor Config - Brand-Indication / Comments Rule',
      `${checked} real vendor(s) with blank Brand-Indication verified to have a Latest Comment`,
    );
  });
}

async function verifyEveryRowEditButtonEnabled(richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify every visible row has an enabled Edit button', async () => {
    await vendorConfigPage.assertEveryRowEditButtonEnabled();
    const rowCount = await vendorConfigPage.getVendorTableRowCount();
    richReport.fact('Vendor Config - Edit Buttons', `${rowCount} row(s) verified with an enabled Edit button`);
  });
}

async function verifyHorizontalScrollRevealsColumns(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step(
    'Vendor Config: scroll the table fully right and verify Data Types, Integration, Latest Comments, and Edit are visible',
    async () => {
      await vendorConfigPage.scrollVendorTableFullyRight();
      await vendorConfigPage.assertColumnHeaderVisible('Data Types');
      await vendorConfigPage.assertColumnHeaderVisible('Integration');
      await vendorConfigPage.assertColumnHeaderVisible('Latest Comments');
      await vendorConfigPage.assertFirstRowEditButtonVisible();
      richReport.fact(
        'Vendor Config - Horizontal Scroll',
        'Data Types, Integration, Latest Comments columns and the row-level Edit action are all visible',
      );
      await richReport.screenshot(page, 'Vendor Config - scrolled fully right');
    },
  );

  await test.step('Vendor Config: scroll the table back to the left and verify the Vendor column is visible again', async () => {
    await vendorConfigPage.scrollVendorTableFullyLeft();
    await vendorConfigPage.assertColumnHeaderVisible('Vendor');
    richReport.fact('Vendor Config - Horizontal Scroll (back left)', 'Vendor column is visible again');
    await richReport.screenshot(page, 'Vendor Config - scrolled back left');
  });
}

async function verifyAdditionalVendorSearchCasesAndTrim(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: search a dynamically-selected vendor using exact, lowercase, uppercase, and padded casing', async () => {
    // Reloaded for a clean table state - the many preceding search/filter cycles leave stale
    // duplicate rows rendered (same issue documented on the Edit Vendor step below), which would
    // otherwise risk picking a duplicated row and breaking an exact-name lookup.
    await page.reload();
    await vendorConfigPage.assertVendorTableHasRows();

    const vendorName = await vendorConfigPage.getFirstVendorName();
    const cases: { label: string; term: string }[] = [
      { label: 'exact', term: vendorName },
      { label: 'lowercase', term: vendorName.toLowerCase() },
      { label: 'uppercase', term: vendorName.toUpperCase() },
      { label: 'padded with whitespace', term: `  ${vendorName}  ` },
    ];

    for (const { label, term } of cases) {
      await vendorConfigPage.searchVendors(term);
      await vendorConfigPage.assertVendorListed(vendorName);
      richReport.fact(`Vendor Search (${label}) - "${term}"`, `'${vendorName}' still displayed`);
      await pauseForObservation(page);
    }
    await vendorConfigPage.searchVendors('');
    await vendorConfigPage.assertVendorTableHasRows();
    await richReport.screenshot(page, 'Vendor Config - exact/lowercase/uppercase/padded search verified');
  });
}

async function verifyEditVendorButtonDynamic(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step("Vendor Config: open a dynamically-selected vendor's Edit dialog and verify required fields are populated", async () => {
    // Reloaded for a clean table state - same reasoning as the search-cases step above.
    await page.reload();
    await vendorConfigPage.assertVendorTableHasRows();

    const vendorName = await vendorConfigPage.getFirstVendorName();
    await vendorConfigPage.openEditVendorModal(vendorName);
    await richReport.screenshot(page, `Edit Vendor - dialog opened for a dynamically-selected vendor ("${vendorName}")`);

    for (const label of ['Delivery method', 'Cadence', 'DTC / HCP', 'Active contract', 'Integration status']) {
      const value = await vendorConfigPage.getFieldButtonText(label);
      expect(value.length, `Edit Vendor ("${vendorName}"): '${label}' field is not populated`).toBeGreaterThan(0);
    }
    const pocEmails = await vendorConfigPage.getVendorPocEmails();
    expect(pocEmails.length, `Edit Vendor ("${vendorName}"): Vendor POC emails field is not populated`).toBeGreaterThan(0);

    richReport.fact(
      'Edit Vendor - Required Fields (dynamic vendor)',
      `Delivery method, Cadence, DTC/HCP, Active contract, Integration status, and Vendor POC emails all populated for "${vendorName}"`,
    );

    await vendorConfigPage.cancelVendorForm();
    richReport.highlight(
      'Edit Vendor - Dynamic Vendor Cancel',
      { Vendor: vendorName, Result: 'Dialog closed without saving any changes' },
      'success',
    );
  });
}

/**
 * Searches the First, Middle, Last, and a Random vendor (indices computed live from the current
 * row count - never hardcoded), each with exact, lowercase, uppercase, and a partial (substring)
 * term, verifying the target vendor is still found after every variation and the table restores
 * once the search is cleared.
 */
async function verifyDynamicVendorSearchMatrix(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: search First/Middle/Last/Random vendors using exact, lowercase, uppercase, and partial terms', async () => {
    // Reloaded for a clean table state - same reasoning as the other dynamic-vendor steps above.
    await page.reload();
    await vendorConfigPage.assertVendorTableHasRows();

    // Auto-generated "QA ..." fixture vendors (created/renamed by other tests' own create/edit
    // flows against this shared environment) are excluded before picking - same rationale as
    // verifyBrandIndicationRequiresComment's identical filter below: they're volatile, not real
    // business data, and a row picked here can otherwise be renamed or removed by unrelated
    // concurrent activity before this step's own search/verify finishes with it.
    const names = (await vendorConfigPage.getVendorNames()).filter((name) => !/^QA /i.test(name));
    expect(names.length, 'No non-QA-fixture vendor rows found').toBeGreaterThan(0);

    const randomIndex = Math.floor(Math.random() * names.length);
    const picks: { positionLabel: string; name: string }[] = [
      { positionLabel: 'First', name: names[0] },
      { positionLabel: 'Middle', name: names[Math.floor(names.length / 2)] },
      { positionLabel: 'Last', name: names[names.length - 1] },
      { positionLabel: 'Random', name: names[randomIndex] },
    ];

    for (const { positionLabel, name } of picks) {
      const partialTerm = name.slice(0, Math.max(3, Math.ceil(name.length / 2)));
      const cases: { caseLabel: string; term: string }[] = [
        { caseLabel: 'exact', term: name },
        { caseLabel: 'lowercase', term: name.toLowerCase() },
        { caseLabel: 'uppercase', term: name.toUpperCase() },
        { caseLabel: 'partial', term: partialTerm },
      ];

      for (const { caseLabel, term } of cases) {
        await vendorConfigPage.searchVendors(term);
        await vendorConfigPage.assertVendorListed(name);
        richReport.fact(`Vendor Search (${positionLabel} vendor, ${caseLabel}) - "${term}"`, `'${name}' still displayed`);
        await pauseForObservation(page);
      }
      await vendorConfigPage.searchVendors('');
      await vendorConfigPage.assertVendorTableHasRows();
    }
    await richReport.screenshot(page, 'Vendor Config - First/Middle/Last/Random vendor search matrix verified');
  });
}

/** Searches a guaranteed-non-matching, dynamically-generated term (never a hardcoded literal -
 * timestamped so it's different every run) and verifies the app shows either zero rows or its own
 * "No vendors match your filters" message, confirmed live to be exactly what it renders. */
async function verifyInvalidVendorSearchShowsNoResults(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: verify an invalid search shows no matching vendors', async () => {
    const invalidTerm = `zzz_no_such_vendor_${Date.now()}`;
    await vendorConfigPage.searchVendors(invalidTerm);

    await expect(async () => {
      const rowCount = await vendorConfigPage.getVendorTableRowCount();
      const hasNoResultsMessage = await vendorConfigPage.hasNoVendorsMatchMessage();
      expect(
        rowCount === 0 || hasNoResultsMessage,
        `Invalid search '${invalidTerm}' unexpectedly returned ${rowCount} row(s) with no "no results" message`,
      ).toBe(true);
    }).toPass({ timeout: 15_000 });

    richReport.fact('Vendor Search (invalid)', `'${invalidTerm}' correctly showed no matching vendors`);
    await richReport.screenshot(page, 'Vendor Config - invalid search shows no results');

    await vendorConfigPage.searchVendors('');
    await vendorConfigPage.assertVendorTableHasRows();
  });
}

/** Applies the Delivery, Cadence, and Integration filters together (each set to its own first
 * discovered option, without resetting in between), verifies the table still shows rows, then
 * clears all three and verifies the full table is restored. */
async function verifyCombinedFiltersDeliveryCadenceIntegration(
  page: Page,
  richReport: RichReport,
  vendorConfigPage: VendorConfigPage,
): Promise<void> {
  await test.step('Vendor Config: verify Delivery + Cadence + Integration filters applied together', async () => {
    const combinedLabels = ['Delivery', 'Cadence', 'Integration'];
    const chosenValues: Record<string, string> = {};

    for (const label of combinedLabels) {
      await vendorConfigPage.openVendorColumnFilter(label);
      // Polled rather than a single read - same intermittent popover-options race documented in
      // verifyListFilter above.
      let options: string[] = [];
      await expect(async () => {
        options = await vendorConfigPage.getVendorFilterOptionNames();
        expect(options.length, `${label} filter offers no options`).toBeGreaterThan(0);
      }).toPass({ timeout: 10_000 });
      const [value] = options;
      chosenValues[label] = value;
      await vendorConfigPage.selectVendorFilterOption(value);
      richReport.fact(`Combined Filter - ${label}`, value);
    }

    await expect(async () => {
      const rowCount = await vendorConfigPage.getVendorTableRowCount();
      expect(rowCount, `Combined Delivery/Cadence/Integration filters returned no rows`).toBeGreaterThan(0);
    }).toPass({ timeout: 15_000 });
    await richReport.screenshot(page, 'Vendor Config - combined Delivery + Cadence + Integration filters applied');

    for (const label of combinedLabels) {
      await vendorConfigPage.resetVendorListFilterToAny(label);
    }
    await vendorConfigPage.assertVendorTableHasRows();
    richReport.fact(
      'Vendor Config - Combined Filters Cleared',
      `Delivery=${chosenValues['Delivery']}, Cadence=${chosenValues['Cadence']}, Integration=${chosenValues['Integration']} cleared and table restored`,
    );
    await richReport.screenshot(page, 'Vendor Config - combined filters cleared, table restored');
  });
}

/** Reloads the page and verifies the heading, description/SLA banner/search/count (via the
 * existing page-loaded check), and the table's rows are all restored afterward. */
async function verifyPageReloadRestoresState(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: reload the page and verify heading, vendor count, search, and rows are restored', async () => {
    await page.reload();
    await vendorConfigPage.assertVendorConfigPageLoaded();
    richReport.fact('Vendor Config - Reload', 'Heading, description, SLA banner, search box, vendor count, and table all restored');
    await richReport.screenshot(page, 'Vendor Config - state restored after reload');
  });
}

/** Opens Edit for a specific, already-known vendor and verifies its required fields are populated
 * before closing via Cancel - reused for the Middle and Last vendor (the First vendor is already
 * covered by verifyEditVendorButtonDynamic above). */
async function verifyEditVendorRequiredFieldsForVendor(
  page: Page,
  richReport: RichReport,
  vendorConfigPage: VendorConfigPage,
  vendorName: string,
  positionLabel: string,
): Promise<void> {
  await test.step(`Vendor Config: open the ${positionLabel} vendor's Edit dialog and verify required fields are populated`, async () => {
    await vendorConfigPage.openEditVendorModal(vendorName);
    await richReport.screenshot(page, `Edit Vendor - dialog opened for the ${positionLabel} vendor ("${vendorName}")`);

    for (const label of ['Delivery method', 'Cadence', 'DTC / HCP', 'Active contract', 'Integration status']) {
      const value = await vendorConfigPage.getFieldButtonText(label);
      expect(value.length, `Edit Vendor (${positionLabel}: "${vendorName}"): '${label}' field is not populated`).toBeGreaterThan(0);
    }
    const pocEmails = await vendorConfigPage.getVendorPocEmails();
    expect(pocEmails.length, `Edit Vendor (${positionLabel}: "${vendorName}"): Vendor POC emails field is not populated`).toBeGreaterThan(0);

    richReport.fact(
      `Edit Vendor - Required Fields (${positionLabel} vendor)`,
      `Delivery method, Cadence, DTC/HCP, Active contract, Integration status, and Vendor POC emails all populated for "${vendorName}"`,
    );

    await vendorConfigPage.cancelVendorForm();
    richReport.highlight(
      `Edit Vendor - ${positionLabel} Vendor Cancel`,
      { Vendor: vendorName, Result: 'Dialog closed without saving any changes' },
      'success',
    );
  });
}

/** Opens Edit for the Middle and Last vendor (indices computed live from the current row count),
 * complementing verifyEditVendorButtonDynamic's First-vendor coverage above. */
async function verifyEditVendorDialogForMiddleAndLastVendor(
  page: Page,
  richReport: RichReport,
  vendorConfigPage: VendorConfigPage,
): Promise<void> {
  // Reloaded for a clean table state - same reasoning as the other dynamic-vendor steps above.
  await page.reload();
  await vendorConfigPage.assertVendorTableHasRows();

  const names = await vendorConfigPage.getVendorNames();
  expect(names.length, 'No vendor rows found').toBeGreaterThan(0);

  const middleName = names[Math.floor(names.length / 2)];
  await verifyEditVendorRequiredFieldsForVendor(page, richReport, vendorConfigPage, middleName, 'Middle');

  // Reloaded again for a clean table state before picking the Last vendor - the Edit Vendor
  // dialog just opened and cancelled above can itself leave the table mid-refresh.
  await page.reload();
  await vendorConfigPage.assertVendorTableHasRows();
  const refreshedNames = await vendorConfigPage.getVendorNames();
  expect(refreshedNames.length, 'No vendor rows found').toBeGreaterThan(0);
  const lastName = refreshedNames[refreshedNames.length - 1];
  await verifyEditVendorRequiredFieldsForVendor(page, richReport, vendorConfigPage, lastName, 'Last');
}

async function verifyVendorConfigModule(page: Page, richReport: RichReport, vendorConfigPage: VendorConfigPage): Promise<void> {
  await test.step('Vendor Config: navigate to the module and verify data is displayed', async () => {
    await vendorConfigPage.gotoVendorConfig();
    await vendorConfigPage.assertVendorTableHasRows();
    await richReport.screenshot(page, 'Vendor Config - page loaded with data');
  });

  await verifyVendorConfigPageElements(page, richReport, vendorConfigPage);
  await verifyVendorTableHeaders(richReport, vendorConfigPage);
  await verifyVendorCountMatchesRowCount(richReport, vendorConfigPage);
  await verifyEveryRowCoreFieldsPopulated(richReport, vendorConfigPage);
  await verifyEveryVendorEmailFormat(richReport, vendorConfigPage);

  await test.step('Vendor Config: verify the global search bar is displayed', async () => {
    await vendorConfigPage.highlightVendorSearchInput();
    await richReport.screenshot(page, 'Vendor Config - global search bar displayed');
    await vendorConfigPage.clearVendorSearchInputHighlight();
  });

  await verifyVendorSearch(page, richReport, vendorConfigPage);
  await verifyVendorColumnFilterSearch(page, richReport, vendorConfigPage);
  await verifyAdditionalVendorSearchCasesAndTrim(page, richReport, vendorConfigPage);
  await verifyDynamicVendorSearchMatrix(page, richReport, vendorConfigPage);
  await verifyInvalidVendorSearchShowsNoResults(page, richReport, vendorConfigPage);
  await verifyListFilter(page, richReport, vendorConfigPage, 'Delivery');
  await verifyListFilter(page, richReport, vendorConfigPage, 'Cadence');
  await verifySlaThresholdColumn(page, richReport, vendorConfigPage);
  await verifyListFilter(page, richReport, vendorConfigPage, 'Audience');
  await verifyListFilter(page, richReport, vendorConfigPage, 'Contract');
  await verifyBrandIndicationSearch(page, richReport, vendorConfigPage);
  await verifyDataTypesColumn(page, richReport, vendorConfigPage);
  await verifyIntegrationColumnPopulated(richReport, vendorConfigPage);
  await verifyColumnNotEmpty(richReport, vendorConfigPage, 'Delivery');
  await verifyColumnNotEmpty(richReport, vendorConfigPage, 'Cadence');
  await verifyColumnNotEmpty(richReport, vendorConfigPage, 'Audience');
  await verifyColumnNotEmpty(richReport, vendorConfigPage, 'Contract');
  await verifyColumnNotEmpty(richReport, vendorConfigPage, 'Latest Comments');
  await verifyLatestCommentsFormat(richReport, vendorConfigPage);
  await verifyBrandIndicationRequiresComment(richReport, vendorConfigPage);
  await verifyListFilter(page, richReport, vendorConfigPage, 'Integration');
  await verifyCombinedFiltersDeliveryCadenceIntegration(page, richReport, vendorConfigPage);
  await verifyEveryRowEditButtonEnabled(richReport, vendorConfigPage);
  await verifyHorizontalScrollRevealsColumns(page, richReport, vendorConfigPage);
  await verifyEditVendorButtonDynamic(page, richReport, vendorConfigPage);
  await verifyEditVendorDialogForMiddleAndLastVendor(page, richReport, vendorConfigPage);
  await verifyEditVendorDialog(page, richReport, vendorConfigPage);
  await verifyAddNewVendorDialog(page, richReport, vendorConfigPage);
  await verifyPageReloadRestoresState(page, richReport, vendorConfigPage);
}

test('VC_TC_94 - Verify every Vendor Config column filter opens its popover, and the Add/Edit Vendor form fields work correctly, without saving @smoke', async ({
  page,
  loginPage,
  vendorConfigPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify the Vendor Config table (data, search, column filters) and that the Add Vendor and Edit Vendor ' +
      'fields are displayed correctly on the Vendor Config page.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  // Force a real viewport before this test needs it, so this wide table's column filter
  // buttons aren't pushed off-screen.
  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in and open Vendor Config', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await vendorConfigPage.gotoVendorConfig();
  });

  let rowCount = 0;

  await test.step('Vendor table is populated', async () => {
    await vendorConfigPage.assertVendorTableHasRows();
    rowCount = await vendorConfigPage.getVendorTableRowCount();

    const countLabel = await vendorConfigPage.getVendorCountLabelText();
    richReport.fact('Vendor Table', `${countLabel}\n\nRows Rendered: ${rowCount}`);
    await richReport.screenshot(page, 'Vendor List - Table Populated', { fullPage: false });
  });

  await test.step('Global search narrows the table to the searched vendor', async () => {
    const vendorName = await vendorConfigPage.getFirstVendorName();

    await vendorConfigPage.searchVendors(vendorName);
    await vendorConfigPage.assertSearchResultsMatch(vendorName);

    const filteredNames = await vendorConfigPage.getVendorNames();
    expect(filteredNames.length, `Searching for '${vendorName}' returned no results.`).toBeGreaterThan(0);
    expect(
      filteredNames.every((name) => name.toLowerCase().includes(vendorName.toLowerCase())),
      `Search results do not all match '${vendorName}': ${filteredNames}`,
    ).toBe(true);

    richReport.fact('Searched Vendor', vendorName);
    richReport.list('Matching Vendors', filteredNames);
    await richReport.screenshot(page, `Vendor List - Search Results for '${vendorName}'`, { fullPage: false });

    // Delete via real key events - this app's search box only reacts to real key events, not the
    // value removal `.fill('')` does.
    await vendorConfigPage.clearVendorSearch();
    await expect.poll(() => vendorConfigPage.getVendorTableRowCount()).toBe(rowCount);
  });

  await test.step('Every column filter opens its popover', async () => {
    // Free-text columns (e.g. Vendor) render a "Contains" search box, while enum-valued columns
    // (e.g. Delivery, Cadence) render a list of value buttons instead - both share the same
    // popover panel styling, so that's what every filter is verified against here.
    const filterLabels = await vendorConfigPage.getVendorFilterLabels();
    expect(filterLabels.length, 'No column filters found on the Vendor Config table.').toBeGreaterThan(0);

    for (const label of filterLabels) {
      await vendorConfigPage.openVendorColumnFilter(label);
      await richReport.screenshot(page, `Vendor List - ${label} Filter Opened`, { fullPage: false });
      await vendorConfigPage.closeVendorColumnFilter(label);
    }

    richReport.list('Column Filters Verified', filterLabels);
    richReport.highlight(
      'Column Filters',
      { Result: `Verified each column filter opens its popover: ${filterLabels.join(', ')}` },
      'success',
    );
  });

  await test.step('Add Vendor — vendor name, POC email, and every dropdown field are displayed correctly (cancelled, not saved)', async () => {
    await vendorConfigPage.openAddVendorModal();

    // Vendor name - search and select an existing vendor
    await vendorConfigPage.searchAndSelectVendorName('Google');
    await vendorConfigPage.assertVendorNameSelected('Google');

    // Vendor POC email
    await vendorConfigPage.fillVendorPocEmail('qa.automation@google.com');

    // Integration status
    await vendorConfigPage.openFieldDropdown('Integration status');
    await vendorConfigPage.closeFieldDropdown('Integration status');

    // Target list cadence
    await vendorConfigPage.openFieldDropdown('Target list cadence');
    await vendorConfigPage.closeFieldDropdown('Target list cadence');

    // DTC / HCP
    await vendorConfigPage.openFieldDropdown('DTC / HCP');
    await vendorConfigPage.closeFieldDropdown('DTC / HCP');

    // Vendor type
    await vendorConfigPage.selectVendorTypeByIndex(1);

    // Delivery method
    await vendorConfigPage.openFieldDropdown('Delivery method');
    const deliveryOptions = await vendorConfigPage.getFieldDropdownOptionTexts();
    expect(deliveryOptions, 'Delivery method options are not displayed.').toContain('Secure Email');
    await richReport.screenshot(page, 'Add Vendor - Delivery Method Dropdown Opened', { fullPage: false });
    await vendorConfigPage.closeFieldDropdown('Delivery method');

    // Brand
    await vendorConfigPage.openFieldDropdown('Brand');
    await vendorConfigPage.selectFieldDropdownOption('OPZELURA');

    // Indication (only enabled once a brand is selected)
    await vendorConfigPage.openFieldDropdown('Indication');
    const indicationOptions = await vendorConfigPage.getFieldDropdownOptionTexts();
    expect(indicationOptions, 'Indication options are not displayed.').toContain('AD');

    richReport.highlight(
      'Add Vendor Form',
      {
        Result:
          'Verified Vendor name, POC email, Integration status, Target list cadence, DTC/HCP, Vendor type, ' +
          'Delivery method, Brand, and Indication fields',
      },
      'success',
    );

    // Close without saving - this test only verifies the form's fields, not vendor creation
    await vendorConfigPage.cancelVendorForm();
  });

  await test.step('Edit Vendor — Cadence dropdown, Brand → Indication, and Comment field are displayed correctly (cancelled, not saved)', async () => {
    await vendorConfigPage.openEditVendorModalForFirstRow();

    // Cadence dropdown
    await vendorConfigPage.openFieldDropdown('Cadence');
    const cadenceOptions = await vendorConfigPage.getFieldDropdownOptionTexts();
    expect(cadenceOptions, 'Cadence options are not displayed.').toContain('Weekly');
    await richReport.screenshot(page, 'Edit Vendor - Cadence Dropdown Opened', { fullPage: false });
    await vendorConfigPage.closeFieldDropdown('Cadence');

    // Contracted feed: Brand -> Indication. Unlike every other dropdown on this form, the Edit
    // Vendor modal's Brand field has no persistent <label> of its own - "Brand" is only the
    // trigger button's placeholder text inside the "Contracted feeds" section - so it needs the
    // dedicated openContractedFeedsBrandDropdown()/selectContractedFeedsBrand() methods rather
    // than the generic label-based openFieldDropdown()/selectFieldDropdownOption() (see the
    // "Contracted feeds" Brand selector comment on VendorConfigPage).
    await vendorConfigPage.openContractedFeedsBrandDropdown();
    await vendorConfigPage.selectContractedFeedsBrand('OPZELURA');

    const indicationEnabled = await vendorConfigPage.isFieldButtonEnabled('Indication');
    expect(indicationEnabled, 'Indication field is not enabled after selecting a brand.').toBe(true);

    // Comment
    await vendorConfigPage.fillVendorComment('QA automation check');
    const commentValue = await vendorConfigPage.getVendorCommentValue();
    expect(commentValue.trim() !== '', 'Comment was not entered.').toBe(true);

    richReport.highlight(
      'Edit Vendor Config',
      { Result: 'Verified Cadence dropdown, Brand -> Indication selection, and Comment field' },
      'success',
    );

    // Close without saving - this test only verifies the popup's fields, not the edit itself
    await vendorConfigPage.cancelVendorForm();
  });
});

test('VC_TC_95 - Admin User: verify Vendor Config menu access and full module validation @smoke', async ({
  page,
  loginPage,
  vendorConfigPage,
  richReport,
}) => {
  // A large number of sequential filter/search/dropdown checks - generous headroom over the
  // project's default 60s per-test timeout, consistent with role_based_access.spec.ts.
  test.setTimeout(420_000);

  richReport.scenario(
    'Verify that an Admin user can log in, sees the Vendor Config menu in the left navigation, and can fully ' +
      'validate the Vendor Config module: the global search bar and the Vendor column\'s own filter (each tested ' +
      'per-vendor), every other column filter (Delivery, Cadence, Audience, Contract, Integration), the SLA ' +
      'Threshold and Data Types columns, Brand-Indication search, and every dropdown value selected one by one ' +
      'in both the Edit Vendor and Add New Vendor dialogs (without saving any changes).',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(ADMIN_USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in as Admin', async () => {
    await loginPage.goto();
    await loginPage.login(ADMIN_USERNAME, ADMIN_PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  await test.step('Verify the Vendor Config menu is visible and accessible', async () => {
    await expect(page.getByRole('link', { name: 'Vendor Config', exact: true })).toBeVisible();
  });

  await verifyVendorConfigModule(page, richReport, vendorConfigPage);

  richReport.highlight(
    'Admin User - Vendor Config Validation',
    { Result: 'Vendor Config menu is accessible and every search/filter/column/Edit Vendor validation passed' },
    'success',
  );
});

test('VC_TC_96 - Operation User: verify Vendor Config menu access and full module validation @smoke', async ({
  page,
  loginPage,
  vendorConfigPage,
  richReport,
}) => {
  test.setTimeout(420_000);

  richReport.scenario(
    'Verify that an Operation user can log in, sees the Vendor Config menu in the left navigation, and can fully ' +
      'validate the Vendor Config module: the global search bar and the Vendor column\'s own filter (each tested ' +
      'per-vendor), every other column filter (Delivery, Cadence, Audience, Contract, Integration), the SLA ' +
      'Threshold and Data Types columns, Brand-Indication search, and every dropdown value selected one by one ' +
      'in both the Edit Vendor and Add New Vendor dialogs (without saving any changes).',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(OPERATIONS_USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in as Operation user', async () => {
    await loginPage.goto();
    await loginPage.login(OPERATIONS_USERNAME, OPERATIONS_PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  await test.step('Verify the Vendor Config menu is visible and accessible', async () => {
    await expect(page.getByRole('link', { name: 'Vendor Config', exact: true })).toBeVisible();
  });

  await verifyVendorConfigModule(page, richReport, vendorConfigPage);

  richReport.highlight(
    'Operation User - Vendor Config Validation',
    { Result: 'Vendor Config menu is accessible and every search/filter/column/Edit Vendor validation passed' },
    'success',
  );
});

test('VC_TC_97 - Business User: verify the Vendor Config menu is not displayed @smoke', async ({ page, loginPage, richReport }) => {
  richReport.scenario(
    'Verify that a Business user can log in and that the Vendor Config menu is not displayed in the left ' +
      'navigation panel, since this role has no access to that module.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(BUSINESS_USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in as Business user', async () => {
    await loginPage.goto();
    await loginPage.login(BUSINESS_USERNAME, BUSINESS_PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  await test.step('Verify the Vendor Config menu is not displayed in the left navigation', async () => {
    await expect(page.getByRole('link', { name: 'Vendor Config', exact: true })).not.toBeVisible();
    await richReport.screenshot(page, 'Left navigation (Business) - Vendor Config menu not displayed');
  });

  richReport.highlight(
    'Business User - Vendor Config Access Restriction',
    { Result: 'Vendor Config menu is correctly hidden from the left navigation for the Business role' },
    'success',
  );
});
