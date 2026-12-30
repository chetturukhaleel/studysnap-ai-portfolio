import test, { afterEach, describe } from "node:test";
import assert from "node:assert/strict";
import { enhanceImageInBrowser, getImageOutputSize } from "../src/media/browserImageEnhance.js";

const originals = {
  createImageBitmap: globalThis.createImageBitmap,
  document: globalThis.document,
};

afterEach(() => {
  if (originals.createImageBitmap === undefined) delete globalThis.createImageBitmap;
  else globalThis.createImageBitmap = originals.createImageBitmap;
  if (originals.document === undefined) delete globalThis.document;
  else globalThis.document = originals.document;
});

describe("browser image enhancement", () => {
  test("keeps source aspect ratio and respects the 4K bounds", () => {
    assert.deepEqual(getImageOutputSize(1920, 1080), { width: 3840, height: 2160, scale: 2 });
    assert.deepEqual(getImageOutputSize(1920, 1440), { width: 2880, height: 2160, scale: 1.5 });
    assert.deepEqual(getImageOutputSize(1080, 1920), { width: 2160, height: 3840, scale: 2 });
    assert.deepEqual(getImageOutputSize(1000, 1000), { width: 2160, height: 2160, scale: 2.16 });
    assert.deepEqual(getImageOutputSize(8000, 6000), { width: 2880, height: 2160, scale: 0.36 });
    assert.deepEqual(getImageOutputSize(800, 400), { width: 3200, height: 1600, scale: 4 });
  });

  test("decodes and resamples locally, emits a PNG, and releases browser memory", async () => {
    let closed = false;
    let canvasSize = { width: -1, height: -1 };
    let smoothingQuality;
    let drawn;
    const bitmap = { width: 800, height: 400, close: () => { closed = true; } };
    globalThis.createImageBitmap = async () => bitmap;
    globalThis.document = {
      createElement: () => ({
        set width(value) { canvasSize.width = value; },
        get width() { return canvasSize.width; },
        set height(value) { canvasSize.height = value; },
        get height() { return canvasSize.height; },
        getContext: () => ({
          set imageSmoothingEnabled(value) { assert.equal(value, true); },
          set imageSmoothingQuality(value) { smoothingQuality = value; },
          drawImage: (...args) => { drawn = args.slice(1); },
        }),
        toBlob: (callback, type) => callback(new Blob(["png"], { type })),
      }),
    };

    const progress = [];
    const file = { type: "image/png", size: 10, name: "demo.png" };
    const result = await enhanceImageInBrowser(file, { onProgress: (message) => progress.push(message) });

    assert.equal(result.method, "browser-canvas-high-quality-interpolation");
    assert.equal(result.blob.type, "image/png");
    assert.deepEqual([result.width, result.height], [3200, 1600]);
    assert.deepEqual(drawn, [0, 0, 3200, 1600]);
    assert.equal(smoothingQuality, "high");
    assert.equal(progress.length, 3);
    assert.equal(closed, true);
    assert.deepEqual(canvasSize, { width: 0, height: 0 });
  });

  test("rejects over-budget decoded images and closes them", async () => {
    let closed = false;
    globalThis.createImageBitmap = async () => ({ width: 6000, height: 6000, close: () => { closed = true; } });
    await assert.rejects(enhanceImageInBrowser({ type: "image/jpeg", size: 20 }), /too large to decode safely/);
    assert.equal(closed, true);
  });

  test("honors cancellation before allocating a canvas", async () => {
    const controller = new AbortController();
    controller.abort();
    let decoded = false;
    globalThis.createImageBitmap = async () => { decoded = true; return { width: 10, height: 10 }; };
    await assert.rejects(enhanceImageInBrowser({ type: "image/png", size: 1 }, { signal: controller.signal }), { name: "AbortError" });
    assert.equal(decoded, false);
  });

  test("falls back when a browser does not support image decoding options", async () => {
    let calls = 0;
    let closed = false;
    globalThis.createImageBitmap = async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("Unsupported image orientation option");
      return { width: 100, height: 50, close: () => { closed = true; } };
    };
    globalThis.document = {
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ drawImage() {}, imageSmoothingEnabled: false, imageSmoothingQuality: "low" }),
        toBlob: (callback, type) => callback(new Blob(["png"], { type })),
      }),
    };
    const result = await enhanceImageInBrowser({ type: "image/png", size: 1 });
    assert.equal(calls, 2);
    assert.equal(result.width, 400);
    assert.equal(closed, true);
  });
});
