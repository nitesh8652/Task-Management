const { AndroidConfig, withAndroidStyles } = require('expo/config-plugins');

/** Colour of what Android draws itself, such as the date picker and the text cursor. Works in light and dark mode. */
module.exports = (config, color) => withAndroidStyles(config, (styles) => {
  styles.modResults = AndroidConfig.Styles.assignStylesValue(styles.modResults, {
    add: true, parent: AndroidConfig.Styles.getAppThemeGroup(), name: 'colorAccent', value: color,
  });
  return styles;
});
