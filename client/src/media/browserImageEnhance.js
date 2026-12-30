const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_INPUT_PIXELS = 32_000_000;
const MAX_OUTPUT_WIDTH = 3840;
const MAX_OUTPUT_HEIGHT = 2160;
const MAX_OUTPUT_PIXELS = MAX_OUTPUT_WIDTH * MAX_OUTPUT_HEIGHT;

export function getImageOutputSize(width, height) {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
    throw new Error("The selected image has invalid dimensions.");
  }
  const maxWidth = width === height ? MAX_OUTPUT_HEIGHT : width > height ? MAX_OUTPUT_WIDTH : MAX_OUTPUT_HEIGHT;
  const maxHeight = width === height ? MAX_OUTPUT_HEIGHT : height > width ? MAX_OUTPUT_WIDTH : MAX_OUTPUT_HEIGHT;
  const scale = Math.min(maxWidth / width, maxHeight / height);
  const outputScale = Math.min(scale, 4);
  const outputWidth = Math.max(1, Math.round(width * outputScale));
  const outputHeight = Math.max(1, Math.round(height * outputScale));
  if (outputWidth * outputHeight > MAX_OUTPUT_PIXELS) throw new Error("The output image exceeds the browser safety limit.");
  return { width: outputWidth, height: outputHeight, scale: outputScale };
}

function getInputPixelLimit() {
  const memoryGb = Number(globalThis.navigator?.deviceMemory);
  return Number.isFinite(memoryGb) && memoryGb > 0 && memoryGb <= 4
    ? Math.min(MAX_INPUT_PIXELS, 20_000_000)
    : MAX_INPUT_PIXELS;
}

function assertNotCanceled(signal) {
  if (signal?.aborted) throw new DOMException("Image enhancement canceled", "AbortError");
}

function canvasToPng(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error("The browser could not encode the enhanced PNG."));
    }, "image/png");
  });
}

/**
 * Resize an image in the user's browser with the browser's high quality
 * Canvas resampler. This is conventional interpolation, not AI super-resolution.
 */
export async function enhanceImageInBrowser(file, { signal, onProgress = () => {} } = {}) {
  if (!file || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Please select a JPG, PNG, or WEBP image.");
  }
  if (file.size > MAX_FILE_BYTES) throw new Error("Images must be 20 MB or smaller.");
  if (typeof globalThis.createImageBitmap !== "function") {
    throw new Error("This browser does not support safe local image decoding. Try an up-to-date version of Chrome, Edge, Firefox, or Safari.");
  }

  let bitmap;
  let canvas;
  const startedAt = performance.now();
  try {
    assertNotCanceled(signal);
    onProgress("Decoding image locally…");
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    } catch (error) {
      if (signal?.aborted) throw error;
      // Some older Safari builds accept createImageBitmap but not its options.
      bitmap = await createImageBitmap(file);
    }
    assertNotCanceled(signal);
    const inputPixels = bitmap.width * bitmap.height;
    if (!bitmap.width || !bitmap.height || inputPixels > getInputPixelLimit()) {
      throw new Error("This image is too large to decode safely in this browser. Choose an image with fewer pixels.");
    }

    const output = getImageOutputSize(bitmap.width, bitmap.height);
    onProgress("Resampling locally…");
    canvas = document.createElement("canvas");
    canvas.width = output.width;
    canvas.height = output.height;
    const context = canvas.getContext("2d", { alpha: true });
    if (!context) throw new Error("This browser could not allocate an image canvas.");
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, 0, 0, output.width, output.height);
    assertNotCanceled(signal);

    onProgress("Encoding downloadable PNG…");
    const blob = await canvasToPng(canvas);
    assertNotCanceled(signal);
    return {
      blob,
      width: output.width,
      height: output.height,
      inputWidth: bitmap.width,
      inputHeight: bitmap.height,
      durationMs: Math.round(performance.now() - startedAt),
      method: "browser-canvas-high-quality-interpolation",
    };
  } finally {
    bitmap?.close?.();
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}
