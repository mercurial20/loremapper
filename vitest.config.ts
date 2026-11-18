import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config'

// Tests run with the app's own configuration, and with the library of real relief loaded as the
// app's worker loads it (see vitest.setup.mjs).
export default mergeConfig(viteConfig, defineConfig({ test: { setupFiles: ['./vitest.setup.mjs'] } }))
