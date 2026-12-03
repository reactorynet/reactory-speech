const path = require('path');
const server = process.env.REACTORY_SERVER || path.resolve(__dirname, '../../..');
module.exports = {
  rootDir: __dirname, testEnvironment: 'node',
  testMatch: ['<rootDir>/__tests__/unit/*.test.ts'],
  transform: { '^.+\\.tsx?$': [require.resolve('ts-jest'), {
    tsconfig: { target: 'es2020', module: 'commonjs', esModuleInterop: true, experimentalDecorators: true, emitDecoratorMetadata: true },
    diagnostics: false, isolatedModules: true,
  }] },
  moduleNameMapper: { '^@reactory/server-core/(.*)$': `${server}/src/$1` },
};
