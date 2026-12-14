import { openai } from "../open-ai";
import { CaptionData } from "../types/go-spreadsheet";

export const extractCaptionData = async (caption: string): Promise<CaptionData> => {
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
