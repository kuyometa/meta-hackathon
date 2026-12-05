// Metro config (#36): bundle the demo-room GLBs (assets/demo/meshes) as assets, so the
// WebView viewer can show the real meshes offline. Everything else is Expo's default.
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
config.resolver.assetExts.push('glb');

module.exports = config;
