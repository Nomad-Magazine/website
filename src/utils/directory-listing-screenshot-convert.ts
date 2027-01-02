/**
 * Browser-side listing website-screenshot conversion to WebP at 16:10.
 * Canvas encode when the browser supports it; Safari/others that fall back to PNG
 * get a WASM encode via @jsquash/webp.
 */
import encode from '@jsquash/webp/encode'
import {
  isWebpScreenshotBytes,
  LISTING_SCREENSHOT_HEIGHT,
  LISTING_SCREENSHOT_INPUT_MAX_BYTES,
  LISTING_SCREENSHOT_UPLOAD_MAX_BYTES,
  LISTING_SCREENSHOT_WIDTH,
  sniffListingScreenshotKind,
} from './directory-listing-screenshot'

async function fileToImageBitmap(file: Blob): Promise<ImageBitmap> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(file)
    } catch {
      // Some Safari paths need an <img> decode fallback.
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

/** Cover-crop source into the Spotlight card aspect (16:10 → 800×500). */
function coverCropRect(srcW: number, srcH: number, destW: number, destH: number) {
  const scale = Math.max(destW / Math.max(srcW, 1), destH / Math.max(srcH, 1))
  const cropW = destW / scale
  const cropH = destH / scale
  return {
    sx: Math.max(0, (srcW - cropW) / 2),
    sy: Math.max(0, (srcH - cropH) / 2),
    sw: Math.min(srcW, cropW),
    sh: Math.min(srcH, cropH),
  }
}

async function canvasToWebpBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((value) => resolve(value), 'image/webp', 0.85)
  })
  if (blob && isWebpScreenshotBytes(new Uint8Array(await blob.arrayBuffer()))) return blob

  const dataUrl = canvas.toDataURL('image/webp', 0.85)
  if (!dataUrl.startsWith('data:image/webp')) return null
  const res = await fetch(dataUrl)
  const fromUrl = await res.blob()
  return isWebpScreenshotBytes(new Uint8Array(await fromUrl.arrayBuffer())) ? fromUrl : null
}

async function wasmEncodeWebp(imageData: ImageData): Promise<Blob> {
  const encoded = await encode(imageData, { quality: 85 })
  const bytes = encoded instanceof Uint8Array ? encoded : new Uint8Array(encoded)
  if (!isWebpScreenshotBytes(bytes)) {
    throw new Error("Your browser can't convert this image. Upload a WebP screenshot instead.")
  }
  return new Blob([bytes], { type: 'image/webp' })
}

/** Convert an owner screenshot to a WebP File ready for directory-owner-logos. */
export async function convertListingScreenshotToWebpFile(file: File): Promise<File> {
  if (!file?.size) throw new Error('Use a PNG, JPG or WebP image.')
  if (file.size > LISTING_SCREENSHOT_INPUT_MAX_BYTES) throw new Error('That image is too large. Use one under 10 MB.')

  const sourceBytes = new Uint8Array(await file.arrayBuffer())
  const kind = sniffListingScreenshotKind(sourceBytes)
  if (!kind) throw new Error('Use a PNG, JPG or WebP image.')

  const bitmap = await fileToImageBitmap(new Blob([sourceBytes], { type: file.type || `image/${kind}` }))
  try {
    const width = LISTING_SCREENSHOT_WIDTH
    const height = LISTING_SCREENSHOT_HEIGHT
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Could not read that image. Try a PNG, JPG or WebP file.')
    const crop = coverCropRect(bitmap.width, bitmap.height, width, height)
    ctx.drawImage(bitmap, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, width, height)

    let blob = await canvasToWebpBlob(canvas)
    if (!blob) {
      blob = await wasmEncodeWebp(ctx.getImageData(0, 0, width, height))
    }
    if (blob.size > LISTING_SCREENSHOT_UPLOAD_MAX_BYTES) {
      throw new Error('Screenshot must be under 2 MB after conversion.')
    }
    return new File([blob], 'screenshot.webp', { type: 'image/webp' })
  } catch (err) {
    if (err instanceof Error && /PNG|JPG|WebP|large|convert|2 MB|10 MB/.test(err.message)) throw err
    throw new Error('Could not read that image. Try a PNG, JPG or WebP file.')
  } finally {
    bitmap.close()
  }
}
