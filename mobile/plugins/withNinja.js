const { withAppBuildGradle } = require('expo/config-plugins');

const MARK = '// Newer ninja for Windows';
const CODE = `
${MARK}: the one in the Android SDK cannot handle paths over 260 characters. See SETUP.md.
if (System.getenv("NINJA_PATH")) {
    android.defaultConfig.externalNativeBuild.cmake.arguments("-DCMAKE_MAKE_PROGRAM=" + System.getenv("NINJA_PATH").replace("\\\\", "/"))
}
`;

/** Lets the build use the ninja in the NINJA_PATH environment variable. Without it nothing changes. */
module.exports = (config) => withAppBuildGradle(config, (gradle) => {
  if (!gradle.modResults.contents.includes(MARK)) gradle.modResults.contents += CODE;
  return gradle;
});
