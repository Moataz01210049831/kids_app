/**
 * Closed beta invitation code as the parent types it: letters, digits, spaces and dashes. The server
 * ignores spaces, dashes and letter case and is the only place that can tell whether a code is valid.
 */
export const INVITE_CODE_PATTERN = /^[A-Za-z0-9 -]{4,40}$/;
