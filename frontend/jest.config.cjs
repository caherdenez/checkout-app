/** @type {import('jest').Config} */
module.exports = {
  // jest-fixed-jsdom = jsdom + the Node globals RTK Query needs (fetch, Request, Response...)
  testEnvironment: 'jest-fixed-jsdom',
  setupFilesAfterEnv: ['<rootDir>/src/test/setup.ts'],
  testMatch: ['<rootDir>/src/**/*.test.{ts,tsx}'],
  transform: {
    '^.+\\.(t|j)sx?$': [
      '@swc/jest',
      {
        jsc: {
          target: 'es2022',
          parser: { syntax: 'typescript', tsx: true },
          transform: { react: { runtime: 'automatic' } },
        },
      },
    ],
  },
  moduleNameMapper: {
    '\\.module\\.css$': 'identity-obj-proxy',
    '\\.(css|svg|png|jpg|jpeg)$': '<rootDir>/src/test/file-stub.ts',
    // `import.meta.env` only exists in Vite: tests use a plain config instead.
    '^(\\.{1,2}/)+appConfig$': '<rootDir>/src/test/config.ts',
  },
  collectCoverageFrom: [
    'src/**/*.{ts,tsx}',
    '!src/main.tsx',
    '!src/appConfig.ts', // reads Vite's import.meta.env, replaced by a plain object under Jest
    '!src/**/*.d.ts',
    '!src/test/**',
    '!src/**/*.test.{ts,tsx}',
  ],
  coverageThreshold: {
    global: { statements: 80, branches: 80, functions: 80, lines: 80 },
    // The card validation is the part of the brief that must be airtight.
    './src/lib/card.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
  },
};
