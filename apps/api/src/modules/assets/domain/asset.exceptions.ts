import { DomainException } from '../../../shared/domain';

/** Also returned when the caller cannot see the asset's board, so assets are not revealed. */
export class AssetNotFoundException extends DomainException {
  readonly reason = 'ASSET_NOT_FOUND';
  readonly category = 'NOT_FOUND' as const;
  constructor() {
    super('Asset not found');
  }
}

export class AssetPermissionDeniedException extends DomainException {
  readonly reason = 'ASSET_PERMISSION_DENIED';
  readonly category = 'FORBIDDEN' as const;
  constructor() {
    super('You cannot add or remove files on this board');
  }
}

export class UnsupportedFileTypeException extends DomainException {
  readonly reason = 'UNSUPPORTED_FILE_TYPE';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('Only PNG, JPEG, WebP and GIF images are supported');
  }
}

export class FileTooLargeException extends DomainException {
  readonly reason = 'FILE_TOO_LARGE';
  readonly category = 'RULE_VIOLATION' as const;
  constructor(maxBytes: number) {
    super(`Files can be at most ${Math.round(maxBytes / 1024 / 1024)} MB`);
  }
}

export class InvalidFileContentException extends DomainException {
  readonly reason = 'INVALID_FILE_CONTENT';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('The file content does not match its type');
  }
}

export class ImageTooLargeException extends DomainException {
  readonly reason = 'IMAGE_DIMENSIONS_EXCEEDED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('The image dimensions are too large');
  }
}

export class StorageQuotaExceededException extends DomainException {
  readonly reason = 'STORAGE_QUOTA_EXCEEDED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('The workspace storage quota is exhausted');
  }
}

export class UploadNotFoundException extends DomainException {
  readonly reason = 'UPLOAD_NOT_FOUND';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('The file was not uploaded (or the upload expired)');
  }
}

export class UrlNotAllowedException extends DomainException {
  readonly reason = 'URL_NOT_ALLOWED';
  readonly category = 'RULE_VIOLATION' as const;
  constructor() {
    super('This address cannot be previewed');
  }
}
