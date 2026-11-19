import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.ts'

// Tests run with the app's own configuration, and with the library of real land at hand as the
// app's worker has it (see vitest.setup.ts).
export default mergeConfig(viteConfig, defineConfig({ test: { setupFiles: ['./vitest.setup.ts'] } }))
