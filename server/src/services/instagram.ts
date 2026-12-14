import { apifyClient } from "../apify";
import { InstaCaption } from "../types/go-spreadsheet";

export const getInstaCaption = async (url: string): Promise<string> => {
  const input = {
    addParentData: false,
    directUrls: [url],
    resultsLimit: 200,
    resultsType: "posts",
    searchLimit: 1,
    searchType: "hashtag"
  };

  const run = await apifyClient
    .actor("apify/instagram-scraper")
    .call(input);
  const { items } = await apifyClient.dataset(run.defaultDatasetId).listItems();

  if (items.length === 0) {
    throw new Error("No data found for the provided URL");
  }
  const captionData = items[0] as InstaCaption;
  return captionData.caption;
};
