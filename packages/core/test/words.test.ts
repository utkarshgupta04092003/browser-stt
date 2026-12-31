import { describe, expect, it } from "vitest";
import { joinWords } from "../src/index";

describe("joinWords", () => {
  it("spaces words except the first and joined ones, keeping text verbatim", () => {
    expect(
      joinWords([
        { text: "Hello", join: true },
        { text: "there" },
        { text: ".", join: true },
        { text: "\n", join: true },
        { text: "Bye" },
      ]),
    ).toBe("Hello there.\n Bye");
    expect(joinWords([])).toBe("");
  });
});
