import { Schema, type MarkSpec, type NodeSpec } from "@tiptap/pm/model";

export function mailLink(input: string) {
  try {
    const url = new URL(input.trim());
    return ["https:", "http:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

const block = (tag: string, content: string, group?: string): NodeSpec => ({
  content,
  group,
  parseDOM: [{ tag }],
  toDOM: () => [tag, 0],
});
const mark = (tag: string, alternate: string[] = []): MarkSpec => ({
  parseDOM: [tag, ...alternate].map((element) => ({ tag: element })),
  toDOM: () => [tag, 0],
});

export const editorSchema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: block("p", "inline*", "block"),
    heading: {
      ...block("h2", "inline*", "block"),
      attrs: { level: { default: 2 } },
      parseDOM: [{ tag: "h2" }, { tag: "h3", attrs: { level: 3 } }],
      toDOM: (node) => [node.attrs.level === 3 ? "h3" : "h2", 0],
    },
    blockquote: { ...block("blockquote", "block+", "block"), defining: true },
    bullet_list: block("ul", "list_item+", "block"),
    ordered_list: {
      ...block("ol", "list_item+", "block"),
      attrs: { order: { default: 1 } },
      parseDOM: [
        { tag: "ol", getAttrs: (node) => ({ order: Number(node.getAttribute("start")) || 1 }) },
      ],
      toDOM: (node) => ["ol", { start: node.attrs.order }, 0],
    },
    list_item: { ...block("li", "paragraph block*"), defining: true },
    hard_break: {
      inline: true,
      group: "inline",
      selectable: false,
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"],
    },
    text: { group: "inline" },
  },
  marks: {
    strong: mark("strong", ["b"]),
    em: mark("em", ["i"]),
    underline: mark("u"),
    strike: mark("s", ["del", "strike"]),
    link: {
      attrs: { href: {} },
      inclusive: false,
      parseDOM: [
        {
          tag: "a[href]",
          getAttrs: (el) => {
            const href = mailLink(el.getAttribute("href") || "");
            return href ? { href } : false;
          },
        },
      ],
      toDOM: (value) => ["a", { href: value.attrs.href }, 0],
    },
  },
});
