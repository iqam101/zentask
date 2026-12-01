/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#faf5fb', 100: '#f4e8f7', 200: '#e9d2ef', 300: '#d7acdf', 400: '#c06fd0',
          500: '#a347b8', 600: '#86309b', 700: '#66106f', 800: '#55105c', 900: '#3e0b44',
        },
        ink: { DEFAULT: '#1d1624', soft: '#5b5163', faint: '#8d8494' },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      boxShadow: { card: '0 1px 2px rgba(29,22,36,.04), 0 1px 3px rgba(29,22,36,.06)' },
    },
  },
  plugins: [],
};
