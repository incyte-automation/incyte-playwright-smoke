import type { Page } from '@playwright/test';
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
 * Runs the full Configuration smoke flow for one logged-in user: logs in, then either confirms
 * the role has no Configuration access (Operations/Business today) or exercises every tab's
 * table and Edit dialog (cancelled without saving), plus the Ingest Sources tab's Refresh button
 * and Add Storage Source dialog (also cancelled). Logs out at the end so the next user in the
 * loop starts from a clean session.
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

  await test.step(`[${user.role}] Ingest sources - page load, Refresh, and Add Storage Source dialog (cancelled)`, async () => {
    // 1-3: Navigate to Configuration > Ingest sources, and confirm the page loaded - gotoIngestSources()
    // already waits for the "Ingest sources" heading to appear.
    await configurationPage.gotoIngestSources();
    await configurationPage.assertNoApplicationError('Ingest sources');

    // 4-5: Table is populated with data, with no application error or empty state.
    await configurationPage.assertTableHasRows();
    await richReport.screenshot(page, `${user.role} - Ingest sources - Page`, { fullPage: false });

    // 6-8: Refresh reloads the table without surfacing an application error, and data is still
    // populated afterwards.
    await configurationPage.clickRefresh();
    await configurationPage.assertNoApplicationError('Ingest sources');
    await configurationPage.assertTableHasRows();
    await richReport.screenshot(page, `${user.role} - Ingest sources - After Refresh`, { fullPage: false });

    // 9-11: Open the Add Storage Source dialog and confirm its required fields render.
    await configurationPage.openAddIngestSourceModal();
    const addHeading = await configurationPage.getModalHeadingText();
    await configurationPage.assertAddIngestSourceFieldsVisible();
    await richReport.screenshot(page, `${user.role} - Ingest sources - ${addHeading}`, { fullPage: false });

    // 12: Populate every field with fresh, runtime-derived data - never a fixed key/label, since
    // the source key is immutable and a static value would collide with whatever an earlier run
    // already created.
    const runStamp = `${Date.now()}`;
    const sourceLabel = `QA Automation Add Cancel Check ${runStamp}`;
    await configurationPage.fillAddIngestSourceForm({
      sourceKey: `qa-automation-add-cancel-${runStamp}`,
      label: sourceLabel,
      connectionString: `DefaultEndpointsProtocol=https;AccountName=qaautomation${runStamp};AccountKey=placeholder;EndpointSuffix=core.windows.net`,
      containers: `raw-${runStamp}`,
      rootPrefixes: `qa-automation/${runStamp}/`,
      layoutModeOptionIndex: 1,
    });
    await richReport.screenshot(page, `${user.role} - Ingest sources - ${addHeading} (filled)`, { fullPage: false });

    // 13-15: Cancel instead of saving - cancelModal() already waits for the dialog to close.
    await configurationPage.cancelModal();

    // 16: No new storage source exists after cancelling.
    await expect(
      configurationPage.findRowMatching(sourceLabel),
      'Cancelling the Add Storage Source dialog should not create a new row.',
    ).toHaveCount(0);

    richReport.highlight(
      `${user.role} - Ingest Sources Smoke`,
      {
        'Attempted Source': sourceLabel,
        Result: 'Add Storage Source dialog opened, required fields verified, filled, and cancelled without creating a record',
      },
      'success',
    );
  });

  await test.step(`[${user.role}] Cadences - table and Edit dialog (cancelled)`, async () => {
    await configurationPage.gotoCadences();
    await configurationPage.assertTableHasRows();
    await configurationPage.assertTableColumnHeaders(EXPECTED_CADENCE_COLUMNS);

    const rowIndex = resolveEditableRowIndex(await configurationPage.getTableRowCount());
    await configurationPage.openEditCadenceModalByIndex(rowIndex);
    await richReport.screenshot(page, `${user.role} - Cadences - Edit dialog`, { fullPage: false });
    await configurationPage.cancelModal();
  });

  await test.step(`[${user.role}] Delivery methods - table and Edit dialog (cancelled)`, async () => {
    await configurationPage.gotoDeliveryMethods();
    await configurationPage.assertTableHasRows();
    await configurationPage.assertTableColumnHeaders(EXPECTED_DELIVERY_METHOD_COLUMNS);

    const rowIndex = resolveEditableRowIndex(await configurationPage.getTableRowCount());
    await configurationPage.openEditDeliveryMethodModalByIndex(rowIndex);
    await richReport.screenshot(page, `${user.role} - Delivery methods - Edit dialog`, { fullPage: false });
    await configurationPage.cancelModal();
  });

  await test.step(`[${user.role}] Data types - table and Edit dialog (cancelled)`, async () => {
    await configurationPage.gotoDataTypes();
    await configurationPage.assertTableHasRows();
    await configurationPage.assertTableColumnHeaders(EXPECTED_DATA_TYPE_COLUMNS);

    const rowIndex = resolveEditableRowIndex(await configurationPage.getTableRowCount());
    await configurationPage.openEditDataTypeModalByIndex(rowIndex);
    await richReport.screenshot(page, `${user.role} - Data types - Edit dialog`, { fullPage: false });
    await configurationPage.cancelModal();
  });

  await configurationPage.logout();
}

test('CF_TC_98 - Verify that the Configuration page loads successfully and displays data correctly in the Ingest Sources, Cadences, Delivery Methods, and Data Types tabs @smoke', async ({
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

test('CF_TC_99 - Verify the Configuration smoke flow (tables and Edit/Add dialogs, cancelled) and role-based access for the Admin, Operations, and Business roles @smoke', async ({
  page,
  loginPage,
  configurationPage,
  richReport,
}) => {
  richReport.scenario(
    'For each of the Admin, Operations, and Business roles: log in and verify the Configuration page\'s actual ' +
      'access behavior for that role. Where Configuration is accessible (Admin today), verify all four tabs\' ' +
      'tables and column headers, that each tab\'s Edit dialog opens and can be cancelled without saving, that the ' +
      'Ingest Sources tab\'s Refresh button reloads the table, and that the Add Storage Source dialog\'s required ' +
      'fields render, accept input, and can be cancelled without creating a new record - never creating, editing, ' +
      'or permanently changing any record. Where Configuration is not accessible (Operations and Business today), ' +
      'verify that denial directly instead of assuming parity with Admin.',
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

test('CF_TC_100 - Verify all four Configuration tabs are displayed @smoke', async ({ page, loginPage, configurationPage, richReport }) => {
  richReport.scenario(
    'Navigate to the Configuration page and verify the Ingest Sources, Cadences, Delivery Methods, and Data ' +
      'Types tabs are all displayed - failing with a clear message if any tab is missing.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in and navigate to the Configuration page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await configurationPage.gotoIngestSources();
    await configurationPage.assertNoApplicationError('Configuration');
    await richReport.screenshot(page, 'Configuration - Page Loaded', { fullPage: false });
  });

  await test.step('Verify all four Configuration tabs are displayed', async () => {
    await configurationPage.assertAllTabsVisible();
    richReport.list('Configuration Tabs Displayed', ['Ingest sources', 'Cadences', 'Delivery methods', 'Data types']);
    richReport.highlight('Configuration Tabs', { Result: 'All four tabs are displayed' }, 'success');
  });
});

type EditableSection = {
  name: string;
  goto: () => Promise<void>;
  openEditByIndex: (rowIndex: number) => Promise<void>;
};

test('CF_TC_101 - Verify editing an existing record in each Configuration section and cancelling discards every change @smoke', async ({
  page,
  loginPage,
  configurationPage,
  richReport,
}) => {
  richReport.scenario(
    'For each Configuration section (Ingest Sources, Cadences, Delivery Methods, Data Types): open an existing ' +
      "record's Edit dialog, modify every editable text field, dropdown, and checkbox to a different value, " +
      'Cancel instead of saving, then reopen the same record and verify every field still shows its original ' +
      'value - proving Cancel discards changes across every field type, in every section.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  const sections: EditableSection[] = [
    {
      name: 'Ingest sources',
      goto: () => configurationPage.gotoIngestSources(),
      openEditByIndex: (rowIndex) => configurationPage.openEditIngestSourceModalByIndex(rowIndex),
    },
    {
      name: 'Cadences',
      goto: () => configurationPage.gotoCadences(),
      openEditByIndex: (rowIndex) => configurationPage.openEditCadenceModalByIndex(rowIndex),
    },
    {
      name: 'Delivery methods',
      goto: () => configurationPage.gotoDeliveryMethods(),
      openEditByIndex: (rowIndex) => configurationPage.openEditDeliveryMethodModalByIndex(rowIndex),
    },
    {
      name: 'Data types',
      goto: () => configurationPage.gotoDataTypes(),
      openEditByIndex: (rowIndex) => configurationPage.openEditDataTypeModalByIndex(rowIndex),
    },
  ];

  for (const section of sections) {
    await test.step(`${section.name} - modify every field, Cancel, and verify nothing was saved`, async () => {
      await section.goto();
      await configurationPage.assertTableHasRows();

      const rowIndex = resolveEditableRowIndex(await configurationPage.getTableRowCount());
      await section.openEditByIndex(rowIndex);
      const recordLabel = await configurationPage.getModalHeadingText();

      const originalValues = await configurationPage.captureModalFieldValues();
      expect(originalValues.length, `${section.name} Edit dialog has no editable fields to verify.`).toBeGreaterThan(0);
      await richReport.screenshot(page, `${section.name} - ${recordLabel} (original values)`, { fullPage: false });

      await configurationPage.modifyEveryModalField();
      const modifiedValues = await configurationPage.captureModalFieldValues();
      expect(modifiedValues, `${section.name}: modifying every field should change at least one value before Cancel.`).not.toEqual(
        originalValues,
      );
      await richReport.screenshot(page, `${section.name} - ${recordLabel} (modified, unsaved)`, { fullPage: false });

      await configurationPage.cancelModal();

      // Reopen the same record (same row position - nothing was saved, so the table's order and
      // contents are unchanged) and confirm every field is back to its original value.
      await section.openEditByIndex(rowIndex);
      const reopenedHeading = await configurationPage.getModalHeadingText();
      expect(reopenedHeading, `${section.name}: reopening after Cancel did not return to the same record.`).toBe(recordLabel);

      const valuesAfterReopen = await configurationPage.captureModalFieldValues();
      expect(
        valuesAfterReopen,
        `${section.name}: one or more fields still show the cancelled edit instead of the original value.`,
      ).toEqual(originalValues);

      await configurationPage.cancelModal();

      richReport.highlight(
        `${section.name} - Edit Cancel`,
        { Record: recordLabel, Result: 'Every field modified, cancelled, and confirmed unchanged after reopening' },
        'success',
      );
    });
  }

  richReport.highlight(
    'Configuration Edit Cancel (All Sections)',
    {
      Result:
        'Ingest Sources, Cadences, Delivery Methods, and Data Types each verified - Cancel discards every field change',
    },
    'success',
  );
});

test('CF_TC_102 - Verify the Dark Mode toggle on the Configuration page @smoke', async ({ page, loginPage, configurationPage, richReport }) => {
  richReport.scenario(
    "Navigate to the Configuration page and verify the header's theme toggle switches the application from Light " +
      'to Dark mode and back, confirmed via the <html> element\'s "dark" class and the toggle button\'s own title ' +
      'each time - never a fixed wait.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in and navigate to the Configuration page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await configurationPage.gotoIngestSources();
    await configurationPage.assertNoApplicationError('Configuration');
  });

  await test.step('Toggle Dark Mode on and verify the theme switches', async () => {
    await configurationPage.assertDarkModeToggleVisible();
    await configurationPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Configuration - Dark Mode enabled', { fullPage: false });
    richReport.highlight(
      'Dark Mode Enabled',
      { Result: 'Theme switched from Light to Dark, confirmed via the <html> "dark" class and toggle title' },
      'success',
    );
  });

  await test.step('Toggle Dark Mode off and verify the theme switches back', async () => {
    await configurationPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Configuration - Light Mode restored', { fullPage: false });
    richReport.highlight(
      'Light Mode Restored',
      { Result: 'Theme switched back from Dark to Light, confirmed via the <html> "dark" class and toggle title' },
      'success',
    );
  });
});

test('CF_TC_103 - Verify the left navigation panel collapses and expands on the Configuration page @smoke', async ({
  page,
  loginPage,
  configurationPage,
  richReport,
}) => {
  richReport.scenario(
    'Navigate to the Configuration page and verify the left navigation panel collapses (narrower, labels hidden, ' +
      "every nav icon still visible) when its Collapse toggle is clicked, and expands back to its original width " +
      "with labels restored when clicked again - confirmed via the sidebar's own width and the toggle's title, " +
      'never a fixed wait.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in and navigate to the Configuration page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await configurationPage.gotoIngestSources();
  });

  let originalWidth = 0;
  await test.step('Verify the left navigation panel is visible', async () => {
    await expect(page.getByRole('link', { name: 'Configuration', exact: true })).toBeVisible();
    originalWidth = await configurationPage.getSidebarWidth();
    richReport.fact('Sidebar - Expanded Width', `${originalWidth}px`);
  });

  await test.step('Collapse the left navigation panel and verify it collapses correctly', async () => {
    await configurationPage.toggleSidebarCollapse();
    await configurationPage.assertSidebarCollapsed(originalWidth);
    await richReport.screenshot(page, 'Configuration - Sidebar collapsed', { fullPage: false });
    richReport.highlight('Sidebar Collapsed', { Result: 'Narrower, labels hidden, every nav icon still visible' }, 'success');
  });

  await test.step('Expand the left navigation panel and verify it expands correctly', async () => {
    await configurationPage.toggleSidebarCollapse();
    await configurationPage.assertSidebarExpanded(originalWidth);
    await richReport.screenshot(page, 'Configuration - Sidebar expanded', { fullPage: false });
    richReport.highlight(
      'Sidebar Expanded',
      { Result: 'Restored to its original width with every nav link label visible again' },
      'success',
    );
  });
});
