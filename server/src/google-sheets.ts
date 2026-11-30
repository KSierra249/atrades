import type { Request } from 'express';
import { google, type sheets_v4 } from 'googleapis';
import { getAuthorizedGoogleClient } from './google-session';
import type { MasterListData, MemberClaim } from './types/go-spreadsheet';
import type { Color } from './types/google-sheets';

const hex = (value: string): Color => ({
  red: parseInt(value.slice(1, 3), 16) / 255,
  green: parseInt(value.slice(3, 5), 16) / 255,
  blue: parseInt(value.slice(5, 7), 16) / 255,
});

// One color per split set, in order: label background + claim text color.
const SPLIT_COLORS = [
  { label: hex('#C27BA0'), text: hex('#A64D79') }, // pink
  { label: hex('#8E7CC3'), text: hex('#674EA7') }, // purple
  { label: hex('#6FA8DC'), text: hex('#3D85C6') }, // blue
  { label: hex('#93C47D'), text: hex('#38761D') }, // green
  { label: hex('#F6B26B'), text: hex('#B45F06') }, // orange
  { label: hex('#E06666'), text: hex('#990000') }, // red
];
const BLACK = hex('#000000');
const splitColor = (splitIndex: number) => SPLIT_COLORS[splitIndex % SPLIT_COLORS.length]!;

const getSpreadsheetId = (url: string): string => {
  const id = url.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/)?.[1];
  if (!id) throw new Error('INVALID_SPREADSHEET_URL');
  return id;
};

const getUniqueTitle = (requested: string, existingTitles: string[]): string => {
  const title = requested.replace(/[:\\/?*\[\]]/g, '-').slice(0, 100) || 'GO Worksheet';
  const existing = new Set(existingTitles.map(value => value.toLowerCase()));
  if (!existing.has(title.toLowerCase())) return title;
  let suffix = 2;
  while (existing.has(`${title.slice(0, 95)} (${suffix})`.toLowerCase())) suffix += 1;
  return `${title.slice(0, 95)} (${suffix})`;
};

// Row positions (0-based). Split rows sit under "price per pc"; raffle rows follow the joiners.
const getLayout = (data: MasterListData) => {
  const splitStart = 10;
  const headerRow = splitStart + data.splitSets.length + 1;
  const firstJoinerRow = headerRow + 1;
  const raffleStart = firstJoinerRow + data.joinerData.length;
  return { splitStart, headerRow, firstJoinerRow, raffleStart };
};

const buildValues = (data: MasterListData): Array<Array<string | number>> => {
  const { splitStart, headerRow, firstJoinerRow, raffleStart } = getLayout(data);
  const rows: Array<Array<string | number>> = [
    ['set:', data.setName],
    ['set from:', data.setFrom],
    ['status:', 'secured'],
    ['store:', data.storeName],
    ['deadline:', data.deadline],
    [],
    ['set:', data.totalPrice],
    [],
    ['price per pc:', data.pricePerCard],
  ];
  data.splitSets.forEach((splitSet, i) => {
    rows[splitStart + i] = [`set ${splitSet.setIndex + 1} split per joiner:`, splitSet.splitPerJoiner];
  });
  rows[headerRow] = ['joiners', 'member claims', 'total', 'payment status'];
  data.joinerData.forEach((joiner, i) => {
    // Claims are written as rich text separately so each split set gets its color.
    rows[firstJoinerRow + i] = [`${joiner.emoji} ${joiner.username}`, '', joiner.total, 'unpaid'];
  });
  data.splitSets.forEach((splitSet, i) => {
    rows[raffleStart + i] = [`up for raffle in set ${splitSet.setIndex + 1}:`];
  });
  return Array.from({ length: rows.length }, (_, i) => rows[i] ?? []);
};

const richTextCell = (
  parts: Array<{ text: string; color: Color }>
): sheets_v4.Schema$CellData => {
  let offset = 0;
  const runs: sheets_v4.Schema$TextFormatRun[] = [];
  const text = parts.map((part, i) => {
    const prefix = i === 0 ? '' : ', ';
    offset += prefix.length;
    runs.push({ startIndex: offset, format: { foregroundColor: part.color } });
    offset += part.text.length;
    return prefix + part.text;
  }).join('');
  return {
    userEnteredValue: { stringValue: text },
    ...(text ? { textFormatRuns: runs } : {}),
  };
};

const buildFormatRequests = (
  sheetId: number,
  data: MasterListData
): sheets_v4.Schema$Request[] => {
  const { splitStart, headerRow, firstJoinerRow, raffleStart } = getLayout(data);
  const joinerCount = data.joinerData.length;
  const splitIndexBySet = new Map(data.splitSets.map((splitSet, i) => [splitSet.setIndex, i]));
  const claimColor = (claim: MemberClaim): Color => {
    const splitIndex = splitIndexBySet.get(claim.setIndex);
    return splitIndex === undefined ? BLACK : splitColor(splitIndex).text;
  };

  return [
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: 5, startColumnIndex: 0, endColumnIndex: 2 },
        cell: { userEnteredFormat: {
          backgroundColor: { red: 0.82, green: 0.82, blue: 0.82 },
          borders: { bottom: { style: 'SOLID', color: { red: 0.2, green: 0.2, blue: 0.2 } } },
        } },
        fields: 'userEnteredFormat(backgroundColor,borders)',
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 0, endRowIndex: headerRow, startColumnIndex: 0, endColumnIndex: 1 },
        cell: { userEnteredFormat: { textFormat: { bold: true }, horizontalAlignment: 'RIGHT' } },
        fields: 'userEnteredFormat(textFormat,horizontalAlignment)',
      },
    },
    {
      repeatCell: {
        range: { sheetId, startRowIndex: 6, endRowIndex: headerRow, startColumnIndex: 1, endColumnIndex: 2 },
        cell: { userEnteredFormat: {
          textFormat: { bold: true }, horizontalAlignment: 'RIGHT',
          numberFormat: { type: 'CURRENCY', pattern: '$0.00' },
        } },
        fields: 'userEnteredFormat(textFormat,horizontalAlignment,numberFormat)',
      },
    },
    // Each split set's label is filled with its color, at the top and in the raffle rows.
    ...data.splitSets.flatMap((_, i) => [splitStart + i, raffleStart + i].map(row => ({
      repeatCell: {
        range: { sheetId, startRowIndex: row, endRowIndex: row + 1, startColumnIndex: 0, endColumnIndex: 1 },
        cell: { userEnteredFormat: {
          backgroundColor: splitColor(i).label,
          textFormat: { bold: true }, horizontalAlignment: 'RIGHT',
        } },
        fields: 'userEnteredFormat(backgroundColor,textFormat,horizontalAlignment)',
      },
    }))),
    {
      repeatCell: {
        range: { sheetId, startRowIndex: headerRow, endRowIndex: headerRow + 1, startColumnIndex: 0, endColumnIndex: 4 },
        cell: { userEnteredFormat: {
          textFormat: { bold: true }, backgroundColor: { red: 0.62, green: 0.62, blue: 0.62 },
          horizontalAlignment: 'CENTER',
          borders: {
            top: { style: 'SOLID' }, bottom: { style: 'SOLID' },
            left: { style: 'SOLID' }, right: { style: 'SOLID' },
          },
        } },
        fields: 'userEnteredFormat(textFormat,backgroundColor,horizontalAlignment,borders)',
      },
    },
    // Member claims, colored by the split set each claim belongs to.
    {
      updateCells: {
        start: { sheetId, rowIndex: firstJoinerRow, columnIndex: 1 },
        rows: data.joinerData.map(joiner => ({ values: [richTextCell(
          joiner.memberClaims.map(claim => ({ text: claim.name, color: claimColor(claim) }))
        )] })),
        fields: 'userEnteredValue,textFormatRuns',
      },
    },
    ...(data.splitSets.length > 0 ? [{
      updateCells: {
        start: { sheetId, rowIndex: raffleStart, columnIndex: 1 },
        rows: data.splitSets.map((splitSet, i) => ({ values: [richTextCell(
          splitSet.unclaimedMembers.map(name => ({ text: name, color: splitColor(i).text }))
        )] })),
        fields: 'userEnteredValue,textFormatRuns',
      },
    }] : []),
    {
      repeatCell: {
        range: { sheetId, startRowIndex: firstJoinerRow, endRowIndex: raffleStart, startColumnIndex: 2, endColumnIndex: 3 },
        cell: { userEnteredFormat: {
          horizontalAlignment: 'RIGHT', numberFormat: { type: 'CURRENCY', pattern: '$0.00' },
        } },
        fields: 'userEnteredFormat(horizontalAlignment,numberFormat)',
      },
    },
    {
      setDataValidation: {
        range: { sheetId, startRowIndex: firstJoinerRow, endRowIndex: raffleStart, startColumnIndex: 3, endColumnIndex: 4 },
        rule: {
          condition: { type: 'ONE_OF_LIST', values: [
            { userEnteredValue: 'unpaid' }, { userEnteredValue: 'paid' },
          ] },
          strict: true,
          showCustomUi: true,
        },
      },
    },
    {
      updateSheetProperties: {
        properties: { sheetId, gridProperties: { frozenRowCount: firstJoinerRow } },
        fields: 'gridProperties.frozenRowCount',
      },
    },
    ...[255, 425, 135, 195].map((pixelSize, index) => ({
      updateDimensionProperties: {
        range: { sheetId, dimension: 'COLUMNS', startIndex: index, endIndex: index + 1 },
        properties: { pixelSize },
        fields: 'pixelSize',
      },
    })),
    ...[
      { value: 'paid', color: { red: 0.08, green: 0.49, blue: 0.3 } },
      { value: 'unpaid', color: { red: 0.8, green: 0.16, blue: 0.16 } },
    ].map(({ value, color }, index) => ({
      addConditionalFormatRule: {
        index,
        rule: {
          ranges: [{ sheetId, startRowIndex: firstJoinerRow, endRowIndex: raffleStart, startColumnIndex: 3, endColumnIndex: 4 }],
          booleanRule: {
            condition: { type: 'TEXT_EQ', values: [{ userEnteredValue: value }] },
            format: {
              backgroundColor: color,
              textFormat: { foregroundColor: { red: 1, green: 1, blue: 1 }, bold: true },
            },
          },
        },
      },
    })),
  ];
};

export const createGoogleWorksheet = async (
  req: Request,
  spreadsheetUrl: string,
  data: MasterListData
): Promise<{ spreadsheetId: string; spreadsheetUrl: string; worksheetTitle: string }> => {
  const auth = await getAuthorizedGoogleClient(req);
  if (!auth) throw new Error('GOOGLE_AUTH_REQUIRED');

  const sheets = google.sheets({ version: 'v4', auth });
  const spreadsheetId = getSpreadsheetId(spreadsheetUrl);
  const spreadsheet = await sheets.spreadsheets.get({
    spreadsheetId,
    fields: 'sheets.properties.title',
  });
  const existingTitles = spreadsheet.data.sheets
    ?.map(sheet => sheet.properties?.title)
    .filter((title): title is string => Boolean(title)) ?? [];
  const worksheetTitle = getUniqueTitle(`${data.storeName} - ${data.setName}`, existingTitles);

  const addSheetResponse = await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: { requests: [{ addSheet: { properties: { title: worksheetTitle } } }] },
  });
  const sheetId = addSheetResponse.data.replies?.[0]?.addSheet?.properties?.sheetId;
  if (typeof sheetId !== 'number') throw new Error('Google did not return a sheet ID.');

  await sheets.spreadsheets.values.update({
    spreadsheetId,
    range: `'${worksheetTitle.replace(/'/g, "''")}'!A1:D`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: buildValues(data) },
  });
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId,
    requestBody: { requests: buildFormatRequests(sheetId, data) },
  });

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit#gid=${sheetId}`,
    worksheetTitle,
  };
};
