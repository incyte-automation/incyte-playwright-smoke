# Running the tests

## Headed mode (visible browser)

```powershell
npx playwright test --headed
```

## Headless mode (no visible browser)


```powershell
$env:HEADLESS = "1"; npx playwright test
```



```bash
HEADLESS=1 npx playwright test
```
