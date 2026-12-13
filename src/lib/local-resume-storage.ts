import 'server-only';

type LocalTailoredResume = {
  userId: string;
  bytes: Uint8Array;
};

const globalForLocalResumeStorage = globalThis as typeof globalThis & {
  __localTailoredResumes__?: Map<string, LocalTailoredResume>;
};

const localTailoredResumes = globalForLocalResumeStorage.__localTailoredResumes__ ?? new Map<string, LocalTailoredResume>();
globalForLocalResumeStorage.__localTailoredResumes__ = localTailoredResumes;

/** Keep generated PDFs in process memory for the isolated, non-production demo. */
export function storeLocalTailoredResume(userId: string, versionId: string, bytes: Uint8Array): void {
  localTailoredResumes.set(versionId, { userId, bytes: Uint8Array.from(bytes) });
}

/** Return a generated PDF only when both its version id and owner match. */
export function getLocalTailoredResume(userId: string, versionId: string): Uint8Array | null {
  const file = localTailoredResumes.get(versionId);
  return file?.userId === userId ? Uint8Array.from(file.bytes) : null;
}

/** Remove generated PDFs for one demo identity when its resume is deleted. */
export function deleteLocalTailoredResumes(userId: string): void {
  for (const [versionId, file] of localTailoredResumes) {
    if (file.userId === userId) localTailoredResumes.delete(versionId);
  }
}
