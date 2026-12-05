// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*', 'viewer/dist/*'],
  },
  {
    // react-three-fiber JSX uses Three.js props (args, attach, intensity, position…).
    files: ['src/scene/**/*.tsx'],
    rules: { 'react/no-unknown-property': 'off' },
  },
]);
