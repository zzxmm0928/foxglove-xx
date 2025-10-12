// This Source Code Form is subject to the terms of the Mozilla Public
// License, v2.0. If a copy of the MPL was not distributed with this
// file, You can obtain one at http://mozilla.org/MPL/2.0/

/**
 * 测试浏览器是否支持WebCodecs API进行H.265解码
 */
export async function testH265Support(): Promise<boolean> {
  // 检查浏览器是否支持WebCodecs API
  if (typeof window === 'undefined' || typeof window.VideoDecoder === 'undefined') {
    return false;
  }

  try {
    // 检查是否支持H.265/HEVC编解码器
    const configs = await VideoDecoder.getCapabilities();
    if (!configs) {
      return false;
    }
    
    // 检查是否支持H.265/HEVC解码
    const support = await VideoDecoder.isConfigSupported({
      codec: 'hev1.1.6.L93.B0', // H.265基本配置
    });
    
    return support.supported;
  } catch (error) {
    console.error('Error checking H.265 support:', error);
    return false;
  }
}

/**
 * 使用WebCodecs API解码H.265数据
 */
export async function decodeH265ToBitmap(
  data: Uint8Array,
  width?: number,
  height?: number
): Promise<ImageBitmap> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || typeof window.VideoDecoder === 'undefined') {
      reject(new Error('WebCodecs API not supported'));
      return;
    }

    let outputFrame: VideoFrame | null = null;
    let decoder: VideoDecoder | null = null;

    // 配置解码器
    // 注意：我们只提供codec，不指定width和height，让解码器自动检测
    const decoderConfig: VideoDecoderConfig = {
      codec: 'hev1.1.6.L93.B0', // H.265基本配置
    };
    // 如果提供了width和height，添加到配置中
    if (width !== undefined && height !== undefined) {
      decoderConfig.width = width;
      decoderConfig.height = height;
    }
    // 创建解码器
    decoder = new VideoDecoder({
      output: (frame) => {
        if (outputFrame) {
          outputFrame.close();
        }
        outputFrame = frame;
      },
      error: (error) => {
        reject(new Error(`Video decoding error: ${error.message}`));
        if (outputFrame) {
          outputFrame.close();
        }
        if (decoder) {
          decoder.close();
        }
      },
    });

    try {
      decoder.configure(decoderConfig);
      
      // 将数据包装为EncodedVideoChunk
      const chunk = new EncodedVideoChunk({
        type: 'key',
        data: data,
        timestamp: 0,
        duration: 0,
      });
      
      decoder.decode(chunk);
      
      // 等待解码完成
      decoder.flush().then(() => {
        if (outputFrame) {
          createImageBitmap(outputFrame).then((bitmap) => {
            outputFrame.close();
            decoder?.close();
            resolve(bitmap);
          }).catch((error) => {
            reject(new Error(`Creating image bitmap failed: ${error.message}`));
            outputFrame.close();
            decoder?.close();
          });
        } else {
          reject(new Error('No frame decoded'));
          decoder.close();
        }
      }).catch((error) => {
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