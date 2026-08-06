import { test } from '../fixtures/page-fixtures';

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

test('LG_TC_01 - Verify that the user can log in to the Incyte Dashboard successfully @smoke', async ({ page, loginPage, richReport }) => {
  richReport.scenario('Verify that a user can log in to the Incyte Dashboard with valid credentials.');
  richReport.fact('Application URL', BASE_URL);
  richReport.fact('Username', maskUsername(USERNAME));
  richReport.fact('Password', maskPassword());

  await loginPage.goto();
  await loginPage.highlightLoginForm();
  await richReport.screenshot(page, 'Login page', { fullPage: false });
  await loginPage.clearHighlights();

  await loginPage.login(USERNAME, PASSWORD);
  await loginPage.highlightCredentialFields();
  await richReport.screenshot(page, 'Entering credentials', { fullPage: false });
  await loginPage.clearHighlights();

  await loginPage.submit();
  await loginPage.assertLoginSuccess();
  await richReport.screenshot(page, 'Home page after login', { fullPage: false });

  richReport.highlight('Login', { Result: 'Signed in successfully' }, 'success');
});
