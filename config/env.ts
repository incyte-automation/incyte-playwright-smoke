import * as dotenv from 'dotenv';
import path from 'path';

/** Absolute path to the local environment file used by Playwright and Docker Compose. */
const ENV_FILE_PATH = path.resolve(process.cwd(), '.env');

// This is the framework's single dotenv bootstrap. It happens before any
// configuration value is read, and CI/Docker-injected process variables remain
// supported when the local .env file is intentionally not present in a container.
const dotenvResult = dotenv.config({ path: ENV_FILE_PATH, override: true });
if (dotenvResult.error && (dotenvResult.error as NodeJS.ErrnoException).code !== 'ENOENT') {
  throw new Error(`Unable to load environment file at ${ENV_FILE_PATH}: ${dotenvResult.error.message}`);
}

const REQUIRED_VARIABLES = [
  'BASE_URL',
  'APP_USERNAME',
  'APP_PASSWORD',
  'OPERATIONS_ROLE_USERNAME',
  'OPERATIONS_ROLE_PASSWORD',
  'BUSINESS_ROLE_USERNAME',
  'BUSINESS_ROLE_PASSWORD',
] as const;

const missingVariables = REQUIRED_VARIABLES.filter((name) => !process.env[name]?.trim());
if (missingVariables.length > 0) {
  throw new Error(
    `Missing environment variable${missingVariables.length === 1 ? '' : 's'}:\n` +
      `${missingVariables.join('\n')}\n\n` +
      `Expected location:\n${ENV_FILE_PATH}\n\n` +
      'Create .env from .env.example or provide these variables through the CI/CD or Docker environment.',
  );
}

type Credentials = Readonly<{ username: string; password: string }>;

function credentials(usernameVariable: 'APP_USERNAME' | 'OPERATIONS_ROLE_USERNAME' | 'BUSINESS_ROLE_USERNAME', passwordVariable: 'APP_PASSWORD' | 'OPERATIONS_ROLE_PASSWORD' | 'BUSINESS_ROLE_PASSWORD'): Credentials {
  return Object.freeze({
    username: process.env[usernameVariable]!.trim(),
    password: process.env[passwordVariable]!.trim(),
  });
}

export const env = Object.freeze({
  baseUrl: process.env.BASE_URL!.trim(),
  admin: credentials('APP_USERNAME', 'APP_PASSWORD'),
  operations: credentials('OPERATIONS_ROLE_USERNAME', 'OPERATIONS_ROLE_PASSWORD'),
  business: credentials('BUSINESS_ROLE_USERNAME', 'BUSINESS_ROLE_PASSWORD'),
});

export type UserRole = keyof Pick<typeof env, 'admin' | 'operations' | 'business'>;
