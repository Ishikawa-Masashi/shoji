export default {
  plugins: {
    // Tailwind CSS v4 moved its PostCSS plugin to a separate package and now
    // handles vendor prefixing internally, so autoprefixer is no longer needed.
    '@tailwindcss/postcss': {}
  }
}
