# Playwright Automation Framework

## Project Setup

### 1. Clone the QA-Automation Branch

```bash
git clone -b QA-Automation https://github.com/incyte-automation/incyte-playwright-smoke.git
cd incyte-playwright-smoke
```

---

### 2. Install Project Dependencies

```bash
npm install
```

---

### 3. Install Playwright Browser

```bash
npm run install:browsers
```

> **Note:** This command is required only once per machine. If Chromium is already installed, you can skip this step.

---

### 4. Create the Environment File

Copy the `.env.example` file and create a new `.env` file.

**Windows (PowerShell)**

```powershell
Copy-Item .env.example .env
```

**Linux / macOS**

```bash
cp .env.example .env
```

Update the `.env` file with the correct values.

```text
BASE_URL=
USERNAME=
PASSWORD=
```

> **Important**
>
> - Never commit or push the `.env` file to GitHub.
> - Only the `.env.example` file should be committed.

---

# Running the Tests

## Run All Tests (Headed Mode)

```powershell
npx playwright test --headed
```

---

## Run All Tests (Headless Mode)

### Windows (PowerShell)

```powershell
$env:HEADLESS="1"
npx playwright test
```

### Linux / macOS

```bash
HEADLESS=1 npx playwright test
```

---

## Run a Specific Test File

```powershell
npx playwright test tests/Error.spec.ts
```

---

## Run a Specific Test Case

```powershell
npx playwright test tests/Error.spec.ts -g "TC01"
```

Example:

```powershell
npx playwright test tests/Error.spec.ts -g "TC04"
```

---

## Generate the HTML Report

```powershell
npx playwright show-report reports/playwright-report
```

---

# Notes

- Always clone the **QA-Automation** branch.
- Run `npm install` before executing any tests.
- Install Playwright browsers using `npm run install:browsers` (required only once per machine).
- Create a `.env` file from `.env.example` and update it with valid credentials.
- Do **not** push the `.env` file to GitHub.
- If you clone the correct branch and complete the setup steps above, you should not encounter setup-related issues such as:
  - `.env.example not found`
  - `Cannot find module '@playwright/test'`
  - `Browser executable doesn't exist`
- If any test fails after setup, it is most likely due to application behavior, test data, environment changes, or valid application defects—not because of the project setup.