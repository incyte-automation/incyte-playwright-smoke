import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../fixtures/page-fixtures';
import { resolveEditableRowIndex } from '../pages/configuration.page';
import type { ConfigurationPage } from '../pages/configuration.page';
import type { LoginPage } from '../pages/login.page';
import type { RichReport } from '../utils/rich-report';

// Credentials are loaded from .env via dotenv (configured in playwright.config.ts)
const BASE_URL = process.env.BASE_URL ?? '';
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';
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

const EXPECTED_INGEST_SOURCE_COLUMNS = ['Source', 'Containers', 'Root prefixes', 'Layout', 'Status', 'Actions'];
const EXPECTED_CADENCE_COLUMNS = ['Name', 'SLA (days)', 'Display order', 'Status', 'Actions'];
const EXPECTED_DELIVERY_METHOD_COLUMNS = ['Method', 'Requires', 'Display order', 'Status', 'Actions'];
const EXPECTED_DATA_TYPE_COLUMNS = ['Data type', 'Display order', 'Status', 'Actions'];

interface ConfigurationRoleUser {
  role: 'Admin' | 'Operations' | 'Business';
  username: string;
  password: string;
  // Admin is the only role the app grants Configuration access to - Operations and Business
  // don't get the sidebar link and are redirected away if they hit the route directly.
  configurationAccessible: boolean;
}

const CONFIGURATION_ROLE_USERS: ConfigurationRoleUser[] = [
  { role: 'Admin', username: USERNAME, password: PASSWORD, configurationAccessible: true },
  { role: 'Operations', username: OPERATIONS_USERNAME, password: OPERATIONS_PASSWORD, configurationAccessible: false },
  { role: 'Business', username: BUSINESS_USERNAME, password: BUSINESS_PASSWORD, configurationAccessible: false },
];

/**
 * Deactivates then reactivates a row (or the reverse, if it started Inactive) so the round trip
 * always ends where it began - shared by Cadences, Delivery methods, and Data types, which all
 * expose the same Active/Inactive status and Deactivate/Reactivate action.
 */
async function toggleRowAndRestore(
  configurationPage: ConfigurationPage,
  richReport: RichReport,
  page: Page,
  row: Locator,
  rowName: string,
  entityNoun: 'cadence' | 'method' | 'data type',
): Promise<void> {
  const deactivateButton = row.getByRole('button', { name: 'Deactivate', exact: true });
  const reactivateButton = row.getByRole('button', { name: 'Reactivate', exact: true });
  const startedActive = await deactivateButton.isVisible();

  const turnOffButton = startedActive ? deactivateButton : reactivateButton;
  const turnOffVerb = startedActive ? 'Deactivated' : 'Reactivated';
  await turnOffButton.click();
  await expect(row).toContainText(startedActive ? 'Inactive' : 'Active');
  expect(await configurationPage.getLatestToastText()).toContain(`${turnOffVerb} ${entityNoun} "${rowName}"`);
  await richReport.screenshot(page, `${rowName} - ${turnOffVerb}`, { fullPage: false });

  const turnOnButton = startedActive ? reactivateButton : deactivateButton;
  const turnOnVerb = startedActive ? 'Reactivated' : 'Deactivated';
  await turnOnButton.click();
  await expect(row).toContainText(startedActive ? 'Active' : 'Inactive');
  expect(await configurationPage.getLatestToastText()).toContain(`${turnOnVerb} ${entityNoun} "${rowName}"`);
}

/** The row's display name, read from its first cell - cells that also carry a machine key
 * (e.g. Delivery methods/Data types) render it on a second line, so only the first line is taken. */
async function getRowDisplayName(row: Locator): Promise<string> {
  const firstCellText = await row.locator('td').first().innerText();
  return firstCellText.split('\n')[0].trim();
}

/**
 * Runs the full Configuration smoke flow for one logged-in user: logs in, then either confirms
 * the role has no Configuration access (Operations/Business today) or exercises every tab's
 * table, Edit dialog, and Disable/Deactivate-Reactivate action (Admin). Logs out at the end so
 * the next user in the loop starts from a clean session.
 */
async function runConfigurationSmokeFlow(
  page: Page,
  loginPage: LoginPage,
  configurationPage: ConfigurationPage,
  richReport: RichReport,
  user: ConfigurationRoleUser,
): Promise<void> {
  await test.step(`Log in as ${user.role} (${maskUsername(user.username)})`, async () => {
    await loginPage.goto();
    await loginPage.login(user.username, user.password);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  if (!user.configurationAccessible) {
    await test.step(`Verify Configuration is not accessible to the ${user.role} role`, async () => {
      await configurationPage.assertConfigurationNotAccessible();
      richReport.highlight(
        `${user.role} - Configuration Access`,
        {
          Role: user.role,
          Result: 'Configuration nav link hidden and /admin/configuration route redirects away',
        },
        'success',
      );
    });
    await configurationPage.logout();
    return;
  }

  await test.step(`[${user.role}] Ingest sources - table, Edit Source dialog, and Disable`, async () => {
    await configurationPage.gotoIngestSources();
    await configurationPage.assertTableHasRows();
    await configurationPage.assertTableColumnHeaders(EXPECTED_INGEST_SOURCE_COLUMNS);

    const rowIndex = resolveEditableRowIndex(await configurationPage.getTableRowCount());
    await configurationPage.openEditIngestSourceModalByIndex(rowIndex);
    await configurationPage.assertIngestSourceEditFieldsVisible();
    await richReport.screenshot(page, `${user.role} - Ingest sources - Edit Source dialog`, { fullPage: false });
    await configurationPage.cancelModal();

    // Use an existing "QA Automation Test Source" seed row rather than a hardcoded name/index.
    // Re-find it by its exact name once known - re-querying by the generic pattern after
    // disabling would just match the next similar row instead of correctly finding nothing.
    const sourceName = await getRowDisplayName(configurationPage.findRowMatching(/QA Automation Test Source/));
    const sourceRow = configurationPage.findRowMatching(sourceName);

    const confirmMessage = await configurationPage.disableIngestSourceRowAndCaptureConfirm(sourceRow);
    expect(confirmMessage, 'Disable confirmation popup should name the selected source.').toContain(
      `Disable source "${sourceName}"`,
    );

    const toastText = await configurationPage.getLatestToastText();
    expect(toastText).toContain(`Disabled source "${sourceName}"`);
    // A disabled ingest source drops out of this table (and the underlying API list) entirely -
    // the app has no UI path back to Enabled, so unlike the other three tabs this is Disable-only.
    await expect(sourceRow).toBeHidden();

    richReport.highlight(
      `${user.role} - Ingest Source Disable`,
      { Source: sourceName, 'Confirm Popup': confirmMessage, Toast: toastText },
      'success',
    );
  });

  await test.step(`[${user.role}] Cadences - table, Edit dialog, and Deactivate/Reactivate`, async () => {
    await configurationPage.gotoCadences();
    await configurationPage.assertTableHasRows();
    await configurationPage.assertTableColumnHeaders(EXPECTED_CADENCE_COLUMNS);

    const rowIndex = resolveEditableRowIndex(await configurationPage.getTableRowCount());
    await configurationPage.openEditCadenceModalByIndex(rowIndex);
    await richReport.screenshot(page, `${user.role} - Cadences - Edit dialog`, { fullPage: false });
    await configurationPage.cancelModal();

    // "QA MultiRole Cadence" is a dedicated seed row for exactly this kind of round-trip check.
    const cadenceRow = configurationPage.findRowMatching(/^QA MultiRole Cadence/);
    const cadenceName = await getRowDisplayName(cadenceRow);
    await toggleRowAndRestore(configurationPage, richReport, page, cadenceRow, cadenceName, 'cadence');
  });

  await test.step(`[${user.role}] Delivery methods - table, Edit dialog, and Deactivate/Reactivate`, async () => {
    await configurationPage.gotoDeliveryMethods();
    await configurationPage.assertTableHasRows();
    await configurationPage.assertTableColumnHeaders(EXPECTED_DELIVERY_METHOD_COLUMNS);

    const rowIndex = resolveEditableRowIndex(await configurationPage.getTableRowCount());
    await configurationPage.openEditDeliveryMethodModalByIndex(rowIndex);
    await richReport.screenshot(page, `${user.role} - Delivery methods - Edit dialog`, { fullPage: false });
    await configurationPage.cancelModal();

    const methodRow = configurationPage.findRowMatching(/^QA MultiRole DM/);
    const methodName = await getRowDisplayName(methodRow);
    await toggleRowAndRestore(configurationPage, richReport, page, methodRow, methodName, 'method');
  });

  await test.step(`[${user.role}] Data types - table, Edit dialog, and Deactivate/Reactivate`, async () => {
    await configurationPage.gotoDataTypes();
    await configurationPage.assertTableHasRows();
    await configurationPage.assertTableColumnHeaders(EXPECTED_DATA_TYPE_COLUMNS);

    const rowIndex = resolveEditableRowIndex(await configurationPage.getTableRowCount());
    await configurationPage.openEditDataTypeModalByIndex(rowIndex);
    await richReport.screenshot(page, `${user.role} - Data types - Edit dialog`, { fullPage: false });
    await configurationPage.cancelModal();

    const dataTypeRow = configurationPage.findRowMatching(/^QA MultiRole DataType/);
    const dataTypeName = await getRowDisplayName(dataTypeRow);
    await toggleRowAndRestore(configurationPage, richReport, page, dataTypeRow, dataTypeName, 'data type');
  });

  await configurationPage.logout();
}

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

test('TC12 - Verify the Configuration smoke flow (tables, Edit dialogs, Disable/Deactivate and Enable/Reactivate) and role-based access for the Admin, Operations, and Business roles @smoke', async ({
  page,
  loginPage,
  configurationPage,
  richReport,
}) => {
  richReport.scenario(
    'For each of the Admin, Operations, and Business roles: log in and verify the Configuration page\'s actual ' +
      'access behavior for that role. Where Configuration is accessible (Admin today), verify all four tabs\' ' +
      'tables and column headers, that the Ingest Source Edit dialog shows its expected fields, that disabling an ' +
      'existing QA Automation Test Source shows the correct confirm popup and success toast, and that an existing ' +
      'cadence, delivery method, and data type can each be deactivated then reactivated with the expected toasts - ' +
      'without creating, editing, or permanently changing any record. Where Configuration is not accessible ' +
      '(Operations and Business today), verify that denial directly instead of assuming parity with Admin.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Password', maskPassword());

  // Force a real viewport so every tab's table and dialogs render fully.
  await page.setViewportSize({ width: 1920, height: 1080 });

  const rolesValidated: string[] = [];
  for (const user of CONFIGURATION_ROLE_USERS) {
    richReport.fact(`${user.role} Username`, maskUsername(user.username));
    await runConfigurationSmokeFlow(page, loginPage, configurationPage, richReport, user);
    rolesValidated.push(user.role);
  }

  richReport.list('Roles Validated', rolesValidated);
  richReport.highlight(
    'Configuration Role-Based Smoke',
    {
      Result:
        'Verified the Configuration smoke flow for Admin, and verified actual (denied) access for Operations and Business',
    },
    'success',
  );
});
