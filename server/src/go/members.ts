import { CaptionData } from "../types/go-spreadsheet";

const MEMBER_FULL_NAMES: Record<string, string> = {
  'bc': 'bang chan',
  'lk': 'lee know',
  'cb': 'changbin',
  'hj': 'hyunjin',
  'hn': 'hanji',
  'lix': 'felix',
  'sm': 'seungmin',
  'i.n': 'i.n',
};

const getMemberFullName = (memberName: string): string =>
  MEMBER_FULL_NAMES[memberName.trim().replace(/:$/, '').trim().toLowerCase()] ?? memberName;

export const withMemberFullNames = (captionData: CaptionData): CaptionData => ({
  ...captionData,
  members: captionData.members.map(member => ({
    ...member,
    name: getMemberFullName(member.name),
  })),
});

export const isOtMember = (memberName: string): boolean =>
  /^ot/i.test(memberName.trim());

export const getMemberCardCount = (memberName: string): number => {
  return isOtMember(memberName) ? 8 : 1;
};
