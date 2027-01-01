import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  parseDelimiterAlign,
  parseMarkdownTables,
  parseTableCellInline,
  splitTableRow,
  tableTouchesRange,
  type TableInline,
} from "../src/shared/tables.ts";

function plain(tokens: TableInline[]): string {
  return tokens
    .map((token) => (token.type === "text" || token.type === "code" ? token.text : plain(token.children)))
    .join("");
}

describe("splitTableRow", () => {
  it("splits a piped row and drops the outer pipes", () => {
    const cells = splitTableRow("| Name | Age |");
    assert.ok(cells);
    assert.deepEqual(
      cells.map((cell) => cell.text),
      ["Name", "Age"]
    );
  });

  it("accepts a row without leading or trailing pipes", () => {
    const cells = splitTableRow("Name | Age");
    assert.ok(cells);
    assert.deepEqual(
      cells.map((cell) => cell.text),
      ["Name", "Age"]
    );
  });

  it("keeps an escaped pipe inside a cell", () => {
    const cells = splitTableRow("| a \\| b | c |");
    assert.ok(cells);
    assert.equal(cells[0].raw, "a \\| b");
    assert.equal(cells[0].text, "a | b");
    assert.equal(cells[1].text, "c");
  });

  it("records document offsets of the trimmed cell text", () => {
    const line = "| Name | Age |";
    const cells = splitTableRow(line, 10);
    assert.ok(cells);
    assert.equal(cells[0].from, 12);
    assert.equal(cells[0].to, 16);
    assert.equal(line.slice(cells[0].from - 10, cells[0].to - 10), "Name");
  });

  it("returns null when the line has no splitting pipe", () => {
    assert.equal(splitTableRow("just text"), null);
  });
});

describe("parseDelimiterAlign", () => {
  it("reads left, centre, right and default alignment", () => {
    assert.equal(parseDelimiterAlign(":---"), "left");
    assert.equal(parseDelimiterAlign(":---:"), "center");
    assert.equal(parseDelimiterAlign("---:"), "right");
    assert.equal(parseDelimiterAlign("---"), null);
  });

  it("rejects a cell that is not a delimiter", () => {
    assert.equal(parseDelimiterAlign("abc"), undefined);
    assert.equal(parseDelimiterAlign(":"), undefined);
  });
});

describe("parseMarkdownTables", () => {
  it("finds a simple table and its body rows", () => {
    const markdown = ["| Name | Age |", "| --- | --- |", "| Ada | 36 |", "| Alan | 41 |"].join("\n");
    const tables = parseMarkdownTables(markdown);
    assert.equal(tables.length, 1);
    assert.equal(tables[0].startLine, 1);
    assert.equal(tables[0].endLine, 4);
    assert.deepEqual(
      tables[0].header.map((cell) => cell.text),
      ["Name", "Age"]
    );
    assert.deepEqual(
      tables[0].rows.map((row) => row.map((cell) => cell.text)),
      [
        ["Ada", "36"],
        ["Alan", "41"],
      ]
    );
    assert.equal(markdown.slice(tables[0].from, tables[0].to), markdown);
  });

  it("reads alignment from the delimiter row", () => {
    const tables = parseMarkdownTables("| L | C | R |\n| :--- | :---: | ---: |\n| a | b | c |");
    assert.deepEqual(tables[0].align, ["left", "center", "right"]);
  });

  it("keeps inline markdown and escaped pipes in cells", () => {
    const tables = parseMarkdownTables("| **Name** | Note |\n| --- | --- |\n| Ada | a \\| b |");
    assert.equal(tables[0].header[0].text, "**Name**");
    assert.equal(tables[0].rows[0][1].text, "a | b");
  });

  it("pads a short body row to the header width", () => {
    const tables = parseMarkdownTables("| A | B |\n| --- | --- |\n| only |");
    assert.deepEqual(
      tables[0].rows[0].map((cell) => cell.text),
      ["only", ""]
    );
  });

  it("skips a table inside a fenced code block", () => {
    const markdown = ["```", "| A | B |", "| --- | --- |", "| 1 | 2 |", "```"].join("\n");
    assert.deepEqual(parseMarkdownTables(markdown), []);
  });

  it("leaves a malformed table as undetected text", () => {
    assert.deepEqual(parseMarkdownTables("| A | B |\n| not a delimiter |\n| 1 | 2 |"), []);
    assert.deepEqual(parseMarkdownTables("| A | B |\n| --- |\n| 1 | 2 |"), []);
    assert.deepEqual(parseMarkdownTables("| A | B |\n| === | === |\n| 1 | 2 |"), []);
  });

  it("does not treat a setext heading as a table", () => {
    assert.deepEqual(parseMarkdownTables("Title\n---\nBody"), []);
  });
});

describe("parseTableCellInline", () => {
  it("leaves snake_case identifiers as text", () => {
    assert.deepEqual(parseTableCellInline("snake_case_name"), [{ type: "text", text: "snake_case_name" }]);
    assert.deepEqual(parseTableCellInline("user_id and group_id"), [{ type: "text", text: "user_id and group_id" }]);
  });

  it("does not italicise spaced asterisks", () => {
    assert.deepEqual(parseTableCellInline("a * b * c"), [{ type: "text", text: "a * b * c" }]);
    assert.deepEqual(parseTableCellInline("2 * 3 * 4"), [{ type: "text", text: "2 * 3 * 4" }]);
  });

  it("renders emphasis, strong and code", () => {
    assert.equal(parseTableCellInline("*em*")[0]?.type, "em");
    assert.equal(plain(parseTableCellInline("*em*")), "em");
    assert.equal(parseTableCellInline("_em_")[0]?.type, "em");
    assert.equal(parseTableCellInline("**bold**")[0]?.type, "strong");
    assert.deepEqual(parseTableCellInline("`code_with_underscores`"), [
      { type: "code", text: "code_with_underscores" },
    ]);
  });

  it("keeps a backslash that does not escape ASCII punctuation", () => {
    assert.deepEqual(parseTableCellInline("C:\\Users\\dillon"), [{ type: "text", text: "C:\\Users\\dillon" }]);
    assert.deepEqual(parseTableCellInline("\\d+"), [{ type: "text", text: "\\d+" }]);
    assert.deepEqual(parseTableCellInline("\\*not em\\*"), [{ type: "text", text: "*not em*" }]);
  });
});

describe("tableTouchesRange", () => {
  it("is true when the caret sits on the table edge", () => {
    const table = parseMarkdownTables("| A | B |\n| --- | --- |\n| 1 | 2 |")[0];
    assert.equal(tableTouchesRange(table, table.from, table.from), true);
    assert.equal(tableTouchesRange(table, table.to, table.to), true);
    assert.equal(tableTouchesRange(table, table.to + 1, table.to + 1), false);
  });
});
