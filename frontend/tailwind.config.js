/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // The app's own identity: a deep purple, with true (untinted) greys.
        accent: { DEFAULT: '#7e22ce', dark: '#6b21a8', light: '#c084fc', soft: '#7e22ce1a' },
        neutral: {
          50: '#fafafa',
          100: '#f5f5f5',
          200: '#e5e5e5',
          300: '#d4d4d4',
          400: '#a3a3a3',
          500: '#737373',
          600: '#525252',
          700: '#404040',
          800: '#262626',
          850: '#1c1c1c',
          900: '#171717',
          950: '#0a0a0a',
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
