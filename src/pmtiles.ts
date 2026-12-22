// Header-only contract for PMTiles v3 range responses. Does not inspect tile payloads.
export function readHeader(bytes: Uint8Array) {
  if (bytes.byteLength < 127 || new TextDecoder().decode(bytes.subarray(0, 7)) !== 'PMTiles' || bytes[7] !== 3)
    throw new Error('Expected a PMTiles v3 header')
  const view = new DataView(bytes.buffer, bytes.byteOffset, 127)
  const coord = (offset: number) => view.getInt32(offset, true) / 1e7
  const west = coord(102), south = coord(106), east = coord(110), north = coord(114)
  if (west < -180 || east > 180 || south < -90 || north > 90 || west >= east || south >= north)
    throw new Error('Invalid PMTiles bounds')
  const minZoom = view.getUint8(100), maxZoom = view.getUint8(101)
  if (minZoom > maxZoom) throw new Error('Inverted zoom range')
  return { minZoom, maxZoom, bbox: [west, south, east, north] }
}
