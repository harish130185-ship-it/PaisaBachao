import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: 'rgb(var(--pb-brand-50-rgb) / <alpha-value>)',
          100: 'rgb(var(--pb-brand-100-rgb) / <alpha-value>)',
          200: 'rgb(var(--pb-brand-200-rgb) / <alpha-value>)',
          300: 'rgb(var(--pb-brand-300-rgb) / <alpha-value>)',
          400: 'rgb(var(--pb-brand-400-rgb) / <alpha-value>)',
          500: 'rgb(var(--pb-brand-500-rgb) / <alpha-value>)',
          600: 'rgb(var(--pb-brand-600-rgb) / <alpha-value>)',
          700: 'rgb(var(--pb-brand-700-rgb) / <alpha-value>)',
          800: 'rgb(var(--pb-brand-800-rgb) / <alpha-value>)',
          900: 'rgb(var(--pb-brand-900-rgb) / <alpha-value>)',
          950: 'rgb(var(--pb-brand-950-rgb) / <alpha-value>)',
        },
        surface: {
          bg: 'var(--pb-bg)',
          card: 'var(--pb-surface)',
          muted: 'var(--pb-surface-muted)',
        },
        ink: {
          primary: 'var(--pb-text-primary)',
          secondary: 'var(--pb-text-secondary)',
        },
        semantic: {
          income: 'var(--pb-income)',
          expense: 'var(--pb-expense)',
          info: 'var(--pb-info)',
          warning: 'var(--pb-warning)',
        },
      },
      fontFamily: {
        sans: [
          '"Plus Jakarta Sans"',
          'Inter',
          '"Noto Sans Devanagari"',
          'system-ui',
          '-apple-system',
          'Segoe UI',
          'sans-serif',
        ],
      },
      borderRadius: {
        card: '18px',
        btn: '14px',
      },
      transitionDuration: {
        pb: '180ms',
      },
    },
  },
  plugins: [],
};

export default config;
