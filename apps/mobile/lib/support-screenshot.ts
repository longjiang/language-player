import * as ImageManipulator from 'expo-image-manipulator';
import { File } from 'expo-file-system';
import type { ImagePickerAsset } from 'expo-image-picker';
import {
  SUPPORT_SCREENSHOT_INPUT_MAX_BYTES, SUPPORT_SCREENSHOT_MAX_BYTES,
  supportScreenshotAttempts, type SupportScreenshotPart,
} from '@langplayer/shared';
import { filePart } from './form-data-part';

export function releaseSupportScreenshot(shot: SupportScreenshotPart) {
  try { new File(shot.preview).delete(); } catch { /* already cleaned up */ }
}

export async function prepareSupportScreenshot(asset: ImagePickerAsset): Promise<SupportScreenshotPart> {
  if ((asset.fileSize ?? new File(asset.uri).size ?? 0) > SUPPORT_SCREENSHOT_INPUT_MAX_BYTES ||
      asset.mimeType && !/^image\/(jpeg|png|webp|heic|heif|gif)$/i.test(asset.mimeType)) throw new Error('invalid_screenshot');
  for (const { width, height, quality } of supportScreenshotAttempts(asset.width, asset.height)) {
    const output = await ImageManipulator.manipulateAsync(asset.uri, [{ resize: { width, height } }],
      { format: ImageManipulator.SaveFormat.JPEG, compress: quality });
    const file = new File(output.uri);
    const byteSize = file.size;
    if (output.uri !== asset.uri && byteSize > 0 && byteSize <= SUPPORT_SCREENSHOT_MAX_BYTES) {
      return { preview: output.uri, byteSize, part: filePart({
        name: 'screenshot.jpg', type: 'image/jpeg', bytes: () => file.bytes(),
      }) };
    }
    if (output.uri !== asset.uri) try { file.delete(); } catch { /* cleanup best effort */ }
  }
  throw new Error('screenshot_too_large');
}
