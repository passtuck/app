import { computeMasterKey, type KdfParams } from './core/kdf';

interface Request {
  password: string;
  salt: string;
  kdf: KdfParams;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

scope.onmessage = async ({ data }) => {
  try {
    const key = await computeMasterKey(data.password, data.salt, data.kdf);
    scope.postMessage({ key }, [key.buffer as ArrayBuffer]);
  } catch {
    scope.postMessage({ failed: true });
  }
};
