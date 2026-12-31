import { StreamLanguage } from "@codemirror/language";
import { bloodLine } from "../engine/syntax";

type State = ReturnType<typeof bloodLine> & { index: number };

export const bloodLanguage = StreamLanguage.define<State>({
  name: "Blood",
  languageData: { commentTokens: { line: "//" }, closeBrackets: { brackets: ["(", "[", "{", "'", '"'] } },
  startState: () => ({ continued: "", runs: [], index: 0 }),
  copyState: state => ({ ...state }),
  token(stream, state) {
    if (stream.sol()) {
      const result = bloodLine(stream.string, state.continued);
      state.continued = result.continued;
      state.runs = result.runs;
      state.index = 0;
    }
    const run = state.runs[state.index++];
    if (!run || run.end <= stream.pos) {
      stream.skipToEnd();
      return null;
    }
    stream.pos = run.end;
    return run.kind || null;
  },
});
