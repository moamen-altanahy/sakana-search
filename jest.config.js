/** Jest runs the TypeScript sources directly through ts-jest: the unit tests import from src/. */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/tests'],
  testMatch: ['**/*.test.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: { module: 'commonjs', target: 'ES2022', strict: false, esModuleInterop: true } }],
  },
  collectCoverageFrom: ['src/lib/**/*.ts', 'src/api/**/*.ts'],
  reporters: ['default', ['jest-junit', { outputDirectory: '.', outputName: 'junit.xml' }]],
};
