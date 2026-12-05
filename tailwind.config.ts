import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eefaf3',
          100: '#d5f2e1',
          200: '#aee5c7',
          300: '#7ad1a5',
          400: '#45b681',
          500: '#16865c',
          600: '#075b40',
          700: '#064a34',
          800: '#073b2b',
          900: '#062f23',
        },
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'system-ui', '-apple-system', 'sans-serif'],
      },
    },
  },
  plugins: [],
};

export default config;
