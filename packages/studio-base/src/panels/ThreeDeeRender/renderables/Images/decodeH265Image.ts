// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import { WorkerH265Decoder } from "./WorkerH265Decoder";

// Singleton instance of the H265 decoder
let decoderInstance: WorkerH265Decoder | null = null;
let isInitializing = false;
let initializationPromise: Promise<void> | null = null;

/**
 * Initializes the H265 decoder singleton instance if it doesn't exist and isn't already initializing.
 * Uses a lock pattern to prevent multiple initialization attempts.
 */
async function getOrInitializeDecoder(): Promise<WorkerH265Decoder> {
  if (decoderInstance) {
    return decoderInstance;
  }

  if (isInitializing && initializationPromise) {
    // If initialization is already in progress, wait for it to complete
    await initializationPromise;
    if (decoderInstance) {
      return decoderInstance;
    }
  }

  // Otherwise, start initialization
  isInitializing = true;
  try {
    decoderInstance = new WorkerH265Decoder();
    initializationPromise = decoderInstance.initialize();
    await initializationPromise;
    return decoderInstance;
  } finally {
    isInitializing = false;
    initializationPromise = null;
  }
}

/**
 * Decodes an H265 compressed image frame using the worker-based decoder.
 * 
 * @param data - The H265 encoded frame data
 * @returns A promise that resolves to the decoded ImageData
 */
export async function decodeH265Image(data: Uint8Array): Promise<ImageData> {
  try {
    const decoder = await getOrInitializeDecoder();
    return await decoder.decode(data);
  } catch (error) {
    console.error("Error decoding H265 image:", error);
    throw new Error(`Failed to decode H265 image: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/**
 * Terminates and cleans up the H265 decoder instance.
 * Should be called when the decoder is no longer needed to free resources.
 */
export function disposeH265Decoder(): void {
  if (decoderInstance) {
    decoderInstance.terminate();
    decoderInstance = null;
  }
}

/**
 * Checks if a given encoding is H265/hevc
 * 
 * @param encoding - The encoding string to check
 * @returns True if the encoding is H265, false otherwise
 */
export function isH265Encoding(encoding: string): boolean {
  return (
    encoding.toLowerCase() === "h265"
    || encoding.toLowerCase() === "hevc"
    || encoding.toLowerCase() === "hevc/h265"
  );
}
