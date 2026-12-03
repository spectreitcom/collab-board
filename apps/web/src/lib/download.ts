/** Longest side of an exported image (browsers fail on larger canvases). */
export const MAX_EXPORT_SIDE = 8_192;

/** Starts a browser download of the blob. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** File name from the board name (characters not allowed in file names removed) with the extension. */
export function exportFileName(boardName: string, extension = 'png'): string {
  // Characters not allowed in file names, and control characters (U+0000–U+001F).
  const base =
    boardName
      // eslint-disable-next-line no-control-regex
      .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'board';
  return `${base.slice(0, 100)}.${extension}`;
}
