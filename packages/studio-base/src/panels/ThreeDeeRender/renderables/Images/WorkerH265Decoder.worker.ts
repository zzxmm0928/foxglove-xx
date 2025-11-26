// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as Comlink from "comlink";
import { createFFmpeg, fetchFile } from "@ffmpeg/ffmpeg";

// Initialize FFmpeg instance
const ffmpeg = createFFmpeg({
  log: false, // Set to true for debugging
  corePath: "https://unpkg.com/@ffmpeg/core@0.12.6/dist/ffmpeg-core.js",
});

// Constants for file operations
const INPUT_FILE = "input.h265";
const OUTPUT_FILE = "output.bmp";

/**
 * Initializes the FFmpeg instance by loading the core WASM module.
 */
async function initialize(): Promise<void> {
  if (!ffmpeg.isLoaded()) {
    await ffmpeg.load();
  }
}

/**
 * Decodes a single H265 frame using ffmpeg.wasm.
 * 
 * @param data - The H265 encoded frame data
 * @returns The decoded image data as ImageData
 */
async function decode(data: Uint8Array): Promise<ImageData> {
  try {
    // Ensure FFmpeg is initialized
    if (!ffmpeg.isLoaded()) {
      await initialize();
    }

    // Write the H265 data to a virtual file
    ffmpeg.FS("writeFile", INPUT_FILE, data);

    // Use FFmpeg to decode the H265 frame to BMP
    // The command extracts a single frame and converts it to BMP format
    await ffmpeg.run(
      "-i", INPUT_FILE,         // Input file
      "-frames:v", "1",        // Extract only one frame
      "-pix_fmt", "rgba",      // Output pixel format as RGBA
      OUTPUT_FILE                // Output file
    );

    // Read the decoded BMP file
    const bmpData = ffmpeg.FS("readFile", OUTPUT_FILE);

    // Clean up virtual files
    ffmpeg.FS("unlink", INPUT_FILE);
    ffmpeg.FS("unlink", OUTPUT_FILE);

    // Create a canvas to draw the image data
    const canvas = new OffscreenCanvas(1, 1); // We'll resize it later
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Could not create canvas context");
    }

    // Create blob from the decoded data
    const blob = new Blob([bmpData.buffer], { type: "image/bmp" });
    const imageBitmap = await createImageBitmap(blob);

    // Resize canvas to match the image dimensions
    canvas.width = imageBitmap.width;
    canvas.height = imageBitmap.height;

    // Draw the image bitmap to the canvas
    ctx.drawImage(imageBitmap, 0, 0);

    // Extract the image data
    const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);

    // Return the image data, transferring ownership of the buffer to the main thread
    return Comlink.transfer(imageData, [imageData.data.buffer]);
  } catch (error) {
    console.error("H265 decoding error:", error);
    throw new Error(`Failed to decode H265 frame: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// Expose the service functions to the main thread
export const service = {
  initialize,
  decode,
};

Comlink.expose(service);
