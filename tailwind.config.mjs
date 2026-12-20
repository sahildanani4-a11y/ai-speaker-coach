/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './app/**/*.{js,ts,jsx,tsx,mdx}',
    './components/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['var(--font-display)', 'system-ui', 'sans-serif'],
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      colors: {
        duo: {
          bg: '#131F24',
          surface: '#1A2B32',
          elevated: '#202F36',
          border: '#37464F',
          'border-strong': '#4B5E68',
          ink: '#F1F7FB',
          soft: '#B8C7CE',
          muted: '#7E949F',
          green: '#58CC02',
          'green-dark': '#46A302',
          'green-tint': '#1D3316',
          blue: '#1CB0F6',
          'blue-dark': '#1899D6',
          'blue-tint': '#173345',
          'blue-border': '#1CB0F6',
          orange: '#FF9600',
          'orange-dark': '#CC7800',
          'orange-tint': '#352613',
          yellow: '#FFC800',
          'yellow-dark': '#E5A900',
          red: '#FF4B4B',
          'red-dark': '#EA2B2B',
          'red-tint': '#3A1D22',
          purple: '#CE82FF',
          'purple-dark': '#A55EEA',
          'purple-tint': '#2E1E3F',
        },
      },
    },
  },
  plugins: [],
};
