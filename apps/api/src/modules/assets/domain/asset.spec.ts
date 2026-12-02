import { UserId } from '../../../shared/domain';
import {
  Asset,
  AssetId,
  FileTooLargeException,
  ImageTooLargeException,
  InvalidFileContentException,
  sanitizeFileName,
  UnsupportedFileTypeException,
} from './index';

const now = new Date('2026-12-01T10:00:00.000Z');
const request = (overrides: Partial<Parameters<typeof Asset.request>[0]> = {}) =>
  Asset.request({
    id: AssetId.generate(),
    workspaceId: '0b7d4c1e-8a9f-4b2c-a1d3-5e6f7a8b9c0d',
    boardId: '1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f',
    uploadedBy: UserId.generate(),
    fileName: 'photo.png',
    mimeType: 'image/png',
    size: 1000,
    now,
    ...overrides,
  });

const inspection = {
  mimeType: 'image/png',
  width: 800,
  height: 600,
  size: 990,
  checksum: 'a'.repeat(64),
};

describe('Asset', () => {
  it('starts PENDING with a storage key derived from ids only', () => {
    const asset = request({ fileName: '../../etc/passwd.png' });
    const s = asset.toSnapshot();
    expect(s.status).toBe('PENDING');
    expect(s.storageKey).toBe(`workspaces/${s.workspaceId}/boards/${s.boardId}/${s.id}`);
    expect(s.originalFileName).toBe('passwd.png');
  });

  it('accepts only supported image types and sizes', () => {
    expect(() => request({ mimeType: 'image/svg+xml' })).toThrow(UnsupportedFileTypeException);
    expect(() => request({ mimeType: 'text/html' })).toThrow(UnsupportedFileTypeException);
    expect(() => request({ size: 11 * 1024 * 1024 })).toThrow(FileTooLargeException);
  });

  it('becomes READY only when the content matches the declared type and limits', () => {
    const asset = request();
    expect(() => asset.complete({ ...inspection, mimeType: 'image/gif' }, now)).toThrow(
      InvalidFileContentException,
    );
    expect(() => asset.complete({ ...inspection, width: 20_000 }, now)).toThrow(
      ImageTooLargeException,
    );
    expect(() => asset.complete({ ...inspection, width: 9000, height: 9000 }, now)).toThrow(
      ImageTooLargeException,
    );
    asset.complete(inspection, now);
    expect(asset.toSnapshot()).toMatchObject({
      status: 'READY',
      size: 990,
      width: 800,
      height: 600,
    });
    // Idempotent.
    asset.complete({ ...inspection, size: 1 }, now);
    expect(asset.toSnapshot().size).toBe(990);
  });

  it('is abandoned when PENDING for more than an hour', () => {
    const asset = request();
    expect(asset.isAbandoned(new Date(now.getTime() + 59 * 60_000))).toBe(false);
    expect(asset.isAbandoned(new Date(now.getTime() + 61 * 60_000))).toBe(true);
  });
});

describe('sanitizeFileName', () => {
  it('strips paths, quotes and control characters', () => {
    expect(sanitizeFileName('C:\\Users\\me\\"shot"\u0007.png')).toBe('shot.png');
    expect(sanitizeFileName('   ')).toBe('image');
  });
});
