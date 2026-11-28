import globals from 'globals'
import neostandard from 'neostandard'

export default [
  ...neostandard(),
  {
    files: ['public/js/**/*.js'],
    languageOptions: { globals: globals.browser, sourceType: 'script' }
  }
]
