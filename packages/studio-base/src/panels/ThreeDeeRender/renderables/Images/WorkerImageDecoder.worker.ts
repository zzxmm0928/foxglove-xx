// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

import * as Comlink from "comlink";

import type { RawImage, CompressedImage } from "@foxglove/schemas";

import { decodeRawImage, RawImageOptions } from "./decodeImage";
import type { Image as RosImage, CompressedImage as RosCompressedImage } from "../../ros";

function decode(image: RosImage | RawImage, options: Partial<RawImageOptions>): ImageData {
  const result = new ImageData(image.width, image.height);
  decodeRawImage(image, options, result.data);
  return Comlink.transfer(result, [result.data.buffer]);
}

/**
 * 在WebWorker中处理H.265解码
 */
async function decodeCompressedImage(
  image: RosCompressedImage | CompressedImage,
  resizeWidth?: number
): Promise<ImageBitmap> {
  // 检查是否在Worker环境中
  if (typeof self === 'undefined' || typeof (self as any).createImageBitmap !== 'function') {
    throw new Error('createImageBitmap not supported in this environment');
  }

  // 检查是否为H.265格式
  const format = image.format.toLowerCase();
  if (format.includes("hevc") || format.includes("h265")) {
    try {
      // 检查浏览器是否支持WebCodecs API进行H.265解码
      if (typeof (self as any).VideoDecoder !== 'undefined') {
        const VideoDecoder = (self as any).VideoDecoder;
        const EncodedVideoChunk = (self as any).EncodedVideoChunk;
        const support = await VideoDecoder.isConfigSupported({
          codec: 'hev1.1.6.L93.B0', // H.265基本配置
        });

        if (support.supported) {
          return new Promise((resolve, reject) => {
            let outputFrame: any = null;
            let decoder: any = null;

            try {
              // 配置解码器
              const decoderConfig: any = {
                codec: 'hev1.1.6.L93.B0', // H.265基本配置
              };
              // 如果提供了width和height，添加到配置中
              if ('width' in image && 'height' in image) {
                decoderConfig.width = image.width;
                decoderConfig.height = image.height;
              }

              // 创建解码器
              decoder = new VideoDecoder({
                output: (frame: any) => {
                  if (outputFrame) {
                    outputFrame.close();
                  }
                  outputFrame = frame;
                },
                error: (error: Error) => {
                  reject(new Error(`Video decoding error: ${error.message}`));
                  if (outputFrame) {
                    outputFrame.close();
                  }
                  if (decoder) {
                    decoder.close();
                  }
                },
              });

              decoder.configure(decoderConfig);

              // 将数据包装为EncodedVideoChunk
              const chunk = new EncodedVideoChunk({
                type: 'key',
                data: new Uint8Array(image.data),
                timestamp: 0,
                duration: 0,
              });

              decoder.decode(chunk);

              // 等待解码完成
              decoder.flush().then(() => {
                if (outputFrame) {
                  (self as any).createImageBitmap(outputFrame).then((bitmap: ImageBitmap) => {
                    outputFrame.close();
                    decoder.close();
                    resolve(bitmap);
                  }).catch((error: Error) => {
                    reject(new Error(`Creating image bitmap failed: ${error.message}`));
                    outputFrame.close();
                    decoder.close();
                  });
                } else {
                  reject(new Error('No frame decoded'));
                  decoder.close();
                }
              }).catch((error: Error) => {
                reject(new Error(`Flushing decoder failed: ${error.message}`));
                if (outputFrame) {
                  outputFrame.close();
                }
                decoder.close();
              });
            } catch (error) {
              reject(new Error(`Decoder configuration failed: ${error instanceof Error ? error.message : String(error)}`));
              if (outputFrame) {
                outputFrame.close();
              }
              if (decoder) {
                decoder.close();
              }
            }
          });
        }
      }
    } catch (error) {
      console.error('Error in H.265 decoding:', error);
    }
  }

  // 对于非H.265格式或H.265解码失败的情况，使用标准的createImageBitmap方法
  const mimeType = format.includes("hevc") || format.includes("h265") ? 'video/mp4' : `image/${format}`;
  const bitmapData = new Blob([image.data], { type: mimeType });
  const bitmap = await (self as any).createImageBitmap(bitmapData, { resizeWidth });
  return bitmap;
}

export const service = {
  decode,
  decodeCompressedImage,
};
Comlink.expose(service);
