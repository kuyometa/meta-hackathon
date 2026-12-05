// The real SafeAreaProvider waits for native inset metrics and renders nothing in Jest;
// use the library's own mock (a default export) instead.
jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);
