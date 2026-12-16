import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  plugins: [
    {
      name: 'nightrun-shader-comments',
      apply: 'build',
      transform(code, id) {
        // Vite minifies JavaScript but preserves GLSL inside template strings.
        // Drop full-line comments in our shader modules, retaining line numbers.
        if (!/\/src\/[^/]+\.ts$/.test(id) || id.includes('/node_modules/') || !code.includes('gl_')) return
        return { code: code.replace(/^[ \t]*\/\/ [^\r\n]*/gm, ''), map: null }
      },
    },
  ],
  server: {
    // Keep screenshots, captured frames and authoring files out of HMR.
    watch: { ignored: ['**/.playtest/**', '**/.vercel/**', '**/sources/**', '**/assets/NIGHTRUN*'] },
  },
  build: {
    target: 'es2022',
    assetsInlineLimit: 80000,
    chunkSizeWarningLimit: 900,
    modulePreload: false,
  },
})
