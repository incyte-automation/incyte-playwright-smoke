import { test as base } from '@playwright/test';
import { LoginPage } from '../pages/login.page';
import { OperationHomePage } from '../pages/operationHome.page';
import { TacticsPage } from '../pages/tactics.page';
import { TargetListsPage } from '../pages/targetLists.page';
import { VendorConfigPage } from '../pages/vendorConfig.page';
import { VendorOnboardingFormPage } from '../pages/vendorOnboardingForm.page';
import { DataIngestionPage } from '../pages/dataIngestion.page';
import { EngagementReportPage } from '../pages/engagementReport.page';
import { ErrorReportPage } from '../pages/errors.page';
import { UserPage } from '../pages/user.page';
import { RolesPermissionsPage } from '../pages/rolesPermissions.page';
import { ConfigurationPage } from '../pages/configuration.page';
import { RichReport } from '../utils/rich-report';

type PageFixtures = {
  loginPage: LoginPage;
  operationHomePage: OperationHomePage;
  tacticsPage: TacticsPage;
  targetListsPage: TargetListsPage;
  vendorConfigPage: VendorConfigPage;
  vendorOnboardingFormPage: VendorOnboardingFormPage;
  dataIngestionPage: DataIngestionPage;
  engagementReportPage: EngagementReportPage;
  errorReportPage: ErrorReportPage;
  userPage: UserPage;
  rolesPermissionsPage: RolesPermissionsPage;
  configurationPage: ConfigurationPage;
  richReport: RichReport;
};

export const test = base.extend<PageFixtures>({
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },

  operationHomePage: async ({ page }, use) => {
    await use(new OperationHomePage(page));
  },

  tacticsPage: async ({ page }, use) => {
    await use(new TacticsPage(page));
  },

  targetListsPage: async ({ page }, use) => {
    await use(new TargetListsPage(page));
  },

  vendorConfigPage: async ({ page }, use) => {
    await use(new VendorConfigPage(page));
  },

  vendorOnboardingFormPage: async ({ page }, use) => {
    await use(new VendorOnboardingFormPage(page));
  },

  dataIngestionPage: async ({ page }, use) => {
    await use(new DataIngestionPage(page));
  },

  engagementReportPage: async ({ page }, use) => {
    await use(new EngagementReportPage(page));
  },

  errorReportPage: async ({ page }, use) => {
    await use(new ErrorReportPage(page));
  },

  userPage: async ({ page }, use) => {
    await use(new UserPage(page));
  },

  rolesPermissionsPage: async ({ page }, use) => {
    await use(new RolesPermissionsPage(page));
  },

  configurationPage: async ({ page }, use) => {
    await use(new ConfigurationPage(page));
  },

  richReport: async ({}, use, testInfo) => {
    const report = new RichReport();
    await use(report);
    await report.attach(testInfo);
  },
});

export { expect } from '@playwright/test';
