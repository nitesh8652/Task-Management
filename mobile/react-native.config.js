// expo-router installs these for its drawer, which this app does not use. Left out of the Android build: it is
// smaller and faster without them, and their file paths are too long for Windows.
const unused = ['react-native-gesture-handler', 'react-native-reanimated', 'react-native-worklets'];

module.exports = {
  dependencies: Object.fromEntries(unused.map((name) => [name, { platforms: { android: null } }])),
};
