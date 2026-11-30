export const pgpSubject = "Encrypted message";
export const pgpNotice = "OpenPGP-encrypted message";
const begin = "-----BEGIN PGP MESSAGE-----";
const end = "-----END PGP MESSAGE-----";

export const armorStart = (text: string) => text.trimStart().startsWith(begin);
export const armorEnd = (text: string) => text.trimEnd().endsWith(end);

export function validArmor(text: string) {
  if (!armorStart(text) || !armorEnd(text)) return false;
  const lines = text.trim().split(/\r?\n/).slice(1, -1);
  return lines.some(Boolean) && lines.every((line) => /^[A-Za-z0-9+/=]{0,80}$/.test(line));
}

export function encryptedParts(boundary: string, body: string) {
  return [
    'Content-Type: multipart/encrypted; protocol="application/pgp-encrypted"; boundary="' +
      boundary +
      '"',
    "",
    "--" + boundary,
    "Content-Type: application/pgp-encrypted",
    "",
    "Version: 1",
    "--" + boundary,
    'Content-Type: application/octet-stream; name="encrypted.asc"',
    'Content-Disposition: inline; filename="encrypted.asc"',
    "Content-Transfer-Encoding: 7bit",
    "",
    body.trim().replace(/\r?\n/g, "\r\n"),
    "--" + boundary + "--",
    "",
  ];
}
