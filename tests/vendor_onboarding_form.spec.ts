import { test, expect } from '../fixtures/page-fixtures';
import { EXPECTED_COLUMNS } from '../pages/vendorOnboardingForm.page';

// Runs every test in this file headed (with a visible pause after each dropdown selection, in
// vendorOnboardingForm.page.ts) so each action and option change can be watched.
test.use({ headless: false });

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

/** Sidebar section labels and nav link titles expected for the Admin role, in on-screen order. */
const EXPECTED_SIDEBAR_NAV_ITEMS = [
  'Overview',
  'Operations Home',
  'Campaigns',
  'Vendor Onboarding Form',
  'Tactics',
  'Target Lists',
  'Delivery & Data',
  'Data Ingestion',
  'Reporting',
  'Engagement Report',
  'Error Report',
  'Administration',
  'Users',
  'Roles & Permissions',
  'Vendor Config',
  'Configuration',
];

test('TC03 - Verify the Vendor Onboarding Form table loads successfully and displays vendor data @smoke', async ({
  page,
  loginPage,
  vendorOnboardingFormPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify that, after logging in, the Vendor Onboarding Form page loads and its table displays vendor data.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and open the Vendor Onboarding Form page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await vendorOnboardingFormPage.goto();
  });

  await test.step('Wait for the page and table data to fully load', async () => {
    await vendorOnboardingFormPage.waitForTableLoaded();

    const isVisible = await vendorOnboardingFormPage.isTableVisible();
    expect(isVisible, 'Vendor Onboarding table is not displayed.').toBe(true);
  });

  await test.step('Table is populated with vendor data', async () => {
    await vendorOnboardingFormPage.assertTableHasData();

    const rowCount = await vendorOnboardingFormPage.getTableRowCount();
    expect(rowCount, 'Vendor Onboarding table has no rows.').toBeGreaterThan(0);

    richReport.fact('Vendor Onboarding Table', `Rows Rendered: ${rowCount}`);
    richReport.highlight(
      'Vendor Onboarding Form',
      { Result: `Table loaded successfully with ${rowCount} row(s) of data.` },
      'success',
    );

    // Screenshot captured only once the table has confirmed data, as evidence of a successful load.
    await richReport.screenshot(page, 'Vendor Onboarding Form - Table Loaded', { fullPage: false });
  });
});

test('TC12 - Verify the Vendor Onboarding Form table displays exactly the expected columns, in order @smoke', async ({
  page,
  loginPage,
  vendorOnboardingFormPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify that the Vendor Onboarding Form table displays exactly the expected columns, in the expected order - ' +
      'catches any column that is added, removed, renamed, or reordered. Runs as part of the daily smoke suite.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in and open the Vendor Onboarding Form page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await vendorOnboardingFormPage.goto();
  });

  await test.step('Table columns match the expected names and order', async () => {
    const actualColumns = await vendorOnboardingFormPage.getColumnHeaders();

    richReport.list('Expected Columns', EXPECTED_COLUMNS);
    richReport.list('Actual Columns', actualColumns);

    expect(
      actualColumns,
      `Vendor Onboarding column mismatch.\nExpected: [${EXPECTED_COLUMNS.join(', ')}]\nActual:   [${actualColumns.join(', ')}]`,
    ).toEqual(EXPECTED_COLUMNS);

    richReport.highlight(
      'Vendor Onboarding Columns',
      { Result: `Columns match the expected order: ${actualColumns.join(', ')}` },
      'success',
    );
    await richReport.screenshot(page, 'Vendor Onboarding Form - Columns Verified', { fullPage: false });
  });
});

test('TC13 - Verify the Admin sidebar navigation, Dark Mode toggle, and Collapse/Expand controls all work correctly @smoke', async ({
  page,
  loginPage,
  vendorOnboardingFormPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify that, after logging in as Admin and opening the Vendor Onboarding Form page, the left sidebar ' +
      'displays exactly the expected navigation sections and links in order, the Dark Mode toggle correctly ' +
      'switches the UI theme, and the Collapse/Expand button correctly resizes the sidebar.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await test.step('Log in as Admin and open the Vendor Onboarding Form page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await vendorOnboardingFormPage.goto();
  });

  await test.step('Sidebar navigation matches the expected sections and links, in order', async () => {
    const actualNavItems = await vendorOnboardingFormPage.getSidebarNavItems();

    richReport.list('Expected Sidebar Items', EXPECTED_SIDEBAR_NAV_ITEMS);
    richReport.list('Actual Sidebar Items', actualNavItems);

    expect(
      actualNavItems,
      `Admin sidebar navigation mismatch.\nExpected: [${EXPECTED_SIDEBAR_NAV_ITEMS.join(', ')}]\nActual:   [${actualNavItems.join(', ')}]`,
    ).toEqual(EXPECTED_SIDEBAR_NAV_ITEMS);

    richReport.highlight(
      'Admin Sidebar Navigation',
      { Result: `Sidebar matches the expected ${actualNavItems.length} sections/links, in order.` },
      'success',
    );
    await richReport.screenshot(page, 'Admin Sidebar Navigation - Verified', { fullPage: false });
  });

  await test.step('Dark Mode toggle switches the UI theme correctly', async () => {
    await vendorOnboardingFormPage.assertDarkModeToggleVisible();

    await vendorOnboardingFormPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Sidebar Controls - Theme Switched', { fullPage: false });

    await vendorOnboardingFormPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Sidebar Controls - Theme Restored', { fullPage: false });

    richReport.highlight('Dark Mode Toggle', { Result: 'Switching between Light and Dark themes updates the UI correctly.' }, 'success');
  });

  await test.step('Collapse/Expand sidebar button works correctly', async () => {
    const widthExpanded = await vendorOnboardingFormPage.getSidebarWidth();

    await vendorOnboardingFormPage.toggleSidebarCollapse();
    await vendorOnboardingFormPage.assertSidebarCollapsed(widthExpanded);
    await richReport.screenshot(page, 'Sidebar Controls - Collapsed', { fullPage: false });

    await vendorOnboardingFormPage.toggleSidebarCollapse();
    await vendorOnboardingFormPage.assertSidebarExpanded(widthExpanded);
    await richReport.screenshot(page, 'Sidebar Controls - Expanded', { fullPage: false });

    richReport.highlight('Sidebar Collapse/Expand', { Result: 'Collapsing and expanding the sidebar both work correctly.' }, 'success');
  });
});

test('TC14 - Verify the New RFP form mandatory fields, every dropdown option, dependent fields, and Add Another Sub-Tactic all work correctly, without saving @smoke', async ({
  page,
  loginPage,
  vendorOnboardingFormPage,
  richReport,
}) => {
  // Every dropdown option is opened, paused on, selected, and paused on again so it's easy to
  // watch on a headed run - across ~2 sub-tactic sections' worth of dropdowns, that adds up to
  // well over the suite's default 180s per-test timeout.
  test.setTimeout(600_000);

  richReport.scenario(
    'Verify that the New RFP form opens with its first section ("Sub-Tactic 1") already present, and that the ' +
      'form is validated field-by-field in the exact order it appears on screen - a field is filled the moment ' +
      'it\'s reached, and a dropdown has every one of its options selected and verified (including any dependent ' +
      'field/dropdown a specific option reveals) the moment it\'s reached, rather than filling every field first ' +
      'and checking dropdowns afterward. "Add Another Sub-Tactic" is then verified to add a working new section, ' +
      'whose fields and dropdowns are validated the same field-by-field way. No hardcoded field values or ' +
      'dropdown options are used, so this always works with whatever the form currently renders.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  // Proves Cancel never triggers a create-record request - the strongest possible evidence that
  // nothing gets saved, without needing to reload the (slow) submissions table to check row counts.
  const createRequests: string[] = [];
  page.on('request', (request) => {
    if (request.method() !== 'GET' && /rfp/i.test(request.url())) {
      createRequests.push(`${request.method()} ${request.url()}`);
    }
  });

  await test.step('Log in and open the New RFP form', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await vendorOnboardingFormPage.goto();
    await vendorOnboardingFormPage.openNewRfpForm();
    await vendorOnboardingFormPage.assertSubmitButtonPresent();
  });

  await test.step('"Sub-Tactic 1" is present by default', async () => {
    await vendorOnboardingFormPage.assertSubTacticOnePresent();
  });

  let firstPass: Awaited<ReturnType<typeof vendorOnboardingFormPage.validateFormFieldsInOrder>> | undefined;

  await test.step('"Sub-Tactic 1" is validated field-by-field, in the order fields and dropdowns appear on screen', async () => {
    firstPass = await vendorOnboardingFormPage.validateFormFieldsInOrder();
    expect(firstPass.filledFieldNames.length, 'No fillable fields were found on the New RFP form.').toBeGreaterThan(0);
    expect(Object.keys(firstPass.dropdownResults).length, 'No dropdowns were found on the New RFP form.').toBeGreaterThan(0);

    richReport.list('Fields Filled', firstPass.filledFieldNames);
    for (const [name, result] of Object.entries(firstPass.dropdownResults)) {
      richReport.fact(`Dropdown '${name}'`, result.options.join(', '));
      for (const [option, dependents] of Object.entries(result.dependentFieldsByOption)) {
        if (dependents.length > 0) {
          richReport.fact(`  '${name}' = '${option}' revealed`, dependents.join(', '));
        }
      }
    }
  });

  richReport.highlight(
    'New RFP Form - Sub-Tactic 1',
    { Result: 'All fields, dropdowns, and dropdown-dependent fields were validated in on-screen order and accept valid input.' },
    'success',
  );
  await richReport.screenshot(page, 'New RFP Form - Sub-Tactic 1 Filled', { fullPage: true });

  await test.step('"Add Another Sub-Tactic" adds a new section successfully', async () => {
    const newHeading = await vendorOnboardingFormPage.addAnotherSubTactic();
    richReport.fact('Add Another Sub-Tactic', `New section added: '${newHeading}'`);
    richReport.highlight('Add Another Sub-Tactic', { Result: `'${newHeading}' section was added successfully.` }, 'success');
    await richReport.screenshot(page, 'New RFP Form - Sub-Tactic Added', { fullPage: true });
  });

  await test.step('The newly added Sub-Tactic section is validated field-by-field the same way', async () => {
    const secondPass = await vendorOnboardingFormPage.validateFormFieldsInOrder(firstPass?.processedNames);
    expect(secondPass.filledFieldNames.length, 'No new fillable fields were found after adding another sub-tactic.').toBeGreaterThan(0);
    expect(Object.keys(secondPass.dropdownResults).length, 'No new dropdowns were found after adding another sub-tactic.').toBeGreaterThan(0);

    richReport.list('Added Sub-Tactic - Fields Filled', secondPass.filledFieldNames);
    for (const [name, result] of Object.entries(secondPass.dropdownResults)) {
      richReport.fact(`Added Sub-Tactic Dropdown '${name}'`, result.options.join(', '));
      for (const [option, dependents] of Object.entries(result.dependentFieldsByOption)) {
        if (dependents.length > 0) {
          richReport.fact(`  '${name}' = '${option}' revealed`, dependents.join(', '));
        }
      }
    }

    richReport.highlight(
      'New RFP Form - Added Sub-Tactic',
      { Result: 'The added section\'s fields, dropdowns, and dropdown-dependent fields were validated in on-screen order and accept valid input.' },
      'success',
    );
    await richReport.screenshot(page, 'New RFP Form - Added Sub-Tactic Filled', { fullPage: true });
  });

  await test.step('Cancel closes the form without creating a record', async () => {
    await vendorOnboardingFormPage.cancelNewRfpForm();

    expect(
      createRequests,
      `Cancelling the New RFP form should never send a create request, but observed: [${createRequests.join(', ')}]`,
    ).toEqual([]);

    richReport.highlight('New RFP Form - Cancel', { Result: 'Form closed via Cancel with no create-record request sent.' }, 'success');
  });
});
