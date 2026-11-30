import type { RequestHandler } from "express";
import {
  CreateGoSpreadsheetRequest,
  CreateGoSpreadsheetResponse,
  InstaCaption,
  CaptionData,
  MasterListData,
  JoinerData,
  MemberClaim,
  SplitSet,
} from "../types/go-spreadsheet";
import { apifyClient } from "../apify";
import { ApiError } from "../types/api-helper";
import { openai } from "../open-ai";
import { createGoogleWorksheet } from "../google-sheets";

const getInstaCaption = async (url: string): Promise<string> => {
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

const extractCaptionData = async (caption: string): Promise<CaptionData> => {
  const prompt = `
    Given a instagram caption, extract the following information:
    - The amount of sets by: bc:🫘🩵🩵❌(This is 3 sets, excluding the ❌)
    - The joiners, which are the users that joined the GO, and their corresponding emojis: 🎄 - @jcangel017 and 🥑 - gom
    - The members, which can come in the format of "name: emojis", for example: "John: 🫘🩵🩵❌"
    - The amount of check marks (✅) associated with each member set that value to "unclaimed" in the JSON output. cb:🫘🍀🥳🎀✅✅ -> "unclaimed": 2
    - If a member has no sets claimed, set "amountOfSets" to 0 and "unclaimed" to 0.
    - Add the indices which those check marks appear in the caption for each member in a list called "unclaimedSets". cb:🫘🍀🥳🎀✅✅ -> "unclaimedSets": [4, 5]

    Create a JSON with the following format:
    {
      "joiners": [
        {
          "username": string,
          "emoji": string
        },
        ...
      ],
      "members": [
        {
          "name": string,
          "emojis": string[],
          "amountOfSets": number,
          "unclaimed": number,
          "unclaimedSets": number[]
        },
        ...
      ]
    }

    Here is the caption: ${caption}
  `;
  const response = await openai.chat.completions.create({
    model: "gpt-4o",
    messages: [
      {
        role: "system",
        content: "You are a helpful assistant that extracts structured data from instagram captions."
      },
      { role: "user", content: prompt }
    ],
    temperature: 0.2,
  });

  const choices = response.choices;
  if (choices.length === 0) {
    throw new Error("No choices returned from OpenAI");
  }
  const firstChoice = choices[0];
  if (!firstChoice || !firstChoice.message || typeof firstChoice.message.content !== "string") {
    throw new Error("No content in the generated caption data");
  }

  let content = firstChoice.message.content.trim();
  if (content.startsWith("```")) {
    content = content.replace(/^```[a-zA-Z]*\n?/, "").replace(/```$/, "").trim();
  }
  return JSON.parse(content) as CaptionData;
};

const isOtMember = (memberName: string): boolean =>
  /^ot/i.test(memberName.trim());

const getMemberClaimsData = (captionData: CaptionData): Map<string, MemberClaim[]> => {
  const joinerEmojis = new Set(captionData.joiners.map(joiner => joiner.emoji));
  const memberClaims = new Map<string, MemberClaim[]>(
    captionData.joiners.map(joiner => [joiner.emoji, []])
  );
  const randomlySelectedEmojis = new Set<string>();

  captionData.members.forEach(member => {
    member.emojis.forEach((emoji, setIndex) => {
      if (joinerEmojis.has(emoji)) {
        memberClaims.get(emoji)?.push({ name: member.name, setIndex });
      }
    });
  });

  captionData.members
    .filter(member => !isOtMember(member.name))
    .forEach(unclaimedMember => {
      unclaimedMember.unclaimedSets.forEach(setIndex => {
        const eligibleEmojis = [
          ...new Set(
            captionData.members
              .filter(
                member =>
                  member !== unclaimedMember && !isOtMember(member.name)
              )
              .map(member => member.emojis[setIndex])
              .filter(
                (emoji): emoji is string =>
                  typeof emoji === 'string' &&
                  joinerEmojis.has(emoji) &&
                  !randomlySelectedEmojis.has(emoji)
              )
          )
        ];

        if (eligibleEmojis.length === 0) {
          return;
        }

        const selectedEmoji =
          eligibleEmojis[Math.floor(Math.random() * eligibleEmojis.length)];
        if (selectedEmoji) {
          memberClaims.get(selectedEmoji)?.push({ name: unclaimedMember.name, setIndex });
          randomlySelectedEmojis.add(selectedEmoji);
        }
      });
    });

  return memberClaims;
};

const getMemberCardCount = (memberName: string): number => {
  return isOtMember(memberName) ? 8 : 1;
};

const getSplitSets = (captionData: CaptionData, pricePerCard: number): SplitSet[] => {
  const joinerEmojis = new Set(captionData.joiners.map(joiner => joiner.emoji));
  const regularMembers = captionData.members.filter(member => !isOtMember(member.name));
  const setIndexes = [...new Set(regularMembers.flatMap(member => member.unclaimedSets))]
    .sort((a, b) => a - b);

  return setIndexes.flatMap(setIndex => {
    const unclaimed = regularMembers.filter(member => member.unclaimedSets.includes(setIndex));
    const sharing = [...new Set(
      regularMembers
        .map(member => member.emojis[setIndex])
        .filter((emoji): emoji is string => typeof emoji === 'string' && joinerEmojis.has(emoji))
    )];
    if (sharing.length === 0) return [];
    const unclaimedCardCount = unclaimed.reduce(
      (count, member) => count + getMemberCardCount(member.name), 0
    );
    return [{
      setIndex,
      unclaimedMembers: unclaimed.map(member => member.name),
      joinerEmojis: sharing,
      splitPerJoiner: (unclaimedCardCount * pricePerCard) / sharing.length,
    }];
  });
};

const getJoinerTotal = (
  captionData: CaptionData,
  splitSets: SplitSet[],
  joinerEmoji: string,
  pricePerCard: number
): number => {
  const directCardCount = captionData.members.reduce(
    (total, member) => {
      const claimCount = member.emojis.filter(
        emoji => emoji === joinerEmoji
      ).length;
      return total + claimCount * getMemberCardCount(member.name);
    },
    0
  );
  const splitTotal = splitSets
    .filter(splitSet => splitSet.joinerEmojis.includes(joinerEmoji))
    .reduce((sum, splitSet) => sum + splitSet.splitPerJoiner, 0);

  return Number((directCardCount * pricePerCard + splitTotal).toFixed(2));
};

const getJoinerData = (
  captionData: CaptionData,
  splitSets: SplitSet[],
  pricePerCard: number
): JoinerData[] => {
  const memberClaims = getMemberClaimsData(captionData);

  return captionData.joiners.map(joiner => ({
    emoji: joiner.emoji,
    username: joiner.username,
    memberClaims: memberClaims.get(joiner.emoji) ?? [],
    total: getJoinerTotal(captionData, splitSets, joiner.emoji, pricePerCard)
  }));
};

const buildMasterListData = (
  captionData: CaptionData,
  storeName: string,
  setName: string,
  setFrom: string,
  deadline: string,
  pricePerCard: number
): MasterListData => {
  const splitSets = getSplitSets(captionData, pricePerCard);
  const joinerData = getJoinerData(captionData, splitSets, pricePerCard);
  return {
    storeName,
    setName,
    setFrom,
    deadline,
    pricePerCard,
    totalPrice: Number(
      joinerData.reduce((sum, joiner) => sum + joiner.total, 0).toFixed(2)
    ),
    splitSets,
    joinerData,
  };
};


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
    const captionData = await extractCaptionData(caption);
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
