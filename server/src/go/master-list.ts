import { CaptionData, JoinerData, MasterListData, SplitSet } from "../types/go-spreadsheet";
import { getMemberClaimsData, getSplitSets } from "./claims";
import { getMemberCardCount } from "./members";
import { compareUsernames, formatUsername, usernameSortKey } from "./usernames";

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

  return captionData.joiners
    .map(joiner => ({
      emoji: joiner.emoji,
      username: formatUsername(joiner.username),
      memberClaims: memberClaims.get(joiner.emoji) ?? [],
      total: getJoinerTotal(captionData, splitSets, joiner.emoji, pricePerCard)
    }))
    .sort((a, b) => compareUsernames(usernameSortKey(a.username), usernameSortKey(b.username)));
};

export const buildMasterListData = (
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
