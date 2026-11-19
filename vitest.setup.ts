// Tests generate maps as the app generates them: with the library of real land, which the app's
// worker loads over the network (without it the generator carves the land itself). It is read
// when a test first makes a map: tests that make none pay nothing for it.
import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { parseLandLibraryWith, setLandLibrary } from './src/terrain/gen/realLand.ts'

setLandLibrary(() => {
  const file = readFileSync(new URL('./public/relief/land.bin', import.meta.url))
  return parseLandLibraryWith(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, (bytes) => inflateRawSync(bytes))
})
