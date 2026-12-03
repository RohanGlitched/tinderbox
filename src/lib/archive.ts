// Archive keys served by /api/v1/record?archive=: record/boards/<YYYY-MM-DD>-<HHMM>[-sealed].json, nothing else (no path traversal).
export const ARCHIVE_KEY = /^record\/boards\/[0-9]{4}-[0-9]{2}-[0-9]{2}-[0-9]{4}(-sealed)?\.json$/;
export const isArchiveKey = (k: string) => ARCHIVE_KEY.test(k);
