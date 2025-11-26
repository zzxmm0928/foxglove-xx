// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as Comlink from "comlink";

import { ComlinkWrap } from "@foxglove/den/worker";

/**
 * Provides a worker that can decode H265 video frames on a background thread.
 * Uses ffmpeg.wasm for hardware-accelerated decoding of H265 compressed video data.
 */

type WorkerService = (typeof import("./WorkerH265Decoder.worker"))["service"];
export class WorkerH265Decoder {
  #remote: Comlink.Remote<WorkerService>;
  #dispose: () => void;

  public constructor() {
    const { remote, dispose } = ComlinkWrap<WorkerService>(
      new Worker(
        // foxglove-depcheck-used: babel-plugin-transform-import-meta
        new URL("./WorkerH265Decoder.worker", import.meta.url),
      ),
    );
    this.#remote = remote;
    this.#dispose = dispose;
  }

  /**
   * Initializes the H265 decoder with the necessary ffmpeg.wasm resources.
   * This should be called before attempting to decode any frames.
   */
  public async initialize(): Promise<void> {
    return await this.#remote.initialize();
  }

  /**
   * Decodes a single H265 frame from the provided data buffer.
   * The input data is copied to the worker, and the decoded result is transferred back to the main thread.
   * 
   * @param data - The H265 encoded video frame data
   * @returns The decoded image data
   */
  public async decode(data: Uint8Array): Promise<ImageData> {
    return await this.#remote.decode(data);
  }

  /**
   * Terminates the worker and releases all resources.
   */
  public terminate(): void {
    this.#dispose();
  }
}
