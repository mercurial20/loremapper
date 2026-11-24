// Tests generate maps as the app generates them: with the library of real land, which the app's
// worker loads over the network (without it the generator carves the land itself). It is read
// when a test first makes a map: tests that make none pay nothing for it. And the library of the
// whole Earth, which a map's land is laid from where the Earth's tiles can be read (the tests that
// try that give the generator tiles of their own: none reads the net).
import { readFileSync } from 'node:fs'
import { inflateRawSync } from 'node:zlib'
import { parseLandLibraryWith, setLandLibrary } from './src/terrain/generators/earth/engine/realLand.ts'
import { parseEarthWith, setEarth } from './src/terrain/generators/earth/engine/earth.ts'

setLandLibrary(() => {
  const file = readFileSync(new URL('./public/relief/land.bin', import.meta.url))
  return parseLandLibraryWith(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, (bytes) => inflateRawSync(bytes))
})

setEarth(() => {
  const file = readFileSync(new URL('./public/relief/earth.bin', import.meta.url))
  return parseEarthWith(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer, (bytes) => inflateRawSync(bytes))
})
