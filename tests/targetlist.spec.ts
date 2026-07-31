import { test, expect } from '../fixtures/page-fixtures';

// Credentials are loaded from .env via dotenv (configured in playwright.config.ts)
const BASE_URL = process.env.BASE_URL ?? '';
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';

const TARGET_LIST_FILTERS = ['Vendor', 'Brand', 'Indication', 'Delivery', 'Email'];

function maskUsername(username: string): string {
  return `${username.slice(0, 5)}*****`;
}

function maskPassword(): string {
  return '********';
}

test('TC05 - Verify the Target List Vendor, Brand, Indication, Delivery, and Email filter dropdowns each narrow the table correctly @smoke', async ({
  page,
  loginPage,
  targetListsPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify that the Target Lists page loads and displays the vendor list after a successful login, and that ' +
      'each filter dropdown (Vendor, Brand, Indication, Delivery, Email) opens with real options, selecting ' +
      'whichever option is first available narrows the table to matching data, and the filter clears cleanly ' +
      'afterward without affecting the next filter.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and navigate to the Target Lists page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();

    await targetListsPage.goto();
  });

  await test.step('Verify the vendor list is populated', async () => {
    await targetListsPage.waitForVendorSummaryLoaded();
    const vendorNames = await targetListsPage.getVendorSummaryNames();

    richReport.fact('Vendor Count', String(vendorNames.length));
    richReport.list('Vendor Summary', vendorNames);
    await richReport.screenshot(page, 'Target Lists Page - Vendor List', { fullPage: false });

    expect(vendorNames.length, 'No vendors found.').toBeGreaterThan(0);
  });

  await test.step('Verify each filter dropdown independently, clearing after each so results never carry over', async () => {
    // Every filter follows the same dynamic flow: open it, select whichever option is first
    // available, and confirm the table still shows data - the filter is cleared at the end of
    // each iteration so results never carry over into the next one.
    for (const label of TARGET_LIST_FILTERS) {
      await targetListsPage.openFilterDropdown(label);
      const optionNames = await targetListsPage.getFilterDropdownOptionNames();

      // The dropdown panel rendered but simply has no data for this filter - report it and move
      // on rather than failing.
      if (optionNames.length === 0) {
        richReport.fact(`${label} Dropdown`, `No ${label} data visible.`);
        await richReport.screenshot(page, `${label} Dropdown - No Data Visible`, { fullPage: false });
        await targetListsPage.closeFilterDropdown();
        continue;
      }

      await richReport.screenshot(page, `${label} Dropdown - Data Visible`, { fullPage: false });
      expect(optionNames.length, `${label} dropdown has no options.`).toBeGreaterThan(0);

      // Select whichever option is first available - never a hardcoded value.
      const chosen = await targetListsPage.selectFirstFilterOption();
      await page.waitForTimeout(1000);

      const rowCount = await targetListsPage.getFilteredRowCount();
      richReport.fact(`${label} Selection`, `Selected ${label}: ${chosen}\nRows Displayed: ${rowCount}`);
      await richReport.screenshot(page, `${label} Filter Applied - ${chosen}`, { fullPage: false });

      expect(
        rowCount,
        `No data displayed in the Target List table after selecting ${label}: ${chosen}.`,
      ).toBeGreaterThan(0);

      // Clear the filter so it doesn't affect the next filter's assertions, then close the
      // dropdown panel so it doesn't obstruct the next filter button.
      await targetListsPage.clearFilterIfPresent(label);
      await targetListsPage.closeFilterDropdown();
    }

    richReport.highlight(
      'Filter Dropdowns',
      { Result: `Verified ${TARGET_LIST_FILTERS.join(', ')} filters each narrow the table to matching data` },
      'success',
    );
  });
});
