/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // The app's own identity: a calm client teal, with cool greys.
        accent: { DEFAULT: '#0d9488', dark: '#0f766e', light: '#2dd4bf', soft: '#0d94881a' },
        neutral: {
          50: '#f5f8f9',
          100: '#edf1f3',
          200: '#dfe6e9',
          300: '#c6d1d6',
          400: '#91a1a9',
          500: '#64747d',
          600: '#4a5860',
          700: '#36424a',
          800: '#222b31',
          850: '#1a2126',
          900: '#141a1e',
          950: '#0c1114',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: {
        soft: '0 1px 2px rgba(16,24,40,.04), 0 4px 16px rgba(16,24,40,.06)',
        float: '0 8px 30px rgba(16,24,40,.12)',
      },
      keyframes: {
        pop: { from: { opacity: 0, transform: 'scale(.97) translateY(4px)' }, to: { opacity: 1, transform: 'none' } },
        fade: { from: { opacity: 0 }, to: { opacity: 1 } },
        up: { from: { transform: 'translateY(100%)' }, to: { transform: 'none' } },
        shake: { '0%,100%': { transform: 'none' }, '20%,60%': { transform: 'translateX(-6px)' }, '40%,80%': { transform: 'translateX(6px)' } },
      },
      animation: {
        pop: 'pop .16s ease-out',
        fade: 'fade .16s ease-out',
        up: 'up .22s cubic-bezier(.2,.8,.2,1)',
        shake: 'shake .35s ease-in-out',
      },
    },
  },
  plugins: [],
};
