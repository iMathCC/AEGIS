import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/coverage/**',
      '**/.wrangler/**',
      '**/worker-configuration.d.ts',
      'docs/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      globals: {
        ...globals.browser,
        ...globals.worker,
        ...globals.node,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    files: ['apps/web/**/*.{ts,tsx}'],
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
    },
  },
  {
    // O D1 aceita 100 parâmetros por consulta: lista de tamanho variável usa
    // `inList` (packages/db/src/id-list.ts), que envia a lista em um só.
    files: ['apps/api/src/**/*.ts', 'packages/db/src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'drizzle-orm',
              importNames: ['inArray', 'notInArray'],
              message: 'Use inList de @personal-os/db: o D1 aceita só 100 parâmetros por consulta.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector:
            "TaggedTemplateExpression[tag.name='sql'] TemplateElement[tail=false][value.raw=/\\bIN\\s*\\(?\\s*$/i]",
          message: 'Use inList de @personal-os/db: o D1 aceita só 100 parâmetros por consulta.',
        },
      ],
    },
  },
  {
    // Só regras que apontam defeito e não dependem de tipos (o lint continua rápido).
    // As de estilo ficam de fora de propósito; a análise completa é feita à parte.
    files: ['**/*.{ts,tsx,js,mjs}'],
    plugins: { sonarjs },
    rules: {
      'sonarjs/no-all-duplicated-branches': 'error',
      'sonarjs/no-identical-conditions': 'error',
      'sonarjs/no-identical-expressions': 'error',
      'sonarjs/no-element-overwrite': 'error',
      'sonarjs/no-empty-collection': 'error',
      'sonarjs/no-extra-arguments': 'error',
      'sonarjs/no-use-of-empty-return-value': 'error',
      'sonarjs/no-useless-increment': 'error',
      'sonarjs/for-loop-increment-sign': 'error',
      'sonarjs/non-existent-operator': 'error',
      'sonarjs/no-unthrown-error': 'error',
      'sonarjs/generator-without-yield': 'error',
      'sonarjs/comma-or-logical-or-case': 'error',
      'sonarjs/updated-const-var': 'error',
      'sonarjs/no-same-argument-assert': 'error',
      'sonarjs/stateful-regex': 'error',
      'sonarjs/no-literal-call': 'error',
      'sonarjs/no-exclusive-tests': 'error',
      'sonarjs/async-test-assertions': 'error',
      'sonarjs/no-empty-parameterized-test-dataset': 'error',
      'sonarjs/no-hardcoded-passwords': 'error',
      'sonarjs/no-hardcoded-secrets': 'error',
      'sonarjs/hardcoded-secret-signatures': 'error',
      'sonarjs/code-eval': 'error',
      'sonarjs/insecure-cookie': 'error',
      'sonarjs/cookie-no-httponly': 'error',
      'sonarjs/hashing': 'error',
      'sonarjs/no-weak-cipher': 'error',
      'sonarjs/no-weak-keys': 'error',
      'sonarjs/unverified-certificate': 'error',
      'sonarjs/weak-ssl': 'error',
      'sonarjs/cors': 'error',
      'sonarjs/csrf': 'error',
      'sonarjs/confidential-information-logging': 'error',
      'sonarjs/no-hook-setter-in-body': 'error',
      'sonarjs/no-useless-react-setstate': 'error',
      'sonarjs/link-with-target-blank': 'error',
      // Acima disto a função já não se lê nem se testa por partes.
      'sonarjs/cognitive-complexity': ['error', 30],
    },
  },
  {
    files: ['**/*.config.{ts,js}', 'eslint.config.js'],
    languageOptions: {
      globals: globals.node,
    },
  },
  {
    // Scripts operacionais rodam em Node, não no navegador nem no Worker.
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      globals: globals.node,
    },
  },
);
