import { test, expect } from '../fixtures/page-fixtures';
import { resolveEditableRowIndex } from '../pages/configuration.page';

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

const EXPECTED_INGEST_SOURCE_COLUMNS = ['Source', 'Containers', 'Root prefixes', 'Layout', 'Status', 'Actions'];
const EXPECTED_CADENCE_COLUMNS = ['Name', 'SLA (days)', 'Display order', 'Status', 'Actions'];
const EXPECTED_DELIVERY_METHOD_COLUMNS = ['Method', 'Requires', 'Display order', 'Status', 'Actions'];
const EXPECTED_DATA_TYPE_COLUMNS = ['Data type', 'Display order', 'Status', 'Actions'];

test('TC10 - Verify that the Configuration page loads successfully and displays data correctly in the Ingest Sources, Cadences, Delivery Methods, and Data Types tabs @smoke', async ({
  page,
  loginPage,
  configurationPage,
  richReport,
}) => {
  richReport.scenario(
    'Navigate to the Configuration page and verify that data is displayed correctly (rows present and column ' +
      'headers correct) in the Ingest Sources, Cadences, Delivery Methods, and Data Types tabs, and that each ' +
      "tab's Edit (2nd row, or the 1st if only one exists) and Add dialogs open and can be cancelled without saving.",
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  // Force a real viewport so every tab's table and dialogs render fully.
  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  type TabCheck = {
    name: string;
    goto: () => Promise<void>;
    expectedColumns: string[];
    openEditByIndex: (rowIndex: number) => Promise<void>;
    openAdd: () => Promise<void>;
  };

  const tabs: TabCheck[] = [
    {
      name: 'Ingest sources',
      goto: () => configurationPage.gotoIngestSources(),
      expectedColumns: EXPECTED_INGEST_SOURCE_COLUMNS,
      openEditByIndex: (rowIndex) => configurationPage.openEditIngestSourceModalByIndex(rowIndex),
      openAdd: () => configurationPage.openAddIngestSourceModal(),
    },
    {
      name: 'Cadences',
      goto: () => configurationPage.gotoCadences(),
      expectedColumns: EXPECTED_CADENCE_COLUMNS,
      openEditByIndex: (rowIndex) => configurationPage.openEditCadenceModalByIndex(rowIndex),
      openAdd: () => configurationPage.openAddCadenceModal(),
    },
    {
      name: 'Delivery methods',
      goto: () => configurationPage.gotoDeliveryMethods(),
      expectedColumns: EXPECTED_DELIVERY_METHOD_COLUMNS,
      openEditByIndex: (rowIndex) => configurationPage.openEditDeliveryMethodModalByIndex(rowIndex),
      openAdd: () => configurationPage.openAddDeliveryMethodModal(),
    },
    {
      name: 'Data types',
      goto: () => configurationPage.gotoDataTypes(),
      expectedColumns: EXPECTED_DATA_TYPE_COLUMNS,
      openEditByIndex: (rowIndex) => configurationPage.openEditDataTypeModalByIndex(rowIndex),
      openAdd: () => configurationPage.openAddDataTypeModal(),
    },
  ];

  const verifiedTabs: string[] = [];

  for (const tab of tabs) {
    await test.step(`Verify the ${tab.name} tab: page loads, Edit (2nd row) and Add dialogs`, async () => {
      // -----------------------------
      // Tab page - table is populated with the expected columns
      // -----------------------------
      await tab.goto();
      await configurationPage.assertTableHasRows();
      await configurationPage.assertTableColumnHeaders(tab.expectedColumns);
      await richReport.screenshot(page, `${tab.name} - Page`, { fullPage: false });

      // -----------------------------
      // Edit (second row, or the first if the tab only has one)
      // -----------------------------
      const rowCount = await configurationPage.getTableRowCount();
      const rowIndex = resolveEditableRowIndex(rowCount);
      await tab.openEditByIndex(rowIndex);

      const editHeading = await configurationPage.getModalHeadingText();
      await richReport.screenshot(page, `${tab.name} - ${editHeading}`, { fullPage: false });

      // Close without saving - this test only verifies the dialogs open, not
      // that edits/additions persist.
      await configurationPage.cancelModal();

      // -----------------------------
      // Add - the button/dialog differ per tab (e.g. Delivery methods' "Add
      // method" button opens a dialog titled "Add delivery method"), so the
      // heading used in the screenshot caption is read live rather than hardcoded.
      // -----------------------------
      await tab.openAdd();

      const addHeading = await configurationPage.getModalHeadingText();
      await richReport.screenshot(page, `${tab.name} - ${addHeading}`, { fullPage: false });

      await configurationPage.cancelModal();

      verifiedTabs.push(tab.name);
    });
  }

  richReport.list('Configuration Tabs Verified', verifiedTabs);
  richReport.highlight(
    'Configuration Page',
    { Result: 'Verified page, Edit (2nd row), and Add dialogs for all Configuration tabs' },
    'success',
  );
});
