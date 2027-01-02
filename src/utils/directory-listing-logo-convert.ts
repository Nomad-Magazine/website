/**
 * Browser-side listing logo conversion to WebP.
 * Canvas encode when the browser supports it; Safari/others that fall back to PNG
 * get a WASM encode via @jsquash/webp so PNG/JPG/SVG still work.
 */
import encode from '@jsquash/webp/encode'
import {
  isWebpLogoBytes,
  LISTING_LOGO_INPUT_MAX_BYTES,
  LISTING_LOGO_MAX_EDGE,
  LISTING_LOGO_UPLOAD_MAX_BYTES,
  sniffListingLogoKind,
} from './directory-listing-logo'

async function fileToImageBitmap(file: Blob): Promise<ImageBitmap> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file)
    } catch {
      // SVG and some Safari paths need an <img> decode fallback.
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.decoding = 'async'
    img.src = url
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, img.naturalWidth || img.width)
    canvas.height = Math.max(1, img.naturalHeight || img.height)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not read that image. Try a PNG, JPG or WebP file.')
    ctx.drawImage(img, 0, 0)
    return await createImageBitmap(canvas)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function scaledSize(width: number, height: number) {
  const scale = Math.min(1, LISTING_LOGO_MAX_EDGE / Math.max(width, height, 1))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

async function canvasToWebpBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), 'image/webp', 0.9)
  })
  if (blob && isWebpLogoBytes(new Uint8Array(await blob.arrayBuffer()))) return blob

  // Some browsers (older Safari) ignore the WebP type and return PNG bytes labelled as webp.
  const dataUrl = canvas.toDataURL('image/webp', 0.9)
  if (!dataUrl.startsWith('data:image/webp')) return null
  const res = await fetch(dataUrl)
  const fromUrl = await res.blob()
  return isWebpLogoBytes(new Uint8Array(await fromUrl.arrayBuffer())) ? fromUrl : null
}

async function wasmEncodeWebp(imageData: ImageData): Promise<Blob> {
  const encoded = await encode(imageData, { quality: 90 })
  const bytes = encoded instanceof Uint8Array ? encoded : new Uint8Array(encoded)
  if (!isWebpLogoBytes(bytes)) throw new Error("Your browser can't convert this image. Upload a WebP logo instead.")
  return new Blob([bytes], { type: 'image/webp' })
}

/** Convert an owner/upload logo to a WebP File ready for directory-owner-logos. */
export async function convertListingLogoToWebpFile(file: File): Promise<File> {
  if (!file?.size) throw new Error('Use a PNG, JPG, WebP or SVG image.')
  if (file.size > LISTING_LOGO_INPUT_MAX_BYTES) throw new Error('That image is too large. Use one under 10 MB.')

  const sourceBytes = new Uint8Array(await file.arrayBuffer())
  const kind = sniffListingLogoKind(sourceBytes)
  if (!kind) throw new Error('Use a PNG, JPG, WebP or SVG image.')

  if (kind === 'webp' && sourceBytes.byteLength <= LISTING_LOGO_UPLOAD_MAX_BYTES) {
    // Keep small WebP originals (also covers Safari when canvas cannot re-encode).
    return new File([sourceBytes], 'logo.webp', { type: 'image/webp' })
  }

  const bitmap = await fileToImageBitmap(new Blob([sourceBytes], { type: file.type || `image/${kind}` }))
  try {
    const { width, height } = scaledSize(bitmap.width, bitmap.height)
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not read that image. Try a PNG, JPG or WebP file.')
    ctx.drawImage(bitmap, 0, 0, width, height)

    let blob = await canvasToWebpBlob(canvas)
    if (!blob) {
      blob = await wasmEncodeWebp(ctx.getImageData(0, 0, width, height))
    }
    if (blob.size > LISTING_LOGO_UPLOAD_MAX_BYTES) throw new Error('Logo must be under 2 MB after conversion.')
    return new File([blob], 'logo.webp', { type: 'image/webp' })
  } catch (err) {
    if (err instanceof Error && /PNG|JPG|WebP|SVG|large|convert|2 MB|10 MB/.test(err.message)) throw err
    throw new Error('Could not read that image. Try a PNG, JPG, WebP or SVG file.')
  } finally {
    bitmap.close()
  }
}
