const path = require('node:path');
const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);
// People's colours are shared with the website, so that everyone has the same colour in both.
config.watchFolders = [...(config.watchFolders ?? []), path.resolve(__dirname, '../client/src/lib')];
module.exports = config;
