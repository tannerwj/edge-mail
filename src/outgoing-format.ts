import sanitize, { type Tag } from "sanitize-html";

export function safeOutgoingFormat(html: string) {
  return sanitize(html, {
    allowedTags: [
      "p",
      "br",
      "strong",
      "em",
      "u",
      "s",
      "a",
      "ul",
      "ol",
      "li",
      "blockquote",
      "h2",
      "h3",
    ],
    allowedAttributes: { a: ["href"], ol: ["start"] },
    allowedSchemes: ["https", "http", "mailto"],
    allowProtocolRelative: false,
    transformTags: {
      a: (_tag, { href }): Tag =>
        href && /^(https?:\/\/|mailto:)/i.test(href)
          ? { tagName: "a", attribs: { href } }
          : { tagName: "span", attribs: {} },
    },
  });
}
