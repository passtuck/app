import { computeMasterKey, setMasterKeyRunner, type KdfParams } from './core/kdf';

function inWorker(password: string, salt: string, kdf: KdfParams): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./kdfWorker.ts', import.meta.url), { type: 'module' });
    const fail = () => {
      worker.terminate();
      reject(new Error('kdf_worker'));
    };
    worker.onerror = fail;
    worker.onmessageerror = fail;
    worker.onmessage = ({ data }: MessageEvent<{ key?: Uint8Array }>) => {
      if (!data.key) return fail();
      worker.terminate();
      resolve(data.key);
    };
    worker.postMessage({ password, salt, kdf });
  });
}

export async function runMasterKey(password: string, salt: string, kdf: KdfParams): Promise<Uint8Array> {
  try {
    return await inWorker(password, salt, kdf);
  } catch {
    return computeMasterKey(password, salt, kdf);
  }
}

if (typeof Worker === 'function') setMasterKeyRunner(runMasterKey);
