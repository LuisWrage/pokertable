import babelParser from '@babel/eslint-parser';
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

/**
 * TypeScript 7 has no programming interface any more, so typescript-eslint cannot read this code. Babel reads the
 * syntax; everything about types is the business of `npm run typecheck`.
 */
const typescript = (jsx) => ({
  parser: babelParser,
  parserOptions: {
    requireConfigFile: false,
    babelOptions: {
      babelrc: false,
      configFile: false,
      parserOpts: { plugins: jsx ? ['typescript', 'jsx'] : ['typescript'] },
    },
  },
});

export default [
  { ignores: ['dist/**', '.wrangler/**', 'preview/**', 'docs/**'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  js.configs.recommended,
  // Player names are cleaned of control characters on purpose.
  { rules: { 'no-control-regex': 'off' } },
  {
    files: ['**/*.ts', '**/*.tsx'],
    rules: {
      // The type check knows these better.
      'no-undef': 'off',
      'no-unused-vars': 'off',
      'no-redeclare': 'off',
      'no-dupe-class-members': 'off',
      'constructor-super': 'off',
      'no-restricted-syntax': ['error', { selector: 'TSAnyKeyword', message: 'Kein `any`: den echten Typ nennen oder `unknown` prüfen.' }],
    },
  },
  { files: ['**/*.ts'], languageOptions: typescript(false) },
  { files: ['**/*.tsx'], languageOptions: typescript(true) },
  {
    files: ['src/**/*.{ts,tsx}'],
    plugins: { 'react-hooks': reactHooks },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'error' },
  },
  {
    // What both sides use lives in shared/. The server never reaches into the page, and shared/ into neither of them.
    files: ['party/**/*.ts', 'worker/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ regex: '(^|/)src/', message: 'Gemeinsames gehört nach shared/.' }] }] },
  },
  {
    files: ['shared/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ regex: '(^|/)(src|party|worker)/', message: 'shared/ kennt weder Seite noch Server.' }] }] },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: { 'no-restricted-imports': ['error', { patterns: [{ regex: '(^|/)(party|worker)/', message: 'Gemeinsames gehört nach shared/.' }] }] },
  },
  { files: ['scripts/**/*.cjs'], languageOptions: { sourceType: 'commonjs', globals: globals.node } },
  { files: ['scripts/**/*.mjs', '*.js'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
