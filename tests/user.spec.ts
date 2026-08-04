import type { Page } from '@playwright/test';
import { test, expect } from '../fixtures/page-fixtures';
import { EXPECTED_ROLE_OPTIONS, EXPECTED_USER_TABLE_COLUMNS, DEFAULT_ROLE } from '../pages/user.page';
import type { UserPage, UserRole } from '../pages/user.page';
import type { LoginPage } from '../pages/login.page';
import type { RichReport } from '../utils/rich-report';

// Common credentials are loaded from .env via dotenv (configured in playwright.config.ts).
// Operations and Business credentials are defined directly here (rather than in .env) since only
// this file's role-access test needs them.
const BASE_URL = process.env.BASE_URL ?? '';
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';

const OPERATIONS_USERNAME = 'testusercj@incyte.com';
const OPERATIONS_PASSWORD = 'user123';

const BUSINESS_USERNAME = 'testuserdj@incyte.com';
const BUSINESS_PASSWORD = '1234';

function maskUsername(username: string): string {
  return `${username.slice(0, 5)}*****`;
}

function maskPassword(password: string): string {
  return '*'.repeat(password.length);
}

test('TC08 - Verify the Users table loads, search narrows results, Edit opens without saving, and the Add User form/Role picker work correctly, without saving @smoke', async ({
  page,
  loginPage,
  userPage,
  richReport,
}) => {
  richReport.scenario(
    'Verify the Users page: the user table loads with data, searching for a user (picked dynamically, never ' +
      'hardcoded) narrows the table to just that user, the Edit form opens for an existing user, and the Add User ' +
      "form's fields and role-access dropdown cards all work correctly without saving.",
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', USERNAME);
  richReport.fact('Password', maskPassword(PASSWORD));

  await page.setViewportSize({ width: 1920, height: 1080 });

  let totalUsers = 0;
  let allEmails: string[] = [];

  await test.step('Log in and land on the Users page', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
    await userPage.goto();
    await richReport.screenshot(page, 'User Management - Loaded', { fullPage: false });
  });

  await test.step('Verify the Users table loads with data', async () => {
    allEmails = await userPage.getTableUsernames();
    totalUsers = allEmails.length;

    richReport.fact('Total Users', String(totalUsers));
    richReport.list('Users found', allEmails);
    await richReport.screenshot(page, 'User Management - Table Populated', { fullPage: false });
  });

  await test.step('Search validation - pick a random existing user, never a hardcoded one', async () => {
    const searchValue = allEmails[Math.floor(Math.random() * allEmails.length)];

    await userPage.searchUsers(searchValue);
    await userPage.assertSearchResultsMatch(searchValue);

    const searchResults = await userPage.getTableUsernames();

    expect(searchResults.length, `Searching for '${searchValue}' returned no results.`).toBeGreaterThan(0);
    expect(
      searchResults.every((email) => email.toLowerCase().includes(searchValue.toLowerCase())),
      `Search results do not all match '${searchValue}': ${searchResults}`,
    ).toBe(true);
    expect(
      searchResults.includes(searchValue),
      `Searched user '${searchValue}' is missing from its own search results.`,
    ).toBe(true);

    richReport.fact('Searched Value', searchValue);
    richReport.list('Matching Users', searchResults);
    await richReport.screenshot(page, `User Management - Search Results for '${searchValue}'`, { fullPage: false });

    await userPage.clearSearch();
    await expect.poll(() => userPage.getTableUserCount()).toBe(totalUsers);

    await test.step("Edit validation - open the searched user's Edit form, change nothing", async () => {
      await userPage.openEditUserModal(searchValue);
      await expect.poll(async () => (await userPage.getModalText()).includes(`Edit — ${searchValue}`)).toBe(true);
      await richReport.screenshot(page, 'Edit User - Opened', { fullPage: false });

      expect(await userPage.getUsernameFieldValue()).toBe(searchValue);
      richReport.fact('Edit User Validation', `Edit form opened for: ${searchValue}`);

      await userPage.cancelUserForm();
    });
  });

  await test.step('Add User validation - every field and role card must work, but the form is cancelled at the end, never saved', async () => {
    await userPage.openAddUserModal();
    await expect.poll(async () => (await userPage.getModalText()).includes('Add New User')).toBe(true);
    await richReport.screenshot(page, 'Add User - Opened', { fullPage: false });

    expect(await userPage.getPasswordFieldType(), 'Add User password field is not masked.').toBe('password');

    await userPage.fillUserForm({ username: 'qa.automation.check', password: 'TempPassword123!' });
    expect(await userPage.getUsernameFieldValue()).toBe('qa.automation.check');
    expect(await userPage.getPasswordFieldValue()).toBe('TempPassword123!');

    // The Role picker is single-select (radio-style) - "Business" is the
    // default for a new user, and every other option should start unselected.
    for (const role of EXPECTED_ROLE_OPTIONS) {
      const expected = role === DEFAULT_ROLE;
      const actual = await userPage.isRoleOptionSelected(role);
      expect(actual, `'${role}' should${expected ? '' : ' not'} be selected by default for a new user.`).toBe(expected);
    }

    // Clicking any role should select it and deselect whichever was previously
    // active - re-check after each click since the modal re-renders their selected state.
    for (const role of EXPECTED_ROLE_OPTIONS) {
      await userPage.selectRoleOption(role);

      for (const other of EXPECTED_ROLE_OPTIONS) {
        const expected = other === role;
        const actual = await userPage.isRoleOptionSelected(other);
        expect(actual, `'${other}' should${expected ? '' : ' not'} be selected after choosing '${role}'.`).toBe(expected);
      }
    }

    richReport.fact(
      'Add User - Role Selection',
      `Verified '${DEFAULT_ROLE}' is the default role and each of ${EXPECTED_ROLE_OPTIONS.join(', ')} ` +
        'can be selected, swapping out whichever role was previously chosen.',
    );
    await richReport.screenshot(page, 'Add User - Role Selected', { fullPage: false });
  });

  await test.step("Close without saving - this test only verifies the form's fields, not user creation", async () => {
    await userPage.cancelUserForm();

    const finalEmails = await userPage.getTableUsernames();
    expect(
      finalEmails.length === totalUsers,
      `User count changed from ${totalUsers} to ${finalEmails.length} - the Add User form should not have saved anything.`,
    ).toBe(true);

    richReport.highlight(
      'Add User Cancelled',
      { 'Users Before': String(totalUsers), 'Users After': String(finalEmails.length), Result: 'User count unchanged' },
      'success',
    );
  });
});

// ----- TC70: Comprehensive Users page smoke test (8 scenarios) -----

// Existing, real users this suite only ever views/searches/cancels-out-of - never modified or
// deleted. Must already exist as seed data in the environment under test.
const EXISTING_USERS_TO_VALIDATE = [
  'admin@incyte.com',
  'testmonday@incyte.com',
  'testtargetlist@incyte.com',
  'testusercj@incyte.com',
  'testuserdj@incyte.com',
];

const OBSERVE_MS = 4_000;

async function pauseForObservation(page: Page): Promise<void> {
  await page.waitForTimeout(OBSERVE_MS);
}

interface NewTestUser {
  username: string;
  password: string;
  role: UserRole;
}

/** Three brand-new, uniquely-timestamped users (one per role) created and fully cleaned up by
 * this test - never colliding with real data, and never touching any existing user. */
function buildNewTestUsers(): NewTestUser[] {
  const stamp = Date.now();
  return [
    { username: `qa.automation.admin.${stamp}@incyte.com`, password: 'QaTemp123!', role: 'Admin' },
    { username: `qa.automation.operations.${stamp}@incyte.com`, password: 'QaTemp123!', role: 'Operations' },
    { username: `qa.automation.business.${stamp}@incyte.com`, password: 'QaTemp123!', role: 'Business' },
  ];
}

/** The next role in a fixed rotation - used to pick a genuinely different role to change a user
 * to (Username can't be used for this: it's disabled/immutable in Edit mode for every user, so
 * Role is the one field this suite can actually modify and verify). */
function nextRole(role: UserRole): UserRole {
  const order: UserRole[] = ['Admin', 'Operations', 'Business'];
  return order[(order.indexOf(role) + 1) % order.length];
}

async function verifyUsersPageLoad(page: Page, richReport: RichReport, userPage: UserPage): Promise<void> {
  await test.step('Scenario 1 - Verify the Users page loads with all UI elements and existing records', async () => {
    await userPage.goto();
    await userPage.assertPageHeadingVisible();
    await userPage.assertSearchBoxVisible();
    await userPage.assertRoleFilterVisible();
    await userPage.assertAddUserButtonVisible();
    await userPage.assertTableColumnHeaders(EXPECTED_USER_TABLE_COLUMNS);
    await userPage.assertActionButtonsVisible();

    const allUsernames = await userPage.getTableUsernames();
    expect(allUsernames.length, 'Users table has no rows before any operation').toBeGreaterThan(0);

    richReport.fact('Total Users Before Test', String(allUsernames.length));
    richReport.list('Existing Users Displayed', allUsernames);
    await richReport.screenshot(page, 'Users - Page Loaded', { fullPage: false });
    await pauseForObservation(page);
  });
}

async function verifyGlobalSearch(page: Page, richReport: RichReport, userPage: UserPage): Promise<void> {
  await test.step('Scenario 2 - Verify global search for each existing user, one at a time', async () => {
    const totalUsersBefore = (await userPage.getTableUsernames()).length;

    for (const email of EXISTING_USERS_TO_VALIDATE) {
      await userPage.clearSearch();
      await pauseForObservation(page);

      await userPage.searchUsers(email);
      await pauseForObservation(page);

      await userPage.assertSearchResultsMatch(email);
      await pauseForObservation(page);

      const results = await userPage.getTableUsernames();
      expect(results.length, `Searching '${email}' should return exactly one user`).toBe(1);
      expect(results[0], `Searched user '${email}' does not match the displayed row`).toBe(email);

      const displayedRole = await userPage.getRowRole(email);
      expect(displayedRole.length, `'${email}' row has no Role displayed`).toBeGreaterThan(0);

      richReport.fact(`Search - ${email}`, `Displayed correctly (Role: ${displayedRole})`);
      await richReport.screenshot(page, `Users - Search '${email}'`, { fullPage: false });
      await pauseForObservation(page);
    }

    await userPage.clearSearch();
    await pauseForObservation(page);

    await expect.poll(async () => (await userPage.getTableUsernames()).length).toBe(totalUsersBefore);
    await pauseForObservation(page);

    richReport.highlight(
      'Global Search',
      {
        Result: `All ${EXISTING_USERS_TO_VALIDATE.length} existing users searched and verified individually - full table restored after clearing`,
      },
      'success',
    );
    await pauseForObservation(page);
  });
}

async function verifyRoleFilter(page: Page, richReport: RichReport, userPage: UserPage): Promise<void> {
  await test.step('Scenario 3 - Verify the Role filter for Admin, Business, and Operations', async () => {
    const totalUsersBefore = (await userPage.getTableUsernames()).length;
    const rolesToValidate: UserRole[] = ['Admin', 'Business', 'Operations'];

    for (const role of rolesToValidate) {
      await userPage.openRoleFilter();
      await pauseForObservation(page);

      await userPage.clickRoleFilterOption(role);
      await pauseForObservation(page);

      await userPage.closeRoleFilter();
      await pauseForObservation(page);

      await userPage.assertClearAllFiltersVisible();

      const visibleRoles = await userPage.getVisibleRoles();
      expect(visibleRoles.length, `Role filter '${role}' returned no rows`).toBeGreaterThan(0);
      expect(
        visibleRoles.every((r) => r === role),
        `Not every displayed row belongs to the '${role}' role: ${visibleRoles}`,
      ).toBe(true);

      richReport.fact(`Role Filter - ${role}`, `${visibleRoles.length} user(s) displayed, all '${role}'`);
      await richReport.screenshot(page, `Users - Role Filter '${role}'`, { fullPage: false });
      await pauseForObservation(page);

      await userPage.clearAllFilters();
      await pauseForObservation(page);

      await expect.poll(async () => (await userPage.getTableUsernames()).length).toBe(totalUsersBefore);
      await pauseForObservation(page);
    }

    richReport.highlight(
      'Role Filter',
      { Result: 'Admin, Business, and Operations filters each verified to show only matching rows - reset after every check' },
      'success',
    );
  });
}

async function verifyAddUserDialog(page: Page, richReport: RichReport, userPage: UserPage): Promise<void> {
  await test.step('Scenario 4 - Verify the Add New User dialog fields and Role selection, cancelled without saving', async () => {
    await userPage.openAddUserModal();
    await expect.poll(async () => (await userPage.getModalText()).includes('Add New User')).toBe(true);
    await userPage.assertUserFormFieldsVisible('Create User');
    await richReport.screenshot(page, 'Add User - Dialog Opened', { fullPage: false });
    await pauseForObservation(page);

    const sampleUsername = `qa.sample.check.${Date.now()}@incyte.com`;
    await userPage.fillUserForm({ username: sampleUsername, password: 'SampleValue123!' });
    expect(await userPage.getUsernameFieldValue()).toBe(sampleUsername);
    expect(await userPage.getPasswordFieldValue()).toBe('SampleValue123!');
    richReport.fact('Add User - Sample Values Entered', `Username: ${sampleUsername}`);
    await pauseForObservation(page);

    for (const role of EXPECTED_ROLE_OPTIONS) {
      await userPage.selectRoleOption(role);
      for (const other of EXPECTED_ROLE_OPTIONS) {
        const expected = other === role;
        const actual = await userPage.isRoleOptionSelected(other);
        expect(actual, `'${other}' should${expected ? '' : ' not'} be selected after choosing '${role}'`).toBe(expected);
      }
      richReport.fact('Add User - Role Selected', role);
      await richReport.screenshot(page, `Add User - Role '${role}' Selected`, { fullPage: false });
      await pauseForObservation(page);
    }

    await userPage.cancelUserForm();
    richReport.highlight(
      'Add User Dialog',
      { Result: 'All fields and every Role selection verified - dialog cancelled without saving' },
      'success',
    );
    await pauseForObservation(page);
  });
}

async function verifyEditDialogForExistingUsers(page: Page, richReport: RichReport, userPage: UserPage): Promise<void> {
  await test.step('Scenario 5 - Verify the Edit User dialog for each existing user, cancelled without changes', async () => {
    for (const email of EXISTING_USERS_TO_VALIDATE) {
      await userPage.clearSearch();
      await userPage.searchUsers(email);
      await userPage.assertSearchResultsMatch(email);
      const expectedRole = await userPage.getRowRole(email);

      await userPage.openEditUserModal(email);
      await expect.poll(async () => (await userPage.getModalText()).includes(`Edit — ${email}`)).toBe(true);

      expect(await userPage.getUsernameFieldValue(), `Edit dialog Username does not match '${email}'`).toBe(email);
      await userPage.assertUsernameFieldDisabled();

      let selectedRole: UserRole | undefined;
      for (const role of EXPECTED_ROLE_OPTIONS) {
        if (await userPage.isRoleOptionSelected(role)) {
          selectedRole = role;
          break;
        }
      }
      expect(selectedRole, `No role appears selected in the Edit dialog for '${email}'`).toBeDefined();
      expect(selectedRole, `Edit dialog's selected role does not match the table's displayed role for '${email}'`).toBe(expectedRole);

      richReport.fact(`Edit Dialog - ${email}`, `Username and Role ('${selectedRole}') populated correctly`);
      await richReport.screenshot(page, `Users - Edit Dialog '${email}'`, { fullPage: false });
      await pauseForObservation(page);

      await userPage.cancelUserForm();
      await pauseForObservation(page);
    }

    await userPage.clearSearch();
    richReport.highlight(
      'Edit Dialog (Existing Users)',
      {
        Result: `Verified Username and Role for all ${EXISTING_USERS_TO_VALIDATE.length} existing users - every dialog cancelled without changes`,
      },
      'success',
    );
  });
}

async function createTestUsers(page: Page, richReport: RichReport, userPage: UserPage, users: NewTestUser[]): Promise<void> {
  await test.step('Scenario 6 - Create three new users (Admin, Operations, Business)', async () => {
    for (const user of users) {
      await userPage.clearSearch();
      await userPage.openAddUserModal();
      await userPage.fillUserForm({ username: user.username, password: user.password });
      await userPage.selectRoleOption(user.role);
      await pauseForObservation(page);

      await userPage.createUser();
      await pauseForObservation(page);

      await userPage.searchUsers(user.username);
      await userPage.assertSearchResultsMatch(user.username);
      const results = await userPage.getTableUsernames();
      expect(results, `Newly created user '${user.username}' was not found after searching for it`).toContain(user.username);
      const createdRole = await userPage.getRowRole(user.username);
      expect(createdRole, `New user '${user.username}' was not created with the '${user.role}' role`).toBe(user.role);

      richReport.fact(`Created User - ${user.role}`, `${user.username} created and verified in the table`);
      await richReport.screenshot(page, `Users - Created ${user.role} user`, { fullPage: false });
      await pauseForObservation(page);
    }

    richReport.highlight(
      'Create New Users',
      { Result: `${users.length} new users created (Admin, Operations, Business), each verified in the table with the correct role` },
      'success',
    );
  });
}

async function verifyAndEditNewUsers(page: Page, richReport: RichReport, userPage: UserPage, users: NewTestUser[]): Promise<void> {
  await test.step('Scenario 7 - Edit each newly created user, change its Role, and verify the update persists', async () => {
    for (const user of users) {
      await userPage.clearSearch();
      await userPage.searchUsers(user.username);
      await userPage.openEditUserModal(user.username);
      await expect.poll(async () => (await userPage.getModalText()).includes(`Edit — ${user.username}`)).toBe(true);

      expect(await userPage.getUsernameFieldValue()).toBe(user.username);
      expect(await userPage.isRoleOptionSelected(user.role)).toBe(true);
      await richReport.screenshot(page, `Users - Edit new ${user.role} user (before change)`, { fullPage: false });
      await pauseForObservation(page);

      const newRole = nextRole(user.role);
      await userPage.selectRoleOption(newRole);
      await pauseForObservation(page);

      await userPage.saveUserChanges();
      await pauseForObservation(page);

      await userPage.clearSearch();
      await userPage.searchUsers(user.username);
      const updatedRole = await userPage.getRowRole(user.username);
      expect(updatedRole, `'${user.username}' Role was not updated to '${newRole}'`).toBe(newRole);

      richReport.fact(`Updated User - ${user.username}`, `Role changed: ${user.role} -> ${newRole}, verified via search`);
      await richReport.screenshot(page, `Users - ${user.username} updated`, { fullPage: false });
      await pauseForObservation(page);

      user.role = newRole; // keep in sync so Scenario 8's own checks (and cleanup) stay accurate
    }

    richReport.highlight(
      'Edit New Users',
      {
        Result:
          "Each newly created user's Role was verified, changed, saved, and confirmed via search - Username is immutable, so Role was the field modified",
      },
      'success',
    );
  });
}

async function deleteTestUsers(page: Page, richReport: RichReport, userPage: UserPage, users: NewTestUser[]): Promise<void> {
  await test.step('Scenario 8 - Delete the three users created during this test', async () => {
    for (const user of users) {
      await userPage.clearSearch();
      await userPage.searchUsers(user.username);
      await userPage.assertSearchResultsMatch(user.username);

      await userPage.openDeleteConfirmModal(user.username);
      await userPage.assertDeleteConfirmModalMentions(user.username);
      await richReport.screenshot(page, `Users - Delete confirmation for ${user.username}`, { fullPage: false });
      await pauseForObservation(page);

      await userPage.confirmDelete();
      await pauseForObservation(page);

      await userPage.clearSearch();
      await userPage.searchUsers(user.username);
      await userPage.assertUserRowNotPresent(user.username);

      richReport.fact(`Deleted User - ${user.username}`, 'Confirmed removed from the Users table');
      await pauseForObservation(page);
    }

    await userPage.clearSearch();
    richReport.highlight(
      'Delete New Users',
      { Result: `All ${users.length} temporary users created during this test were deleted and confirmed removed` },
      'success',
    );
  });
}

test('TC70 - Comprehensive Users page smoke test: page load, global search, Role filter, Add/Edit dialogs, and a full create-edit-delete lifecycle for temporary users @smoke', async ({
  page,
  loginPage,
  userPage,
  richReport,
}) => {
  // Deliberately paced (see OBSERVE_MS) so this runs at an observable pace, plus generous
  // headroom over that for the real page/network waits in between.
  test.setTimeout(420_000);

  richReport.scenario(
    'Comprehensive Users page validation: page load and UI elements, global search and Role filter against every ' +
      'existing user, the Add New User and Edit User dialogs\' fields (cancelled without saving for existing ' +
      'users), and a full create -> edit -> delete lifecycle for three temporary users (Admin, Operations, ' +
      'Business) - never touching any existing/production user beyond viewing it.',
  );
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', USERNAME);
  richReport.fact('Password', maskPassword(PASSWORD));

  await page.setViewportSize({ width: 1920, height: 1080 });

  await test.step('Log in as Admin', async () => {
    await loginPage.goto();
    await loginPage.login(USERNAME, PASSWORD);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  await verifyUsersPageLoad(page, richReport, userPage);
  await verifyGlobalSearch(page, richReport, userPage);
  await verifyRoleFilter(page, richReport, userPage);
  await verifyAddUserDialog(page, richReport, userPage);
  await verifyEditDialogForExistingUsers(page, richReport, userPage);

  const newUsers = buildNewTestUsers();
  let usersDeleted = false;
  try {
    await createTestUsers(page, richReport, userPage, newUsers);
    await verifyAndEditNewUsers(page, richReport, userPage, newUsers);
    await deleteTestUsers(page, richReport, userPage, newUsers);
    usersDeleted = true;
  } finally {
    // Defensive safety net: these are real, created records - if an assertion above threw before
    // Scenario 8 finished deleting them, make a best-effort attempt to remove whichever of the
    // three temporary users still exist, so this test never leaves stray accounts behind.
    if (!usersDeleted) {
      for (const user of newUsers) {
        await userPage.clearSearch().catch(() => {});
        await userPage.searchUsers(user.username).catch(() => {});
        const stillExists = await userPage
          .getTableUsernames()
          .then((names) => names.includes(user.username))
          .catch(() => false);
        if (stillExists) {
          await userPage.openDeleteConfirmModal(user.username).catch(() => {});
          await userPage.confirmDelete().catch(() => {});
        }
      }
    }
  }

  richReport.highlight(
    'Users Page - Comprehensive Smoke Test',
    {
      Result:
        'All 8 scenarios verified: page load, search, Role filter, Add/Edit dialogs, and a full create-edit-delete ' +
        'lifecycle for temporary users - no existing/production users were modified or deleted',
    },
    'success',
  );
});

// ----- TC71: Users page role-based access (Admin / Operations / Business) -----

interface UsersRoleUser {
  role: UserRole;
  username: string;
  password: string;
  // Admin is the only role the app grants Users access to - Operations and Business don't get
  // the sidebar link.
  accessible: boolean;
}

const USERS_ROLE_USERS: UsersRoleUser[] = [
  { role: 'Admin', username: USERNAME, password: PASSWORD, accessible: true },
  { role: 'Operations', username: OPERATIONS_USERNAME, password: OPERATIONS_PASSWORD, accessible: false },
  { role: 'Business', username: BUSINESS_USERNAME, password: BUSINESS_PASSWORD, accessible: false },
];

/**
 * Runs a light Users-page flow for one logged-in user: logs in, then either confirms the role has
 * no access (Operations/Business today) or verifies the page loads with populated data and search
 * works (Admin) - deliberately lighter than TC70's full create-edit-delete lifecycle, which already
 * covers the Admin flow exhaustively; this test's own job is confirming role-based access, not
 * re-running that lifecycle three times.
 */
async function runUsersRoleFlow(
  page: Page,
  loginPage: LoginPage,
  userPage: UserPage,
  richReport: RichReport,
  user: UsersRoleUser,
): Promise<void> {
  await test.step(`Log in as ${user.role} (${maskUsername(user.username)})`, async () => {
    await loginPage.goto();
    await loginPage.login(user.username, user.password);
    await loginPage.submit();
    await loginPage.assertLoginSuccess();
  });

  if (!user.accessible) {
    await test.step(`Verify Users is not accessible to the ${user.role} role`, async () => {
      await userPage.assertUsersNotAccessible();
      richReport.highlight(
        `${user.role} - Users Access`,
        { Role: user.role, Result: 'Users nav link hidden from the sidebar' },
        'success',
      );
    });
    await userPage.logout();
    return;
  }

  await test.step(`[${user.role}] Users page loads and search narrows the table`, async () => {
    await userPage.goto();
    const usernames = await userPage.getTableUsernames();
    expect(usernames.length, 'Users table has no rows').toBeGreaterThan(0);

    const searchValue = usernames[0];
    await userPage.searchUsers(searchValue);
    await userPage.assertSearchResultsMatch(searchValue);
    await userPage.clearSearch();

    richReport.fact(`${user.role} - Users Page`, `Opened successfully - ${usernames.length} user(s) displayed, search verified`);
    await richReport.screenshot(page, `${user.role} - Users page loaded`, { fullPage: false });
  });

  await userPage.logout();
}

test('TC71 - Verify Users page role-based access for the Admin, Operations, and Business roles @regression', async ({
  page,
  loginPage,
  userPage,
  richReport,
}) => {
  richReport.scenario(
    'For each of the Admin, Operations, and Business roles: log in and verify Users\' actual access behavior for ' +
      'that role. Where accessible (Admin today), verify the page loads with populated data and that search ' +
      'narrows results. Where not accessible (Operations and Business today), verify that denial directly.',
  );
  richReport.fact('Application URL', BASE_URL);

  await page.setViewportSize({ width: 1920, height: 1080 });

  const rolesValidated: string[] = [];
  for (const user of USERS_ROLE_USERS) {
    richReport.fact(`${user.role} Username`, maskUsername(user.username));
    await runUsersRoleFlow(page, loginPage, userPage, richReport, user);
    rolesValidated.push(user.role);
  }

  richReport.list('Roles Validated', rolesValidated);
  richReport.highlight(
    'Users Role-Based Access',
    { Result: 'Verified the Users page flow for Admin, and verified actual (denied) access for Operations and Business' },
    'success',
  );
});
