/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // V1 (Lovable) palette: primary hsl(270 50% 40%) = 700, accent hsl(270 70% 55%) = 500
        brand: {
          50: '#f6f1fc', 100: '#ede3f9', 200: '#dcc8f3', 300: '#c19fea', 400: '#a56ee3',
          500: '#8c3cdd', 600: '#7a2fc6', 700: '#663399', 800: '#552a80', 900: '#3f1f60',
        },
        ink: { DEFAULT: '#271b32', soft: '#73677e', faint: '#9a90a3' },
        sidebar: '#faf9fb',
      },
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', 'Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
      },
      // Colour changes and the press effect share one transition (see index.css)
      transitionProperty: { colors: 'color, background-color, border-color, fill, stroke, scale, box-shadow' },
      transitionTimingFunction: { DEFAULT: 'cubic-bezier(.22,.8,.3,1)', spring: 'cubic-bezier(.3,1.45,.5,1)' },
      boxShadow: {
        raised: 'inset 0 1px 0 rgba(255,255,255,.18), 0 1px 2px rgba(63,31,96,.35), 0 3px 8px -3px rgba(63,31,96,.4)',
        card: '0 2px 8px -2px rgba(39,27,50,.08)',
        medium: '0 4px 16px -4px rgba(39,27,50,.12)',
        glow: '0 0 24px rgba(140,60,221,.25)',
      },
    },
  },
  plugins: [],
};
