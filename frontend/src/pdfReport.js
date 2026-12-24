function splitTableCells(line) {
  const cells = [];
  let cell = "";
  let escaped = false;
  const source = line.trim().replace(/^\|/, "").replace(/\|$/, "");

  for (const character of source) {
    if (character === "|" && !escaped) {
      cells.push(cell.trim());
      cell = "";
    } else {
      cell += character;
    }
    escaped = character === "\\" && !escaped;
  }
  cells.push(cell.trim());
  return cells;
}

function isTableStart(lines, index) {
  return Boolean(
    lines[index]?.includes("|") &&
    lines[index + 1] &&
    /^\s*\|?[\s:|-]+\|?\s*$/.test(lines[index + 1]) &&
    lines[index + 1].includes("-"),
  );
}

function isListLine(line) {
  return /^\s*(?:[-*+]|\d+[.)])\s+/.test(line);
}

function isBlockStart(lines, index) {
  const line = lines[index];
  return (
    /^\s{0,3}#{1,6}\s+/.test(line) ||
    /^\s{0,3}```/.test(line) ||
    /^\s{0,3}>\s?/.test(line) ||
    /^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line) ||
    isListLine(line) ||
    isTableStart(lines, index)
  );
}

function parseMarkdown(value) {
  const lines = String(value || "No output was provided.").replace(/\r\n?/g, "\n").split("\n");
  const blocks = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index];
    if (!line.trim()) {
      index += 1;
      continue;
    }

    if (/^\s{0,3}```/.test(line)) {
      const code = [];
      index += 1;
      while (index < lines.length && !/^\s{0,3}```/.test(lines[index])) {
        code.push(lines[index]);
        index += 1;
      }
      index += 1;
      blocks.push({ type: "code", lines: code });
      continue;
    }

    const heading = line.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (heading) {
      blocks.push({ type: "heading", level: heading[1].length, text: heading[2] });
      index += 1;
      continue;
    }

    if (/^\s{0,3}(?:-{3,}|\*{3,}|_{3,})\s*$/.test(line)) {
      blocks.push({ type: "rule" });
      index += 1;
      continue;
    }

    if (isTableStart(lines, index)) {
      const headers = splitTableCells(lines[index]);
      index += 2;
      const rows = [];
      while (index < lines.length && lines[index].includes("|") && lines[index].trim()) {
        rows.push(splitTableCells(lines[index]));
        index += 1;
      }
      blocks.push({ type: "table", headers, rows });
      continue;
    }

    if (/^\s{0,3}>\s?/.test(line)) {
      const quote = [];
      while (index < lines.length && /^\s{0,3}>\s?/.test(lines[index])) {
        quote.push(lines[index].replace(/^\s{0,3}>\s?/, ""));
        index += 1;
      }
      blocks.push({ type: "quote", text: quote.join(" ") });
      continue;
    }

    if (isListLine(line)) {
      const items = [];
      while (index < lines.length && isListLine(lines[index])) {
        const match = lines[index].match(/^(\s*)([-*+]|\d+[.)])\s+(.*)$/);
        items.push({
          level: Math.floor(match[1].length / 2),
          marker: /^\d/.test(match[2]) ? `${match[2].replace(/[.)]$/, "")}.` : "-",
          text: match[3],
        });
        index += 1;
      }
      blocks.push({ type: "list", items });
      continue;
    }

    const paragraph = [line.trim()];
    index += 1;
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines, index)) {
      paragraph.push(lines[index].trim());
      index += 1;
    }
    blocks.push({ type: "paragraph", text: paragraph.join(" ") });
  }

  return blocks;
}

function inlineRuns(value) {
  const source = String(value ?? "")
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, "$1")
    .replace(/\\([\\`*_{}[\]()#+.!|>-])/g, "$1")
    .replace(/\u00a0/g, " ");
  const pattern = /\[([^\]]+)\]\(([^)]+)\)|\*\*(.+?)\*\*|__(.+?)__|\*([^*\n]+)\*|_([^_\n]+)_|`([^`]+)`/g;
  const runs = [];
  let lastIndex = 0;

  for (const match of source.matchAll(pattern)) {
    if (match.index > lastIndex) runs.push({ text: source.slice(lastIndex, match.index) });

    if (match[1] !== undefined) {
      const link = match[2];
      runs.push(
        /^(?:https?:|mailto:)/i.test(link)
          ? { text: match[1], link, color: "#246b9a", decoration: "underline" }
          : { text: `${match[1]} (${link})` },
      );
    } else if (match[3] !== undefined || match[4] !== undefined) {
      runs.push({ text: match[3] || match[4], bold: true });
    } else if (match[5] !== undefined || match[6] !== undefined) {
      runs.push({ text: match[5] || match[6], italics: true });
    } else {
      runs.push({ text: match[7], fontSize: 8.5, color: "#40536d" });
    }
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < source.length) runs.push({ text: source.slice(lastIndex) });
  return runs.length ? runs : [{ text: source }];
}

function markdownToPdfNodes(markdown) {
  return parseMarkdown(markdown).flatMap((block) => {
    if (block.type === "heading") {
      const style = block.level === 1 ? "markdownHeading1" : block.level === 2 ? "markdownHeading2" : "markdownHeading3";
      return [{ text: inlineRuns(block.text), style, margin: [0, 9, 0, 4] }];
    }

    if (block.type === "paragraph") {
      return [{ text: inlineRuns(block.text), style: "bodyText", margin: [0, 0, 0, 8] }];
    }

    if (block.type === "list") {
      return block.items.map((item) => ({
        columns: [
          { text: item.marker === "-" ? "•" : item.marker, width: item.marker === "-" ? 12 : 24 },
          { text: inlineRuns(item.text), width: "*" },
        ],
        columnGap: 4,
        margin: [Math.min(item.level * 12, 48), 0, 0, 5],
      }));
    }

    if (block.type === "table") {
      const columnCount = Math.max(
        block.headers.length,
        ...block.rows.map((row) => row.length),
        1,
      );
      const normalizeRow = (row) => Array.from(
        { length: columnCount },
        (_, index) => ({ text: inlineRuns(row[index] || "") }),
      );
      return [{
        table: {
          headerRows: 1,
          widths: Array(columnCount).fill("*"),
          body: [normalizeRow(block.headers), ...block.rows.map(normalizeRow)],
        },
        layout: {
          fillColor: (rowIndex) => rowIndex === 0 ? "#e8eef6" : rowIndex % 2 === 0 ? "#f7f9fc" : null,
          hLineColor: () => "#d6e0eb",
          vLineColor: () => "#d6e0eb",
          hLineWidth: () => 0.5,
          vLineWidth: () => 0.35,
          paddingLeft: () => 7,
          paddingRight: () => 7,
          paddingTop: () => 5,
          paddingBottom: () => 5,
        },
        margin: [0, 3, 0, 10],
      }];
    }

    if (block.type === "quote") {
      return [{
        table: {
          widths: [4, "*"],
          body: [[
            { text: "", fillColor: "#7894b4" },
            { text: inlineRuns(block.text), fillColor: "#f1f5f9", margin: [9, 7, 9, 7] },
          ]],
        },
        layout: "noBorders",
        margin: [0, 2, 0, 9],
      }];
    }

    if (block.type === "code") {
      return [{
        table: {
          widths: ["*"],
          body: [[{
            text: block.lines.join("\n"),
            fontSize: 8.5,
            color: "#334155",
            fillColor: "#f1f4f8",
            margin: [9, 7, 9, 7],
          }]],
        },
        layout: "noBorders",
        margin: [0, 2, 0, 9],
      }];
    }

    if (block.type === "rule") {
      return [{
        canvas: [{ type: "line", x1: 0, y1: 0, x2: 511, y2: 0, lineWidth: 0.5, lineColor: "#d6e0eb" }],
        margin: [0, 5, 0, 9],
      }];
    }

    return [];
  });
}

function metadataCell(label, value) {
  return {
    stack: [
      { text: label.toUpperCase(), style: "metadataLabel" },
      { text: String(value || "Not provided"), style: "metadataValue" },
    ],
    fillColor: "#f3f6fa",
    margin: [9, 9, 9, 9],
  };
}

function createReportDefinition(task) {
  const statusLabels = {
    approved: "Approved",
    awaiting_approval: "Awaiting review",
    processing: "Processing",
    failed: "Failed",
  };
  const createdAt = task.created_at ? new Date(task.created_at) : null;
  const createdLabel = createdAt && !Number.isNaN(createdAt.getTime())
    ? createdAt.toLocaleString()
    : "Not available";
  const contactDetails = [
    ["Name", task.contact_name],
    ["Title", task.contact_title],
    ["Company", task.contact_company],
    ["Phone", task.contact_phone],
    ["Email", task.contact_email],
  ].filter(([, value]) => String(value || "").trim());
  const content = [
    { text: "BIZAGENT | BUSINESS OPERATIONS", style: "reportKicker", margin: [0, 0, 0, 5] },
    { text: "Business workflow report", style: "reportTitle", margin: [0, 0, 0, 3] },
    { text: "Draft output - human review required", style: "reportSubtitle", margin: [0, 0, 0, 18] },
    { text: "Task overview", style: "sectionTitle", margin: [0, 0, 0, 8] },
    {
      table: {
        widths: ["*", "*"],
        body: [
          [
            metadataCell("Business type", task.business_type),
            metadataCell("Status", statusLabels[task.status] || "Not available"),
          ],
          [
            metadataCell("Expected output", task.expected_output),
            metadataCell("Created", createdLabel),
          ],
        ],
        dontBreakRows: true,
      },
      layout: {
        hLineWidth: () => 0,
        vLineWidth: () => 0,
        paddingLeft: () => 3,
        paddingRight: () => 3,
        paddingTop: () => 3,
        paddingBottom: () => 3,
      },
      margin: [0, 0, 0, 10],
    },
    { text: "Requested task", style: "metadataLabel", margin: [0, 2, 0, 4] },
    { text: inlineRuns(task.task || "Not provided"), style: "overviewTask", margin: [0, 0, 0, 12] },
  ];

  if (contactDetails.length) {
    content.push(
      { text: "Contact details", style: "sectionTitle", margin: [0, 6, 0, 6] },
      {
        table: {
          widths: [88, "*"],
          body: contactDetails.map(([label, value]) => [
            { text: label, style: "metadataLabel" },
            { text: String(value), style: "bodyText" },
          ]),
        },
        layout: {
          hLineColor: () => "#d6e0eb",
          vLineColor: () => "#d6e0eb",
          hLineWidth: () => 0.4,
          vLineWidth: () => 0,
          paddingLeft: () => 7,
          paddingRight: () => 7,
          paddingTop: () => 5,
          paddingBottom: () => 5,
        },
        margin: [0, 0, 0, 10],
      },
    );
  }

  if (task.details) {
    content.push(
      { text: "Task instructions", style: "sectionTitle", margin: [0, 8, 0, 6] },
      ...markdownToPdfNodes(task.details),
    );
  }

  const agents = [
    ["research", "Research Agent"],
    ["plan", "Planning Agent"],
    ["communication", "Communication Agent"],
    ["report", "Reporting Agent"],
  ];
  for (const [key, title] of agents) {
    content.push(
      { text: title, style: "sectionTitle", margin: [0, 15, 0, 6] },
      ...markdownToPdfNodes(task.result?.[key] || "No output was provided."),
    );
  }

  return {
    pageSize: "A4",
    pageMargins: [42, 54, 42, 48],
    defaultStyle: {
      font: "Roboto",
      fontSize: 9.5,
      color: "#334155",
      lineHeight: 1.25,
    },
    header: () => ({
      columns: [
        { text: "BIZAGENT", style: "runningHeader" },
        { text: "BUSINESS WORKFLOW REPORT", style: "runningHeader", alignment: "right" },
      ],
      margin: [42, 18, 42, 0],
    }),
    footer: (currentPage, pageCount) => ({
      columns: [
        { text: "Draft output - human review required", alignment: "left" },
        { text: `Page ${currentPage} of ${pageCount}`, alignment: "right" },
      ],
      style: "pageFooter",
      margin: [42, 0, 42, 18],
    }),
    content,
    styles: {
      reportKicker: {
        fontSize: 8,
        bold: true,
        characterSpacing: 1.2,
        color: "#56718f",
      },
      reportTitle: {
        fontSize: 23,
        bold: true,
        color: "#172b45",
      },
      reportSubtitle: {
        fontSize: 9,
        color: "#6b7d92",
      },
      sectionTitle: {
        fontSize: 13,
        bold: true,
        color: "#1c3857",
      },
      metadataLabel: {
        fontSize: 7.5,
        bold: true,
        characterSpacing: 0.6,
        color: "#60758e",
      },
      metadataValue: {
        fontSize: 9.5,
        bold: true,
        color: "#233b58",
        margin: [0, 4, 0, 0],
      },
      overviewTask: {
        fontSize: 10.5,
        bold: true,
        color: "#243b57",
        lineHeight: 1.25,
      },
      bodyText: {
        fontSize: 9.5,
        lineHeight: 1.3,
        color: "#3c4f66",
      },
      markdownHeading1: {
        fontSize: 15,
        bold: true,
        color: "#1d3b5c",
      },
      markdownHeading2: {
        fontSize: 12.5,
        bold: true,
        color: "#244768",
      },
      markdownHeading3: {
        fontSize: 10.5,
        bold: true,
        color: "#355873",
      },
      runningHeader: {
        fontSize: 7.5,
        bold: true,
        characterSpacing: 0.8,
        color: "#71839a",
      },
      pageFooter: {
        fontSize: 8,
        color: "#718096",
      },
    },
    pageBreakBefore: (currentNode, followingNodesOnPage) =>
      currentNode.style === "sectionTitle" && followingNodesOnPage.length === 0,
  };
}

export async function createTaskPdfDocument(task) {
  const [{ default: pdfMake }, { default: pdfFonts }] = await Promise.all([
    import("pdfmake/build/pdfmake.js"),
    import("pdfmake/build/vfs_fonts.js"),
  ]);
  pdfMake.addVirtualFileSystem(pdfFonts);
  return pdfMake.createPdf(createReportDefinition(task));
}

export async function createTaskPdfBlob(task) {
  const pdf = await createTaskPdfDocument(task);
  return new Promise((resolve, reject) => {
    try {
      pdf.getBlob(resolve);
    } catch (error) {
      reject(error);
    }
  });
}

export async function downloadTaskPdf(task) {
  const pdf = await createTaskPdfDocument(task);
  const filename = (task.task || "business-task")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "business-task";
  pdf.download(`${filename}-report.pdf`);
}
