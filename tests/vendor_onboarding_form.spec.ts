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

// Kept fully upper-case when humanizing a field name (e.g. "mlrApproval" -> "MLR Approval",
// not "Mlr Approval") - these are the abbreviations the form itself uses.
const ACRONYMS = new Set(['id', 'url', 'mlr', 'pld', 'cpe', 'cpm', 'rfp', 'hcp', 'dtc']);
// Kept lower-case when they're not the first word (e.g. "Length of Development", not "Length Of
// Development") - standard title-case connector words.
const MINOR_WORDS = new Set(['of', 'and', 'the', 'to', 'for', 'in', 'on']);

/**
 * Turns a form field's raw HTML `name` (e.g. "costStructure_0", "mlrApproval_1") into the plain
 * label a reader expects in the report (e.g. "Cost Structure", "MLR Approval") - strips the
 * trailing sub-tactic index, splits camelCase into words, and title-cases each word except known
 * acronyms (kept upper-case) and minor connector words (kept lower-case, unless first).
 */
function humanizeFieldName(name: string): string {
  const withoutIndex = name.replace(/_\d+$/, '');
  const words = withoutIndex
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_]+/)
    .filter(Boolean);

  return words
    .map((word, index) => {
      const lower = word.toLowerCase();
      if (ACRONYMS.has(lower)) return lower.toUpperCase();
      if (index > 0 && MINOR_WORDS.has(lower)) return lower;
      return lower.charAt(0).toUpperCase() + lower.slice(1);
    })
    .join(' ');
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
    await richReport.screenshot(
      page,
      `The Vendor Onboarding Form table has finished loading and displays ${rowCount} row(s) of real vendor data.`,
      { fullPage: false },
    );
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
    await richReport.screenshot(
      page,
      'The Vendor Onboarding Form table displays exactly the expected columns, in the expected order.',
      { fullPage: false },
    );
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
    await richReport.screenshot(
      page,
      'The Admin sidebar displays every expected section and link, in the expected order.',
      { fullPage: false },
    );
  });

  await test.step('Dark Mode toggle switches the UI theme correctly', async () => {
    await vendorOnboardingFormPage.assertDarkModeToggleVisible();

    await vendorOnboardingFormPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Clicking the Dark Mode toggle switches the UI into the dark theme.', { fullPage: false });

    await vendorOnboardingFormPage.toggleDarkModeAndVerify();
    await richReport.screenshot(page, 'Clicking the Dark Mode toggle again switches the UI back to the light theme.', { fullPage: false });

    richReport.highlight('Dark Mode Toggle', { Result: 'Switching between Light and Dark themes updates the UI correctly.' }, 'success');
  });

  await test.step('Collapse/Expand sidebar button works correctly', async () => {
    const widthExpanded = await vendorOnboardingFormPage.getSidebarWidth();

    await vendorOnboardingFormPage.toggleSidebarCollapse();
    await vendorOnboardingFormPage.assertSidebarCollapsed(widthExpanded);
    richReport.fact('Collapse Button - First Click', 'The sidebar collapsed to a narrower, icon-only width, and every sidebar panel remained visible.');
    await richReport.screenshot(page, 'Clicking the Collapse/Expand button collapses the sidebar to a narrower width, and every sidebar panel remains visible.', { fullPage: false });

    await vendorOnboardingFormPage.toggleSidebarCollapse();
    await vendorOnboardingFormPage.assertSidebarExpanded(widthExpanded);
    richReport.fact('Collapse Button - Second Click', 'The sidebar expanded back to its original width, and every sidebar panel remained visible.');
    await richReport.screenshot(page, 'Clicking the Collapse/Expand button again expands the sidebar back to its original width, and every sidebar panel remains visible.', { fullPage: false });

    richReport.highlight(
      'Sidebar Collapse/Expand',
      { Result: 'Collapsing and expanding the sidebar both work correctly, and every sidebar panel stays visible throughout.' },
      'success',
    );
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
  let dropdownScreenshotTaken = false;

  await test.step('"Sub-Tactic 1" is validated field-by-field, in the order fields and dropdowns appear on screen', async () => {
    firstPass = await vendorOnboardingFormPage.validateFormFieldsInOrder(new Set(), async (name, option) => {
      // Captures only the first dropdown encountered, as evidence of dropdown validation in
      // progress - one screenshot showing the open options list and the option about to be
      // selected is enough proof; screenshotting every option of every dropdown would flood the
      // report for no added value.
      if (dropdownScreenshotTaken) return;
      dropdownScreenshotTaken = true;
      await richReport.screenshot(
        page,
        `The "${humanizeFieldName(name)}" dropdown is open with its options visible, and '${option}' is about to be selected - demonstrating dropdown validation in progress.`,
        { fullPage: false },
      );
    });
    expect(firstPass.filledFieldNames.length, 'No fillable fields were found on the New RFP form.').toBeGreaterThan(0);
    expect(Object.keys(firstPass.dropdownResults).length, 'No dropdowns were found on the New RFP form.').toBeGreaterThan(0);

    richReport.list('Text Fields Filled and Verified', firstPass.filledFieldNames.map(humanizeFieldName));
    for (const [name, result] of Object.entries(firstPass.dropdownResults)) {
      const label = humanizeFieldName(name);
      richReport.fact(`${label} Dropdown`, `Every option was selected and accepted: ${result.options.join(', ')}.`);
      for (const [option, dependents] of Object.entries(result.dependentFieldsByOption)) {
        if (dependents.length > 0) {
          const dependentLabels = dependents.map(humanizeFieldName);
          const fieldWord = dependentLabels.length > 1 ? 'fields' : 'field';
          richReport.fact(`${label} = '${option}'`, `Revealed and validated the ${dependentLabels.join(', ')} ${fieldWord}.`);
        }
      }
    }
  });

  richReport.highlight(
    'New RFP Form - Sub-Tactic 1',
    { Result: 'All fields, dropdowns, and dropdown-dependent fields were validated in on-screen order and accept valid input.' },
    'success',
  );

  let newSubTacticHeading = '';

  await test.step('"Add Another Sub-Tactic" adds a new section successfully', async () => {
    newSubTacticHeading = await vendorOnboardingFormPage.addAnotherSubTactic();
    richReport.fact('Add Another Sub-Tactic', `A new '${newSubTacticHeading}' section was added below the existing one.`);
    richReport.highlight('Add Another Sub-Tactic', { Result: `'${newSubTacticHeading}' section was added successfully.` }, 'success');
    await richReport.screenshot(page, `Clicking "Add Another Sub-Tactic" added a new '${newSubTacticHeading}' section to the form.`, { fullPage: true });
  });

  await test.step('The newly added Sub-Tactic section is validated field-by-field the same way', async () => {
    const secondPass = await vendorOnboardingFormPage.validateFormFieldsInOrder(firstPass?.processedNames);
    expect(secondPass.filledFieldNames.length, 'No new fillable fields were found after adding another sub-tactic.').toBeGreaterThan(0);
    expect(Object.keys(secondPass.dropdownResults).length, 'No new dropdowns were found after adding another sub-tactic.').toBeGreaterThan(0);

    richReport.list(
      `Text Fields Filled and Verified in ${newSubTacticHeading}`,
      secondPass.filledFieldNames.map(humanizeFieldName),
    );
    for (const [name, result] of Object.entries(secondPass.dropdownResults)) {
      const label = humanizeFieldName(name);
      richReport.fact(`${newSubTacticHeading} - ${label} Dropdown`, `Every option was selected and accepted: ${result.options.join(', ')}.`);
      for (const [option, dependents] of Object.entries(result.dependentFieldsByOption)) {
        if (dependents.length > 0) {
          const dependentLabels = dependents.map(humanizeFieldName);
          const fieldWord = dependentLabels.length > 1 ? 'fields' : 'field';
          richReport.fact(`${newSubTacticHeading} - ${label} = '${option}'`, `Revealed and validated the ${dependentLabels.join(', ')} ${fieldWord}.`);
        }
      }
    }

    richReport.highlight(
      'New RFP Form - Added Sub-Tactic',
      { Result: 'The added section\'s fields, dropdowns, and dropdown-dependent fields were validated in on-screen order and accept valid input.' },
      'success',
    );
    await richReport.screenshot(
      page,
      `The newly added ${newSubTacticHeading} section is filled in with valid data across every field and dropdown.`,
      { fullPage: true },
    );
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

// ================= Vendor Onboarding – Operation User Verification =================
//
// Kept only in this file, not in .env - the Operation User role isn't one of the credentials the
// rest of the suite is configured to run as, so its login is scoped to this describe block alone.
const OPERATION_USERNAME = 'testoperation@gmail.com';
const OPERATION_PASSWORD = 'test1234';

/**
 * Sidebar nav items expected for the Operation User role, in on-screen order - verified by live
 * login. Smaller than the Admin list: Administration is limited to "Vendor Config" only (no
 * "Users", "Roles & Permissions", or "Configuration").
 */
const EXPECTED_SIDEBAR_NAV_ITEMS_OPERATION_USER = [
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
  'Vendor Config',
];

test.describe('Operation User Verification', () => {
  test('TC03 - Verify the Vendor Onboarding Form table loads successfully and displays vendor data for the Operation User @smoke', async ({
    page,
    loginPage,
    vendorOnboardingFormPage,
    richReport,
  }) => {
    richReport.scenario(
      'Verify that, after logging in as the Operation User, the Vendor Onboarding Form page loads and its table ' +
        'displays vendor data - confirming this role has the same table access as Admin.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Vendor Onboarding Form page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await vendorOnboardingFormPage.goto();
    });

    await test.step('Wait for the page and table data to fully load', async () => {
      await vendorOnboardingFormPage.waitForTableLoaded();

      const isVisible = await vendorOnboardingFormPage.isTableVisible();
      expect(isVisible, 'Vendor Onboarding table is not displayed for the Operation User.').toBe(true);
    });

    await test.step('Table is populated with vendor data', async () => {
      await vendorOnboardingFormPage.assertTableHasData();

      const rowCount = await vendorOnboardingFormPage.getTableRowCount();
      expect(rowCount, 'Vendor Onboarding table has no rows for the Operation User.').toBeGreaterThan(0);

      richReport.fact('Vendor Onboarding Table', `Rows Rendered: ${rowCount}`);
      richReport.highlight(
        'Vendor Onboarding Form - Operation User',
        { Result: `Table loaded successfully with ${rowCount} row(s) of data.` },
        'success',
      );

      await richReport.screenshot(
        page,
        `As the Operation User, the Vendor Onboarding Form table has finished loading and displays ${rowCount} row(s) of real vendor data.`,
        { fullPage: false },
      );
    });
  });

  test('TC12 - Verify the Vendor Onboarding Form table displays exactly the expected columns, in order, for the Operation User @smoke', async ({
    page,
    loginPage,
    vendorOnboardingFormPage,
    richReport,
  }) => {
    richReport.scenario(
      'Verify that, for the Operation User, the Vendor Onboarding Form table displays exactly the expected ' +
        'columns, in the expected order - confirming the table contract is identical to Admin for this role.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Vendor Onboarding Form page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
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
        `Vendor Onboarding column mismatch for the Operation User.\nExpected: [${EXPECTED_COLUMNS.join(', ')}]\nActual:   [${actualColumns.join(', ')}]`,
      ).toEqual(EXPECTED_COLUMNS);

      richReport.highlight(
        'Vendor Onboarding Columns - Operation User',
        { Result: `Columns match the expected order: ${actualColumns.join(', ')}` },
        'success',
      );
      await richReport.screenshot(
        page,
        'As the Operation User, the Vendor Onboarding Form table displays exactly the expected columns, in the expected order.',
        { fullPage: false },
      );
    });
  });

  test('TC13 - Verify the Operation User sidebar navigation, Dark Mode toggle, and Collapse/Expand controls all work correctly, with Administration limited to Vendor Config only @smoke', async ({
    page,
    loginPage,
    vendorOnboardingFormPage,
    richReport,
  }) => {
    richReport.scenario(
      'Verify that, after logging in as the Operation User and opening the Vendor Onboarding Form page, the left ' +
        'sidebar displays exactly the navigation sections and links this role is permitted - notably excluding ' +
        '"Users", "Roles & Permissions", and "Configuration" under Administration - the Dark Mode toggle correctly ' +
        'switches the UI theme, and the Collapse/Expand button correctly resizes the sidebar.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    await test.step('Log in as Operation User and open the Vendor Onboarding Form page', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
      await loginPage.submit();
      await loginPage.assertLoginSuccess();
      await vendorOnboardingFormPage.goto();
    });

    await test.step('Sidebar navigation matches the Operation User\'s expected sections and links, in order', async () => {
      const actualNavItems = await vendorOnboardingFormPage.getSidebarNavItems();

      richReport.list('Expected Sidebar Items (Operation User)', EXPECTED_SIDEBAR_NAV_ITEMS_OPERATION_USER);
      richReport.list('Actual Sidebar Items', actualNavItems);

      expect(
        actualNavItems,
        `Operation User sidebar navigation mismatch.\nExpected: [${EXPECTED_SIDEBAR_NAV_ITEMS_OPERATION_USER.join(', ')}]\nActual:   [${actualNavItems.join(', ')}]`,
      ).toEqual(EXPECTED_SIDEBAR_NAV_ITEMS_OPERATION_USER);

      richReport.highlight(
        'Operation User Sidebar Navigation',
        { Result: `Sidebar matches the expected ${actualNavItems.length} sections/links, in order, with Administration limited to Vendor Config.` },
        'success',
      );
      await richReport.screenshot(
        page,
        'The Operation User sidebar displays every permitted section and link, in the expected order, with no Users, Roles & Permissions, or Configuration.',
        { fullPage: false },
      );
    });

    await test.step('Dark Mode toggle switches the UI theme correctly', async () => {
      await vendorOnboardingFormPage.assertDarkModeToggleVisible();

      await vendorOnboardingFormPage.toggleDarkModeAndVerify();
      await richReport.screenshot(page, 'Clicking the Dark Mode toggle switches the UI into the dark theme.', { fullPage: false });

      await vendorOnboardingFormPage.toggleDarkModeAndVerify();
      await richReport.screenshot(page, 'Clicking the Dark Mode toggle again switches the UI back to the light theme.', { fullPage: false });

      richReport.highlight('Dark Mode Toggle - Operation User', { Result: 'Switching between Light and Dark themes updates the UI correctly.' }, 'success');
    });

    await test.step('Collapse/Expand sidebar button works correctly', async () => {
      const widthExpanded = await vendorOnboardingFormPage.getSidebarWidth();

      await vendorOnboardingFormPage.toggleSidebarCollapse();
      await vendorOnboardingFormPage.assertSidebarCollapsed(widthExpanded);
      richReport.fact('Collapse Button - First Click', 'The sidebar collapsed to a narrower, icon-only width, and every sidebar panel remained visible.');
      await richReport.screenshot(page, 'Clicking the Collapse/Expand button collapses the sidebar to a narrower width, and every sidebar panel remains visible.', { fullPage: false });

      await vendorOnboardingFormPage.toggleSidebarCollapse();
      await vendorOnboardingFormPage.assertSidebarExpanded(widthExpanded);
      richReport.fact('Collapse Button - Second Click', 'The sidebar expanded back to its original width, and every sidebar panel remained visible.');
      await richReport.screenshot(page, 'Clicking the Collapse/Expand button again expands the sidebar back to its original width, and every sidebar panel remains visible.', { fullPage: false });

      richReport.highlight(
        'Sidebar Collapse/Expand - Operation User',
        { Result: 'Collapsing and expanding the sidebar both work correctly, and every sidebar panel stays visible throughout.' },
        'success',
      );
    });
  });

  test('TC14 - Verify the New RFP form mandatory fields, every dropdown option, dependent fields, and Add Another Sub-Tactic all work correctly for the Operation User, without saving @smoke', async ({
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
      'Verify that, for the Operation User, the New RFP form opens with its first section ("Sub-Tactic 1") already ' +
        'present, and that the form is validated field-by-field in the exact order it appears on screen - the same ' +
        'way it is for Admin - confirming this role has full create-RFP capability. "Add Another Sub-Tactic" is ' +
        'then verified to add a working new section, whose fields and dropdowns are validated the same way. No ' +
        'hardcoded field values or dropdown options are used, so this always works with whatever the form ' +
        'currently renders.',
    );
    richReport.fact('Application URL', BASE_URL);
    richReport.fact('Username', maskUsername(OPERATION_USERNAME));
    richReport.fact('Password', maskPassword());

    // Proves Cancel never triggers a create-record request - the strongest possible evidence that
    // nothing gets saved, without needing to reload the (slow) submissions table to check row counts.
    const createRequests: string[] = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET' && /rfp/i.test(request.url())) {
        createRequests.push(`${request.method()} ${request.url()}`);
      }
    });

    await test.step('Log in as Operation User and open the New RFP form', async () => {
      await loginPage.goto();
      await loginPage.login(OPERATION_USERNAME, OPERATION_PASSWORD);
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
    let dropdownScreenshotTaken = false;

    await test.step('"Sub-Tactic 1" is validated field-by-field, in the order fields and dropdowns appear on screen', async () => {
      firstPass = await vendorOnboardingFormPage.validateFormFieldsInOrder(new Set(), async (name, option) => {
        if (dropdownScreenshotTaken) return;
        dropdownScreenshotTaken = true;
        await richReport.screenshot(
          page,
          `The "${humanizeFieldName(name)}" dropdown is open with its options visible, and '${option}' is about to be selected - demonstrating dropdown validation in progress for the Operation User.`,
          { fullPage: false },
        );
      });
      expect(firstPass.filledFieldNames.length, 'No fillable fields were found on the New RFP form for the Operation User.').toBeGreaterThan(0);
      expect(Object.keys(firstPass.dropdownResults).length, 'No dropdowns were found on the New RFP form for the Operation User.').toBeGreaterThan(0);

      richReport.list('Text Fields Filled and Verified', firstPass.filledFieldNames.map(humanizeFieldName));
      for (const [name, result] of Object.entries(firstPass.dropdownResults)) {
        const label = humanizeFieldName(name);
        richReport.fact(`${label} Dropdown`, `Every option was selected and accepted: ${result.options.join(', ')}.`);
        for (const [option, dependents] of Object.entries(result.dependentFieldsByOption)) {
          if (dependents.length > 0) {
            const dependentLabels = dependents.map(humanizeFieldName);
            const fieldWord = dependentLabels.length > 1 ? 'fields' : 'field';
            richReport.fact(`${label} = '${option}'`, `Revealed and validated the ${dependentLabels.join(', ')} ${fieldWord}.`);
          }
        }
      }
    });

    richReport.highlight(
      'New RFP Form - Operation User - Sub-Tactic 1',
      { Result: 'All fields, dropdowns, and dropdown-dependent fields were validated in on-screen order and accept valid input.' },
      'success',
    );

    let newSubTacticHeading = '';

    await test.step('"Add Another Sub-Tactic" adds a new section successfully', async () => {
      newSubTacticHeading = await vendorOnboardingFormPage.addAnotherSubTactic();
      richReport.fact('Add Another Sub-Tactic', `A new '${newSubTacticHeading}' section was added below the existing one.`);
      richReport.highlight('Add Another Sub-Tactic - Operation User', { Result: `'${newSubTacticHeading}' section was added successfully.` }, 'success');
      await richReport.screenshot(page, `Clicking "Add Another Sub-Tactic" added a new '${newSubTacticHeading}' section to the form.`, { fullPage: true });
    });

    await test.step('The newly added Sub-Tactic section is validated field-by-field the same way', async () => {
      const secondPass = await vendorOnboardingFormPage.validateFormFieldsInOrder(firstPass?.processedNames);
      expect(secondPass.filledFieldNames.length, 'No new fillable fields were found after adding another sub-tactic for the Operation User.').toBeGreaterThan(0);
      expect(Object.keys(secondPass.dropdownResults).length, 'No new dropdowns were found after adding another sub-tactic for the Operation User.').toBeGreaterThan(0);

      richReport.list(
        `Text Fields Filled and Verified in ${newSubTacticHeading}`,
        secondPass.filledFieldNames.map(humanizeFieldName),
      );
      for (const [name, result] of Object.entries(secondPass.dropdownResults)) {
        const label = humanizeFieldName(name);
        richReport.fact(`${newSubTacticHeading} - ${label} Dropdown`, `Every option was selected and accepted: ${result.options.join(', ')}.`);
        for (const [option, dependents] of Object.entries(result.dependentFieldsByOption)) {
          if (dependents.length > 0) {
            const dependentLabels = dependents.map(humanizeFieldName);
            const fieldWord = dependentLabels.length > 1 ? 'fields' : 'field';
            richReport.fact(`${newSubTacticHeading} - ${label} = '${option}'`, `Revealed and validated the ${dependentLabels.join(', ')} ${fieldWord}.`);
          }
        }
      }

      richReport.highlight(
        'New RFP Form - Operation User - Added Sub-Tactic',
        { Result: 'The added section\'s fields, dropdowns, and dropdown-dependent fields were validated in on-screen order and accept valid input.' },
        'success',
      );
      await richReport.screenshot(
        page,
        `The newly added ${newSubTacticHeading} section is filled in with valid data across every field and dropdown.`,
        { fullPage: true },
      );
    });

    await test.step('Cancel closes the form without creating a record', async () => {
      await vendorOnboardingFormPage.cancelNewRfpForm();

      expect(
        createRequests,
        `Cancelling the New RFP form should never send a create request for the Operation User, but observed: [${createRequests.join(', ')}]`,
      ).toEqual([]);

      richReport.highlight('New RFP Form - Operation User - Cancel', { Result: 'Form closed via Cancel with no create-record request sent.' }, 'success');
    });
  });
});

