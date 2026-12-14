const EMOJI_CHARS =
  '\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\p{Regional_Indicator}\\u200d\\ufe0f\\u20e3';
const EMOJI_PATTERN = new RegExp(`[${EMOJI_CHARS}]`, 'gu');
const NAME_START_PATTERN = new RegExp(`[^\\s${EMOJI_CHARS}]`, 'u');

export const usernameSortKey = (username: string): string =>
  username.replace(EMOJI_PATTERN, '').trim().replace(/^@+/, '').trim();

export const formatUsername = (username: string): string => {
  const trimmed = username.trim();
  if (trimmed.includes('@')) return trimmed;
  const nameStart = trimmed.search(NAME_START_PATTERN);
  if (nameStart === -1) return trimmed;
  return `${trimmed.slice(0, nameStart)}@${trimmed.slice(nameStart)}`;
};

const usernameCharRank = (char: string): number => {
  if (char === '_') return 0;
  if (/\d/.test(char)) return 1;
  return 2;
};

export const compareUsernames = (a: string, b: string): number => {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  const length = Math.min(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const leftChar = left[i]!;
    const rightChar = right[i]!;
    if (leftChar === rightChar) continue;
    const rankDiff = usernameCharRank(leftChar) - usernameCharRank(rightChar);
    if (rankDiff !== 0) return rankDiff;
    return leftChar < rightChar ? -1 : 1;
  }
  return left.length - right.length;
};
