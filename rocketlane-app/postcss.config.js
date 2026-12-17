// rli's webpack runs postcss-loader with this file on widget CSS. The widget's CSS is prebuilt (apps/web), so only autoprefixer.
module.exports = {
  plugins: {
    autoprefixer: {},
  },
};
