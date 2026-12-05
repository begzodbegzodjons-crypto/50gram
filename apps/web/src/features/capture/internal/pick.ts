import type { MediaAttachment, P2PEngine } from '@50gram/shared';
import { kindFromMime } from './kind';
import { CAPTURE_ERRORS } from './state';

const MAX_FILE_BYTES = 50 * 1024 * 1024;

async function collect(
  files: File[],
  engine: P2PEngine,
  onError: (message: string) => void,
): Promise<MediaAttachment[]> {
  const attachments: MediaAttachment[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE_BYTES) {
      onError(CAPTURE_ERRORS.fileTooLarge);
      continue;
    }
    const ref = await engine.putBlob(file, file.name);
    attachments.push({
      kind: kindFromMime(file.type, file.name),
      ref,
      mime: file.type || ref.mime || 'application/octet-stream',
      name: file.name,
    });
  }
  return attachments;
}

/** Fayl tanlash dialogi orqali mediya qo‘shadi; hech qayerga yuklamaydi. */
export function pickFiles(
  engine: P2PEngine,
  accept: string | undefined,
  onError: (message: string) => void,
): Promise<MediaAttachment[]> {
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  if (accept) input.accept = accept;
  input.style.display = 'none';
  document.body.appendChild(input);

  return new Promise<MediaAttachment[]>((resolve) => {
    let finished = false;

    function cleanup(): void {
      input.removeEventListener('change', onChange);
      input.removeEventListener('cancel', onCancel);
      input.parentNode?.removeChild(input);
    }

    function finish(result: MediaAttachment[]): void {
      if (finished) return;
      finished = true;
      cleanup();
      resolve(result);
    }

    function onChange(): void {
      const files = Array.from(input.files ?? []);
      if (files.length === 0) {
        finish([]);
        return;
      }
      void collect(files, engine, onError).then(finish, () => {
        onError(CAPTURE_ERRORS.fileReadFailed);
        finish([]);
      });
    }

    function onCancel(): void {
      finish([]);
    }

    input.addEventListener('change', onChange);
    input.addEventListener('cancel', onCancel);
    input.click();
  });
}
