import {
  createMessage,
  decrypt,
  decryptKey,
  encrypt,
  readKey,
  readMessage,
  readPrivateKey,
} from "openpgp/lightweight";
import PostalMime from "postal-mime";
import { armorStart } from "../src/pgp-format";

const bytes = new TextEncoder();
const decoder = new TextDecoder();
const maxDecoded = 25 * 1024 * 1024;
const armoredKeyLimit = 128 * 1024;

function base64(value: Uint8Array) {
  let binary = "";
  for (let i = 0; i < value.length; i += 8192)
    binary += String.fromCharCode(...value.subarray(i, i + 8192));
  return btoa(binary);
}

export async function publicKey(value: string) {
  if (
    value.length > armoredKeyLimit ||
    !value.trimStart().startsWith("-----BEGIN PGP PUBLIC KEY BLOCK-----")
  )
    throw Error("Paste an armored OpenPGP public key.");
  const key = await readKey({ armoredKey: value.trim() });
  if (key.isPrivate()) throw Error("Use only a public key here.");
  await key.getEncryptionKey();
  return key;
}

export async function encryptBody({
  subject,
  body,
  recipient,
  ownKey,
}: {
  subject: string;
  body: string;
  recipient: Awaited<ReturnType<typeof publicKey>>;
  ownKey: string;
}) {
  const data = bytes.encode(body);
  if (data.byteLength > 48000) throw Error("Use up to 48 KB of message text.");
  const privateSubject =
    subject
      .match(/[\s\S]{1,12}/gu)
      ?.map((word) => "=?UTF-8?B?" + base64(bytes.encode(word)) + "?=")
      .join("\r\n ") || "";
  const mime = [
    "Subject: " + privateSubject,
    'Content-Type: text/plain; charset=UTF-8; protected-headers="v1"',
    "Content-Transfer-Encoding: base64",
    "",
    base64(data).replace(/.{76}(?=.)/g, "$&\r\n"),
    "",
  ].join("\r\n");
  const encryptionKeys = ownKey.trim() ? [recipient, await publicKey(ownKey)] : [recipient];
  return encrypt({
    message: await createMessage({ binary: bytes.encode(mime) }),
    encryptionKeys,
    format: "armored",
  });
}

function attachmentBytes(raw: ArrayBuffer | Uint8Array | string) {
  if (typeof raw === "string") throw Error("Could not read the encrypted MIME part.");
  return new Uint8Array(raw);
}

async function encryptedPacket(raw: ArrayBuffer) {
  const mail = await PostalMime.parse(raw, { attachmentEncoding: "arraybuffer" });
  const wrapper = mail.headers.find((h) => h.key === "content-type")?.value || "";
  if (/^multipart\/encrypted\b/i.test(wrapper)) {
    const [control, data] = mail.attachments;
    if (
      control?.mimeType !== "application/pgp-encrypted" ||
      !data ||
      !/^Version:[ \t]*1$/im.test(decoder.decode(attachmentBytes(control.content)).trim())
    )
      throw Error("This message has an invalid OpenPGP MIME envelope.");
    const binary = attachmentBytes(data.content);
    const header = decoder.decode(binary.subarray(0, 96));
    return {
      mime: true,
      packet: armorStart(header)
        ? await readMessage({ armoredMessage: decoder.decode(binary).trim() })
        : await readMessage({ binaryMessage: binary }),
    };
  }
  return { mime: false, packet: await readMessage({ armoredMessage: (mail.text || "").trim() }) };
}

export async function openEncrypted(raw: ArrayBuffer, armoredKey: string, passphrase: string) {
  if (armoredKey.length > armoredKeyLimit) throw Error("Use an OpenPGP private key under 128 KB.");
  const { mime, packet } = await encryptedPacket(raw);
  const key = await readPrivateKey({ armoredKey: armoredKey.trim() });
  const unlocked = key.isDecrypted() ? key : await decryptKey({ privateKey: key, passphrase });
  const clear = await decrypt({
    message: packet,
    decryptionKeys: unlocked,
    format: "binary",
    config: { maxDecompressedMessageSize: maxDecoded },
  });
  if (clear.data.byteLength > maxDecoded)
    throw Error("Decrypted message exceeds the mail size limit.");
  if (!mime) return { subject: "", body: decoder.decode(clear.data), files: [] };
  const mail = await PostalMime.parse(clear.data, { attachmentEncoding: "arraybuffer" });
  return {
    subject: mail.subject || "",
    body: mail.text || "No plain-text message part.",
    files: mail.attachments.map((part) => ({
      id: crypto.randomUUID(),
      name:
        (part.filename || "attachment")
          .split(/[\\/]/)
          .at(-1)
          ?.replace(/[\p{Cc}\p{Cf}]/gu, "") || "attachment",
      bytes: attachmentBytes(part.content),
    })),
  };
}
