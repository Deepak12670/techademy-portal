/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        brand: ['Montserrat', 'Inter', 'system-ui', 'sans-serif'],
        sans: ['Inter', 'system-ui', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['"JetBrains Mono"', 'ui-monospace', 'Menlo', 'monospace'],
      },
      colors: {
        navy: { 950: '#0b1220', 900: '#111a2e', 800: '#18233b', 700: '#22304d', 600: '#334366' },
        brand: { 50: '#eef5ff', 100: '#d9e8ff', 200: '#b6d3ff', 300: '#8cbaff', 400: '#5d97f0', 500: '#2f74e6', 600: '#1f5fd1', 700: '#1a4fae', 800: '#173f87' },
        ink: { 900: '#0f172a', 800: '#1e293b', 700: '#334155', 600: '#475569', 500: '#64748b', 400: '#94a3b8', 300: '#cbd5e1', 200: '#e2e8f0', 100: '#f1f5f9', 50: '#f8fafc' },
      },
      boxShadow: {
        card: '0 1px 2px rgba(15,23,42,.05), 0 1px 3px rgba(15,23,42,.06)',
        lift: '0 8px 24px -8px rgba(15,23,42,.18)',
      },
      keyframes: {
        pulsering: { '0%': { boxShadow: '0 0 0 0 rgba(220,38,38,.45)' }, '100%': { boxShadow: '0 0 0 8px rgba(220,38,38,0)' } },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
      },
      animation: { pulsering: 'pulsering 1.6s ease-out infinite', shimmer: 'shimmer 1.4s infinite' },
    },
  },
  plugins: [],
};
