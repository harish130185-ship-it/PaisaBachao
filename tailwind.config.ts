import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#E8F8F0',
          100: '#D1F2E1',
          200: '#A3E4C4',
          300: '#6ECFA2',
          400: '#35B37C',
          500: '#0F9A6E',
          600: '#087F5B',
          700: '#065F46',
          800: '#054B37',
          900: '#043A2B',
          950: '#02241B',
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
