import type { RequestHandler } from "express";
import {
  CreateGoSpreadsheetRequest,
  CreateGoSpreadsheetResponse,
} from "../types/go-spreadsheet";
import { ApiError } from "../types/api-helper";
import { createGoogleWorksheet } from "../google-sheets";
import { getInstaCaption } from "../services/instagram";
import { extractCaptionData } from "../services/caption-extractor";
import { withMemberFullNames } from "../go/members";
import { buildMasterListData } from "../go/master-list";

export const createGoSpreadsheetHandler: RequestHandler = async (req, res) => {
  const {
    url,
    spreadsheetUrl,
    storeName,
    setName,
    setFrom,
    deadline,
    pricePerCard
  } = req.body as CreateGoSpreadsheetRequest;

  try {
    const caption = await getInstaCaption(url);
    const captionData = withMemberFullNames(await extractCaptionData(caption));
    console.log(captionData);
    const masterListData = buildMasterListData(
      captionData,
      storeName,
      setName,
      setFrom,
      deadline,
      pricePerCard
    );
    const spreadsheet = await createGoogleWorksheet(req, spreadsheetUrl, masterListData);
    const response: CreateGoSpreadsheetResponse = {
      kind: 'ok',
      data: masterListData,
      ...spreadsheet
    };
    res.status(200).json(response);
  } catch (e) {
    if (e instanceof Error && e.message === 'GOOGLE_AUTH_REQUIRED') {
      res.status(401).json({
        kind: 'error',
        message: 'Connect your Google account before creating a spreadsheet.'
      });
      return;
    }
    if (e instanceof Error && e.message === 'INVALID_SPREADSHEET_URL') {
      res.status(400).json({
        kind: 'error',
        message: 'Enter a valid Google Sheets link.'
      });
      return;
    }
    const response: ApiError = {
      kind: 'error',
      message: e instanceof Error ? e.message : 'Unknown error'
    };
    res.status(500).json(response);
  } 
};
