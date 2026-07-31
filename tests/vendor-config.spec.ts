import { test, expect } from '../fixtures/page-fixtures';

// Credentials are loaded from .env via dotenv (configured in playwright.config.ts)
const BASE_URL = process.env.BASE_URL ?? '';
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';

function maskUsername(username: string): string {
  return `${username.slice(0, 5)}*****`;
}

function maskPassword(): string {
  return '********';
}

test('TC09 - Verify every Vendor Config column filter opens its popover, and the Add/Edit Vendor form fields work correctly, without saving @smoke', async ({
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

    // Contracted feed: Brand -> Indication
    await vendorConfigPage.openFieldDropdown('Brand');
    await vendorConfigPage.selectFieldDropdownOption('OPZELURA');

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
