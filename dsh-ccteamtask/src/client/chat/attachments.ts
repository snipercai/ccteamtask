/** 对话附件队列：本地暂存、按图片/文件分流上传并返回 receipt。 */

export type AttachmentStatus = 'pending' | 'uploading' | 'ready' | 'error';

export interface PendingAttachment {
  id: string;
  file: File;
  status: AttachmentStatus;
  receiptId?: string;
  error?: string;
  loaded?: number;
  total?: number;
}

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

let sequence = 0;

export function createAttachment(file: File): PendingAttachment {
  sequence += 1;
  return {
    id: `a-${Date.now()}-${sequence}`,
    file,
    status: 'pending',
    total: file.size,
  };
}

export function isImageFile(file: File): boolean {
  return IMAGE_TYPES.includes(file.type);
}

/**
 * 上传一个附件。图片走 uploadImage，让宿主还原为可识别的图片；其余按文件上传。
 * @returns 可直接放进 prompt 的 receiptId。
 */
export async function uploadAttachment(
  fileUpload: any,
  sessionId: string,
  attachment: PendingAttachment,
  onProgress?: (loaded: number, total?: number) => void,
): Promise<string> {
  if (!fileUpload || (typeof fileUpload.upload !== 'function' && typeof fileUpload.uploadImage !== 'function')) {
    throw new Error('file upload unavailable');
  }
  const progress = (value: { loaded: number; total?: number }) => {
    onProgress?.(value.loaded, value.total);
  };
  const result = isImageFile(attachment.file)
    ? await fileUpload.uploadImage(
      sessionId,
      attachment.file,
      attachment.file.type,
      attachment.file.name,
      undefined,
      progress,
    )
    : await fileUpload.upload(
      sessionId,
      attachment.file,
      attachment.file.name,
      undefined,
      progress,
    );
  if (!result || result.ok === false) {
    throw new Error(result?.error?.message ?? 'upload failed');
  }
  const receiptId = result.value?.receiptId;
  if (!receiptId) throw new Error('upload receipt missing');
  return String(receiptId);
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
