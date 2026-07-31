import { test, expect } from '../fixtures/page-fixtures';
import { EXPECTED_ROLE_OPTIONS, DEFAULT_ROLE } from '../pages/user.page';

// Credentials are loaded from .env via dotenv (configured in playwright.config.ts)
const BASE_URL = process.env.BASE_URL ?? '';
const USERNAME = process.env.APP_USERNAME ?? '';
const PASSWORD = process.env.APP_PASSWORD ?? '';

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
  richReport.fact('Password', '*'.repeat(PASSWORD.length));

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

    await test.step('Edit validation - open the searched user\'s Edit form, change nothing', async () => {
      await userPage.openEditUserModal(searchValue);
      await expect
        .poll(async () => (await userPage.getModalText()).includes(`Edit — ${searchValue}`))
        .toBe(true);
      await richReport.screenshot(page, 'Edit User - Opened', { fullPage: false });

      expect(await userPage.getUsernameFieldValue()).toBe(searchValue);
      richReport.fact('Edit User Validation', `Edit form opened for: ${searchValue}`);

      await userPage.cancelUserForm();
    });
  });

  await test.step("Add User validation - every field and role card must work, but the form is cancelled at the end, never saved", async () => {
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

  await test.step('Close without saving - this test only verifies the form\'s fields, not user creation', async () => {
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
