import {
  Bold,
  Italic,
  Underline,
  Strikethrough,
  Heading2,
  List,
  ListOrdered,
  Quote,
  Link2,
  Eraser,
  Undo2,
  Redo2,
} from "lucide-react";
import { templateToken, type TemplateTrigger } from "./inline-template";
import { DOMParser, DOMSerializer, Slice, type MarkType, type Node } from "@tiptap/pm/model";
import { history, redo, undo } from "@tiptap/pm/history";
import { EditorState, Plugin, TextSelection, type Command } from "@tiptap/pm/state";
import { keymap } from "@tiptap/pm/keymap";
import {
  baseKeymap,
  chainCommands,
  exitCode,
  lift,
  setBlockType,
  toggleMark,
  wrapIn,
} from "@tiptap/pm/commands";
import { sinkListItem, liftListItem, splitListItem, wrapInList } from "@tiptap/pm/schema-list";
import { EditorView } from "@tiptap/pm/view";
import { Component, createRef } from "react";
import { textParts } from "../src/rich-text";
import { editorSchema as schema, mailLink } from "./editor-schema";

const { paragraph, heading, blockquote, ordered_list, bullet_list, list_item, hard_break } =
  schema.nodes;
const { strong, em, underline, strike, link } = schema.marks;

type Body = { body: string; format?: string; rich?: boolean };
type Props = {
  value: Body;
  change: (value: Body) => void;
  toolbar: boolean;
  suggest: (trigger?: TemplateTrigger) => void;
  selection?: [number, number];
};

function documentFor({ body, rich, format }: Body) {
  if (format) {
    const parsed = new window.DOMParser().parseFromString(format, "text/html");
    return DOMParser.fromSchema(schema).parse(parsed.body, { preserveWhitespace: true });
  }
  return schema.node(
    "doc",
    null,
    body.split(/\r?\n/).map((line) =>
      paragraph.create(
        null,
        (rich ? textParts(line) : [{ style: "text", text: line }])
          .filter((part) => part.text)
          .map((part) => {
            const style = schema.marks[part.style];
            return schema.text(part.text, style ? [style.create()] : []);
          }),
      ),
    ),
  );
}
function contentOf(doc: Node) {
  const shell = document.createElement("div");
  shell.append(DOMSerializer.fromSchema(schema).serializeFragment(doc.content));
  return {
    body: doc.textBetween(0, doc.content.size, "\n", "\n"),
    format: shell.innerHTML,
    rich: false,
  };
}
const hardBreak: Command = chainCommands(exitCode, (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(hard_break.create()).scrollIntoView());
  return true;
});
const shortcuts = keymap({
  "Mod-b": toggleMark(strong),
  "Mod-i": toggleMark(em),
  "Mod-u": toggleMark(underline),
  "Mod-z": undo,
  "Mod-Shift-z": redo,
  "Mod-y": redo,
  "Shift-Enter": hardBreak,
  Enter: splitListItem(list_item),
  Tab: sinkListItem(list_item),
  "Shift-Tab": liftListItem(list_item),
});
const sizeLimit = new Plugin({
  filterTransaction: (tr) => {
    if (!tr.docChanged) return true;
    const { body, format } = contentOf(tr.doc);
    return body.length <= 130000 && format.length <= 180000;
  },
});
function hasMark(state: EditorState, type: MarkType) {
  const { from, to, $from, empty } = state.selection;
  return empty
    ? type.isInSet(state.storedMarks || $from.marks()) !== undefined
    : state.doc.rangeHasMark(from, to, type);
}
function inBlock(state: EditorState, type: Node["type"]) {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--)
    if ($from.node(depth).type === type) return true;
  return false;
}
const clearMarks: Command = (state, dispatch) => {
  const { from, to } = state.selection;
  dispatch?.(state.tr.removeMark(from, to).setStoredMarks([]));
  return true;
};

export default class RichEditor extends Component<Props, { linkInput?: string }> {
  state: { linkInput?: string } = {};
  private host = createRef<HTMLDivElement>();
  private editor?: EditorView;
  private emitted?: Body;
  private suggest(view: EditorView) {
    const { empty, $from, from } = view.state.selection;
    const token =
      empty && templateToken($from.parent.textBetween(0, $from.parentOffset, "\n", "\n"));
    if (!token) return this.props.suggest();
    this.props.suggest({
      token,
      insert: (body) => {
        const state = view.state;
        if (
          state.selection.from !== from ||
          state.doc.textBetween(from - token.length, from) !== token
        )
          return;
        const slice = new Slice(documentFor({ body }).content, 1, 1);
        view.dispatch(state.tr.replaceRange(from - token.length, from, slice).scrollIntoView());
        view.focus();
      },
    });
  }
  componentDidMount() {
    if (!this.host.current) return;
    const doc = documentFor(this.props.value);
    this.editor = new EditorView(this.host.current, {
      state: EditorState.create({
        doc,
        plugins: [shortcuts, keymap(baseKeymap), history(), sizeLimit],
      }),
      attributes: {
        role: "textbox",
        "aria-label": "Message",
        "aria-multiline": "true",
        class: "rich-input",
        "data-placeholder": "Write a message…",
      },
      handleDOMEvents: {
        click: (_view, event) => {
          if (event.target instanceof Element && event.target.closest("a")) event.preventDefault();
          return false;
        },
      },
      dispatchTransaction: (tr) => {
        const view = this.editor;
        if (!view) return;
        const next = view.state.apply(tr);
        const changed = !next.doc.eq(view.state.doc);
        view.updateState(next);
        if (changed || tr.selectionSet) this.suggest(view);
        if (changed) {
          this.emitted = contentOf(next.doc);
          this.props.change(this.emitted);
        }
        if (this.props.toolbar) this.forceUpdate();
      },
    });
    if (this.props.selection) {
      const offsets = this.props.selection;
      const positions = this.props.value.body.split(/\r?\n/).reduce<number[]>(
        (starts, line) => {
          starts.push(starts[starts.length - 1] + line.length + 1);
          return starts;
        },
        [0],
      );
      const position = (offset: number) => {
        const line = positions.findLastIndex((start) => start <= offset);
        return Math.min(doc.content.size - 1, offset + line + 1);
      };
      this.editor.dispatch(
        this.editor.state.tr.setSelection(
          TextSelection.create(doc, position(offsets[0]), position(offsets[1])),
        ),
      );
      this.editor.focus();
    }
    this.forceUpdate();
  }
  componentDidUpdate(previous: Props) {
    const view = this.editor;
    const { value } = this.props;
    if (
      view &&
      previous.value !== value &&
      (previous.value.body !== value.body ||
        previous.value.format !== value.format ||
        previous.value.rich !== value.rich) &&
      (this.emitted?.body !== value.body ||
        this.emitted?.format !== value.format ||
        this.emitted?.rich !== value.rich)
    ) {
      view.updateState(
        EditorState.create({
          doc: documentFor(value),
          plugins: view.state.plugins,
        }),
      );
      this.forceUpdate();
    }
  }
  componentWillUnmount() {
    this.editor?.destroy();
  }
  private run(command: Command) {
    const view = this.editor;
    if (!view) return;
    view.focus();
    command(view.state, view.dispatch, view);
  }
  private setLink(value: string) {
    const href = mailLink(value);
    const view = this.editor;
    if (!view || (value.trim() && !href)) return;
    const { from, to, empty, $from } = view.state.selection;
    const tr = view.state.tr;
    if (!empty) {
      tr.removeMark(from, to, link);
      if (href) tr.addMark(from, to, link.create({ href }));
    } else {
      const current = $from.marks().find((mark) => mark.type === link);
      if (current) {
        let start = $from.start(),
          end = start;
        $from.parent.forEach((node, offset) => {
          const pos = $from.start() + offset;
          if (pos <= from && !current.isInSet(node.marks)) start = pos + node.nodeSize;
          if (pos >= start && pos <= Math.max(from, end) && current.isInSet(node.marks))
            end = pos + node.nodeSize;
        });
        if (end > start) {
          tr.removeMark(start, end, link);
          if (href) tr.addMark(start, end, link.create({ href }));
        }
      } else if (href) tr.replaceSelectionWith(schema.text(href, [link.create({ href })]), false);
    }
    view.dispatch(tr);
    this.setState({ linkInput: undefined });
    view.focus();
  }
  render() {
    const state = this.editor?.state;
    const active = (type: MarkType) => !!state && hasMark(state, type);
    const inside = (type: Node["type"]) => !!state && inBlock(state, type);
    const tools = [
      ["Bold", Bold, toggleMark(strong), active(strong)],
      ["Italic", Italic, toggleMark(em), active(em)],
      ["Underline", Underline, toggleMark(underline), active(underline)],
      ["Strikethrough", Strikethrough, toggleMark(strike), active(strike)],
      ["Heading", Heading2, setBlockType(inside(heading) ? paragraph : heading), inside(heading)],
      [
        "Bulleted list",
        List,
        inside(bullet_list) ? liftListItem(list_item) : wrapInList(bullet_list),
        inside(bullet_list),
      ],
      [
        "Numbered list",
        ListOrdered,
        inside(ordered_list) ? liftListItem(list_item) : wrapInList(ordered_list),
        inside(ordered_list),
      ],
      ["Quote", Quote, inside(blockquote) ? lift : wrapIn(blockquote), inside(blockquote)],
      ["Clear styles", Eraser, clearMarks],
      ["Undo editing", Undo2, undo],
      ["Redo editing", Redo2, redo],
    ] as const;
    return (
      <div className="rich-compose">
        {this.props.toolbar && (
          <div className="format-tools" role="group" aria-label="Text formatting">
            {tools.map(([label, Icon, command, pressed]) => (
              <button
                key={label}
                type="button"
                className="icon-button quiet"
                title={label}
                aria-label={label}
                aria-pressed={pressed}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => this.run(command)}
              >
                <Icon size={16} />
              </button>
            ))}
            <button
              type="button"
              className="icon-button quiet"
              aria-label="Link"
              title="Link"
              aria-pressed={active(link)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() =>
                this.setState({
                  linkInput:
                    state?.selection.$from.marks().find((mark) => mark.type === link)?.attrs.href ||
                    "",
                })
              }
            >
              <Link2 size={16} />
            </button>
          </div>
        )}
        {this.state.linkInput !== undefined && this.props.toolbar && (
          <form
            className="format-link"
            onSubmit={(e) => {
              e.preventDefault();
              this.setLink(this.state.linkInput ?? "");
            }}
          >
            <input
              aria-label="Link URL"
              placeholder="https://…"
              value={this.state.linkInput}
              autoFocus
              onChange={(e) => this.setState({ linkInput: e.target.value })}
              onKeyDown={(e) => {
                if (e.key !== "Escape") return;
                e.stopPropagation();
                this.setState({ linkInput: undefined });
                this.editor?.focus();
              }}
            />
            <button disabled={!!this.state.linkInput.trim() && !mailLink(this.state.linkInput)}>
              Apply
            </button>
            {active(link) && (
              <button type="button" className="quiet" onClick={() => this.setLink("")}>
                Remove link
              </button>
            )}
          </form>
        )}
        <div ref={this.host} />
      </div>
    );
  }
}
