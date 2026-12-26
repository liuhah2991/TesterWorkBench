/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        paper: 'var(--bg-primary)',
        sidebar: 'var(--bg-sidebar)',
        ink: 'var(--text-primary)',
        muted: 'var(--text-secondary)',
        faint: 'var(--text-tertiary)',
        teal: 'var(--accent)',
        line: 'var(--border)',
      },
      borderRadius: { DEFAULT: '6px', lg: '8px' },
    },
  },
  plugins: [],
};
