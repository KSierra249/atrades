import { CaptionData, MemberClaim, SplitSet } from "../types/go-spreadsheet";
import { getMemberCardCount, isOtMember } from "./members";

const roundUpToCent = (amount: number): number =>
  Math.ceil(Number((amount * 100).toFixed(6))) / 100;

export const getMemberClaimsData = (captionData: CaptionData): Map<string, MemberClaim[]> => {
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

export const getSplitSets = (captionData: CaptionData, pricePerCard: number): SplitSet[] => {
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
      splitPerJoiner: roundUpToCent((unclaimedCardCount * pricePerCard) / sharing.length),
    }];
  });
};
